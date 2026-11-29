//! The screenshot. At the key press every monitor is frozen at once; borderless overlays (`shot.html`,
//! labels `shot-0`, `shot-1`…) over them let the person pick an area or a window and mark it up, and the
//! result goes to the clipboard, a file, or a picture pinned over the other windows. Text is read
//! offline with Windows.Media.Ocr, and a table in it is copied as a table (see `table.rs`).
//!
//! Monitors with the same scale share one overlay over their common rectangle, so an area may cross
//! from one to the next (Lightshot's way). Monitors with another scale get an overlay of their own: one
//! window cannot be crisp at two scales.
//!
//! The frozen frames never cross the IPC as base64: an overlay loads its own from this module's
//! `luxshot://` protocol (`http://luxshot.localhost/frame/<n>/<group>` in WebView2) as an uncompressed
//! BMP. The behaviour follows Snow Shot (GPL-3); none of its code is here.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};

use base64::Engine;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewUrl, WebviewWindowBuilder};

use crate::i18n::t;
use crate::settings::Store;
use crate::table;

/// The overlays' labels: `shot-<group>`.
pub const LABEL_PREFIX: &str = "shot-";
/// To an overlay: a new frame is ready (`ShotInfo`).
const EVENT_SHOT: &str = "luxshot://shot";
/// To the overlays: «Save as», when its key is also a global key (hotkeys.rs).
const EVENT_SAVE_AS: &str = "luxshot://save-as";
/// The custom protocol the overlays and the pins load their pictures from.
pub const SCHEME: &str = "luxshot";
/// Room around a pin's picture for its shadow (the window is transparent; CSS draws r10 and the shadow).
const PIN_PAD: i32 = 16;
/// The largest picture the overlay may hand over (a data URL of 8K × 8K is well under it).
const MAX_BYTES: usize = 160 * 1024 * 1024;

/// A rectangle in a frame's physical pixels: a window (topmost first) or a monitor.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct WinRect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// What an overlay needs: the frame's number and group (its URL), mode, size in physical pixels and the
/// scale, its monitors and windows, where the cursor was, and the settings it acts on.
#[derive(Clone, Debug, Serialize)]
pub struct ShotInfo {
    pub n: u32,
    pub group: u32,
    /// `area` | `window` | `screen` | `ocr`
    pub mode: String,
    pub w: u32,
    pub h: u32,
    pub scale: f64,
    pub windows: Vec<WinRect>,
    pub monitors: Vec<WinRect>,
    /// Each monitor's work area (without the taskbar), in the same order: the overlay's panels stay
    /// inside the one that holds the selection.
    pub work: Vec<WinRect>,
    /// The cursor in this frame at the key press, when it was over one of its monitors.
    pub cursor: Option<[i32; 2]>,
    /// `panel` | `copy` | `save`
    pub after: String,
    /// The mark-up colour (HEX).
    pub color: String,
    /// `png` | `jpg` | `webp`: what «Save» writes.
    pub format: String,
    /// `ru` | `en`
    pub lang: String,
}

struct Frame {
    info: ShotInfo,
    /// The frame's top-left on the virtual desktop (physical).
    left: i32,
    top: i32,
    /// Top-down BGRA, alpha 255.
    bgra: Vec<u8>,
    /// Asked from the settings window (it hid itself): leaving without a result brings it back.
    from_settings: bool,
}

/// One frame per overlay, by group.
static FRAMES: Mutex<Vec<Frame>> = Mutex::new(Vec::new());
static PINS: Mutex<Option<HashMap<u32, Vec<u8>>>> = Mutex::new(None);
static SEQ: AtomicU32 = AtomicU32::new(1);

/// The modes a key, the tray or the settings can start.
pub fn mode_of(mode: &str) -> &'static str {
    match mode {
        "window" => "window",
        "screen" => "screen",
        "ocr" => "ocr",
        _ => "area",
    }
}

/// An overlay's group from its window label.
pub fn group_of(label: &str) -> Option<usize> {
    label.strip_prefix(LABEL_PREFIX)?.parse().ok()
}

// ---------------------------------------------------------------- monitors

/// A monitor on the virtual desktop, physical px, and its work area (`[x, y, w, h]`, without the
/// taskbar).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mon {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub scale: f64,
    pub work: [i32; 4],
}

impl Mon {
    /// The work area inside the monitor; the whole monitor when Windows gives none.
    fn work_rect(&self) -> [i32; 4] {
        let [x, y, w, h] = self.work;
        let (l, t) = (x.max(self.x), y.max(self.y));
        let (r, b) = ((x + w).min(self.x + self.w), (y + h).min(self.y + self.h));
        if r - l < 64 || b - t < 64 { [self.x, self.y, self.w, self.h] } else { [l, t, r - l, b - t] }
    }
}

/// Monitors that share one overlay: their bounding rectangle on the virtual desktop and each monitor
/// inside it.
#[derive(Clone, Debug, PartialEq)]
pub struct Group {
    pub left: i32,
    pub top: i32,
    pub w: i32,
    pub h: i32,
    pub scale: f64,
    pub monitors: Vec<WinRect>,
    /// Each monitor's work area, in the same order.
    pub work: Vec<WinRect>,
}

impl Group {
    pub fn contains(&self, x: i32, y: i32) -> bool {
        self.monitors.iter().any(|m| x >= self.left + m.x && x < self.left + m.x + m.w && y >= self.top + m.y && y < self.top + m.y + m.h)
    }
}

/// Monitors grouped by scale, in the order Windows lists them.
pub fn group_monitors(mons: &[Mon]) -> Vec<Group> {
    let mut scales: Vec<f64> = Vec::new();
    for m in mons {
        if !scales.iter().any(|s| (s - m.scale).abs() < 0.01) {
            scales.push(m.scale);
        }
    }
    scales
        .into_iter()
        .map(|scale| {
            let ms: Vec<&Mon> = mons.iter().filter(|m| (m.scale - scale).abs() < 0.01).collect();
            let left = ms.iter().map(|m| m.x).min().unwrap_or(0);
            let top = ms.iter().map(|m| m.y).min().unwrap_or(0);
            let right = ms.iter().map(|m| m.x + m.w).max().unwrap_or(0);
            let bottom = ms.iter().map(|m| m.y + m.h).max().unwrap_or(0);
            Group {
                left,
                top,
                w: right - left,
                h: bottom - top,
                scale,
                monitors: ms.iter().map(|m| WinRect { x: m.x - left, y: m.y - top, w: m.w, h: m.h }).collect(),
                work: ms
                    .iter()
                    .map(|m| {
                        let [x, y, w, h] = m.work_rect();
                        WinRect { x: x - left, y: y - top, w, h }
                    })
                    .collect(),
            }
        })
        .collect()
}

fn monitors<R: Runtime>(app: &AppHandle<R>) -> Vec<Mon> {
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let wa = m.work_area();
            Mon {
                x: m.position().x,
                y: m.position().y,
                w: m.size().width as i32,
                h: m.size().height as i32,
                scale: m.scale_factor(),
                work: [wa.position.x, wa.position.y, wa.size.width as i32, wa.size.height as i32],
            }
        })
        .filter(|m| m.w > 0 && m.h > 0)
        .collect()
}

// ---------------------------------------------------------------- the capture

/// Freezes every monitor at once and shows the overlays over them. The «Full screen» mode takes only
/// the monitors that share the cursor's overlay.
pub fn start<R: Runtime>(app: &AppHandle<R>, mode: &str, from_settings: bool) {
    let mode = mode_of(mode);
    // a second press while choosing: start again from scratch
    hide_overlays(app);
    // the capture and the mark-up stay quick when a game or a render keeps the machine busy (boost.rs)
    crate::boost::raise();
    let cursor = app.cursor_position().ok().map(|p| (p.x.round() as i32, p.y.round() as i32));
    let mut groups = group_monitors(&monitors(app));
    if groups.is_empty() {
        log::warn!("screenshot: no monitors");
        crate::boost::lower();
        return;
    }
    if mode == "screen"
        && let Some((x, y)) = cursor
        && let Some(i) = groups.iter().position(|g| g.contains(x, y))
    {
        groups = vec![groups.swap_remove(i)];
    }
    let n = SEQ.fetch_add(1, Ordering::SeqCst);
    let s = app.state::<Store>().get();
    let lang = crate::i18n::current().code().to_owned();
    // every frame first, then the windows: one moment for all monitors
    let mut frames = Vec::new();
    for (i, g) in groups.iter().enumerate() {
        let bgra = match capture(g.left, g.top, g.w, g.h) {
            Ok(b) => b,
            Err(err) => {
                log::warn!("screenshot: cannot capture monitors {i}: {err}");
                continue;
            }
        };
        let info = ShotInfo {
            n,
            group: frames.len() as u32,
            mode: mode.to_owned(),
            w: g.w as u32,
            h: g.h as u32,
            scale: g.scale,
            windows: windows_on(g.left, g.top, g.w, g.h),
            monitors: g.monitors.clone(),
            work: g.work.clone(),
            cursor: cursor.filter(|&(x, y)| g.contains(x, y)).map(|(x, y)| [x - g.left, y - g.top]),
            after: s.after.clone(),
            color: s.color.clone(),
            format: s.format.clone(),
            lang: lang.clone(),
        };
        frames.push(Frame { info, left: g.left, top: g.top, bgra, from_settings });
    }
    let places: Vec<(ShotInfo, i32, i32)> = frames.iter().map(|f| (f.info.clone(), f.left, f.top)).collect();
    if places.is_empty() {
        // nothing was captured: no overlay will show, nothing to keep raised
        crate::boost::lower();
    }
    if let Ok(mut all) = FRAMES.lock() {
        *all = frames;
    }
    for (info, left, top) in places {
        let label = format!("{LABEL_PREFIX}{}", info.group);
        let place = |win: &tauri::WebviewWindow<R>| {
            let _ = win.set_position(PhysicalPosition::new(left, top));
            let _ = win.set_size(PhysicalSize::new(info.w, info.h));
        };
        if let Some(win) = app.get_webview_window(&label) {
            place(&win);
            if let Err(err) = win.emit_to(&label, EVENT_SHOT, &info) {
                log::warn!("screenshot: cannot emit {EVENT_SHOT}: {err}");
            }
            continue;
        }
        // the first time: the page asks `shot_state` once it has loaded
        let built = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("shot.html".into()))
            .title("LuxShot")
            .decorations(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .shadow(false)
            .visible(false)
            .focused(info.cursor.is_some())
            .build();
        match built {
            Ok(win) => {
                exclude_from_capture(&win);
                place(&win);
            }
            Err(err) => log::warn!("screenshot: cannot open the overlay {label}: {err}"),
        }
    }
}

/// Our own windows stay out of screenshots (the overlays, the pins).
pub fn exclude_from_capture<R: Runtime>(win: &tauri::WebviewWindow<R>) {
    #[cfg(windows)]
    if let Ok(hwnd) = win.hwnd() {
        use windows::Win32::UI::WindowsAndMessaging::{SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE};
        // SAFETY: our own live window.
        if let Err(err) = unsafe { SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE) } {
            log::debug!("screenshot: cannot exclude {} from capture: {err}", win.label());
        }
    }
    #[cfg(not(windows))]
    let _ = win;
}

/// The frame an overlay should show (its first load).
pub fn state(group: usize) -> Option<ShotInfo> {
    FRAMES.lock().ok().and_then(|f| f.get(group).map(|f| f.info.clone()))
}

/// An overlay has drawn its frame: now it may cover its monitors (no flash of an empty window). The
/// one under the cursor takes the keyboard.
pub fn show<R: Runtime>(app: &AppHandle<R>, label: &str) {
    let Some(w) = app.get_webview_window(label) else { return };
    let _ = w.show();
    let has_cursor = group_of(label).and_then(state).is_some_and(|s| s.cursor.is_some());
    let only = FRAMES.lock().map(|f| f.len() == 1).unwrap_or(true);
    if has_cursor || only {
        let _ = w.set_focus();
    }
}

/// An overlay is on screen now.
pub fn overlay_open<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.webview_windows().iter().any(|(label, w)| label.starts_with(LABEL_PREFIX) && w.is_visible().unwrap_or(false))
}

/// The global key that is also the overlay's «Save as» was pressed while an overlay is open: the
/// overlays do «Save as» (the one with a chosen area acts).
pub fn forward_save_as<R: Runtime>(app: &AppHandle<R>) {
    for (label, w) in app.webview_windows() {
        if label.starts_with(LABEL_PREFIX) && w.is_visible().unwrap_or(false) {
            let _ = w.emit_to(label.as_str(), EVENT_SAVE_AS, ());
        }
    }
}

fn hide_overlays<R: Runtime>(app: &AppHandle<R>) {
    for (label, w) in app.webview_windows() {
        if label.starts_with(LABEL_PREFIX) {
            let _ = w.hide();
        }
    }
    // no overlay: back to normal priority (boost.rs)
    crate::boost::lower();
}

/// Left without a result (Esc, right click with nothing chosen): a shot asked from the settings window
/// brings it back. `done` (a pixel's colour copied) counts as a result.
pub fn abort<R: Runtime>(app: &AppHandle<R>, done: bool) {
    let from_settings = FRAMES.lock().ok().is_some_and(|f| f.iter().any(|f| f.from_settings));
    cancel(app);
    if from_settings && !done {
        crate::open_settings(app);
    }
}

/// Done: every overlay hides (kept for the next press) and the frames are let go.
pub fn cancel<R: Runtime>(app: &AppHandle<R>) {
    hide_overlays(app);
    if let Ok(mut f) = FRAMES.lock() {
        f.clear();
    }
}

/// The person's choice on overlay `group`. `data` is the marked-up area as a data URL (a PNG for
/// `copy` and `pin`, the chosen format for `save` and `saveas`); `rect` is the area in the frame's
/// physical pixels (OCR reads the frame itself there). Returns the saved path, or for `ocr` a JSON
/// `{text, lines, lang, table}`. The error `no-text` means OCR found nothing.
pub fn finish<R: Runtime>(app: &AppHandle<R>, group: usize, action: &str, data: Option<&str>, rect: [u32; 4]) -> Result<String, String> {
    let settings = app.state::<Store>().get();
    if action == "ocr" {
        // the overlay stays open: a toast with «Show» or «As text»
        let (w, h, bgra) = crop(group, rect)?;
        let read = ocr(w, h, &bgra, &settings.ocr_lang)?;
        let text = read.lines.join("\n");
        if text.trim().is_empty() {
            return Err("no-text".into());
        }
        let found = table::detect(&read.words);
        match &found {
            Some(tab) => crate::clipboard::write_table(&table::tsv(tab), &table::html(tab))?,
            None => crate::clipboard::write_text(&text)?,
        }
        let lines = read.lines.iter().filter(|l| !l.trim().is_empty()).count();
        let shape = found.as_ref().map(|t| serde_json::json!({"rows": t.rows.len(), "cols": t.cols}));
        return Ok(serde_json::json!({"text": text, "lines": lines, "lang": read.lang, "table": shape}).to_string());
    }
    let data = data.ok_or_else(|| t("Нет картинки", "No picture").to_owned())?;
    let (ext, bytes) = decode_data_url(data)?;
    let out = match action {
        "copy" => {
            if ext != "png" {
                return Err(t("Не PNG", "Not a PNG").into());
            }
            crate::clipboard::write_png(&bytes)?;
            String::new()
        }
        "save" => write_file(&save_dir(&settings.dir), &bytes, ext)?.to_string_lossy().into_owned(),
        "saveas" => {
            // the dialog would open under the topmost overlays: hide them meanwhile, back if cancelled
            hide_overlays(app);
            let out = save_as(app, &save_dir(&settings.dir), bytes, ext);
            match &out {
                Ok(path) if !path.is_empty() => cancel(app),
                _ => {
                    let count = FRAMES.lock().map(|f| f.len()).unwrap_or(0);
                    for g in 0..count {
                        show(app, &format!("{LABEL_PREFIX}{g}"));
                    }
                }
            }
            return out;
        }
        "pin" => {
            if ext != "png" {
                return Err(t("Не PNG", "Not a PNG").into());
            }
            let (left, top, scale) = FRAMES.lock().ok().and_then(|f| f.get(group).map(|f| (f.left, f.top, f.info.scale))).unwrap_or((0, 0, 1.0));
            let (w, h) = png_size(&bytes).ok_or_else(|| t("Картинка не читается", "The picture cannot be read").to_owned())?;
            // the picture stays where the area was; the window's room for the shadow goes around it
            let pad = (f64::from(PIN_PAD) * scale).round() as i32;
            pin(app, bytes, left + rect[0] as i32 - pad, top + rect[1] as i32 - pad, w, h, pad as u32)?;
            String::new()
        }
        _ => return Err(t("Неизвестное действие", "Unknown action").into()),
    };
    // the overlays close only once it worked; an error leaves them open with a toast
    cancel(app);
    Ok(out)
}

// ---------------------------------------------------------------- pins

/// A picture over every window («Pin»): its own small window where the area was.
fn pin<R: Runtime>(app: &AppHandle<R>, png: Vec<u8>, x: i32, y: i32, w: u32, h: u32, pad: u32) -> Result<(), String> {
    let id = SEQ.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut p) = PINS.lock() {
        p.get_or_insert_with(HashMap::new).insert(id, png);
    }
    let win = WebviewWindowBuilder::new(app, format!("pin-{id}"), WebviewUrl::App("pin.html".into()))
        .title("LuxShot")
        .decorations(false)
        .transparent(true)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    exclude_from_capture(&win);
    let _ = win.set_position(PhysicalPosition::new(x, y));
    let _ = win.set_size(PhysicalSize::new(w.max(40) + pad * 2, h.max(40) + pad * 2));
    Ok(())
}

/// The pin's number from its window label.
pub fn pin_id(label: &str) -> Option<u32> {
    label.strip_prefix("pin-")?.parse().ok()
}

pub fn pin_close<R: Runtime>(app: &AppHandle<R>, label: &str) {
    if let Some(id) = pin_id(label)
        && let Ok(mut p) = PINS.lock()
        && let Some(map) = p.as_mut()
    {
        map.remove(&id);
    }
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.close();
    }
}

/// «Copy» / «Save» from a pin's menu. `data` is the picture in the chosen format for «Save» (the pin
/// draws it); «Copy» uses the PNG kept here.
pub fn pin_action<R: Runtime>(app: &AppHandle<R>, label: &str, action: &str, data: Option<&str>) -> Result<String, String> {
    let png = pin_id(label)
        .and_then(|id| PINS.lock().ok().and_then(|p| p.as_ref().and_then(|m| m.get(&id).cloned())))
        .ok_or_else(|| t("Картинки уже нет", "The picture is gone").to_owned())?;
    match action {
        "copy" => {
            crate::clipboard::write_png(&png)?;
            Ok(String::new())
        }
        "save" => {
            let dir = save_dir(&app.state::<Store>().get().dir);
            let (ext, bytes) = match data {
                Some(url) => decode_data_url(url)?,
                None => ("png", png),
            };
            Ok(write_file(&dir, &bytes, ext)?.to_string_lossy().into_owned())
        }
        _ => Err(t("Неизвестное действие", "Unknown action").into()),
    }
}

// ---------------------------------------------------------------- the protocol

/// `luxshot://frame/<n>/<group>` (a frozen frame, BMP) and `luxshot://pin/<id>` (PNG). CORS open, so the
/// overlay's canvas stays readable (toDataURL) with the picture drawn in it.
pub fn serve(path: &str) -> tauri::http::Response<Vec<u8>> {
    let respond = |status: u16, mime: &str, body: Vec<u8>| {
        tauri::http::Response::builder()
            .status(status)
            .header("Content-Type", mime)
            .header("Access-Control-Allow-Origin", "*")
            .header("Cache-Control", "no-store")
            .body(body)
            .unwrap_or_default()
    };
    let parts: Vec<&str> = path.trim_matches('/').split('/').collect();
    match parts.as_slice() {
        ["frame", n, group] => {
            let n: u32 = n.parse().unwrap_or(0);
            let group: usize = group.parse().unwrap_or(usize::MAX);
            let guard = FRAMES.lock();
            match guard.as_ref().ok().and_then(|f| f.get(group)).filter(|f| f.info.n == n) {
                Some(f) => respond(200, "image/bmp", bmp(f.info.w, f.info.h, &f.bgra)),
                None => respond(404, "text/plain", b"no frame".to_vec()),
            }
        }
        ["pin", id] => {
            let id: u32 = id.parse().unwrap_or(0);
            match PINS.lock().ok().and_then(|p| p.as_ref().and_then(|m| m.get(&id).cloned())) {
                Some(png) => respond(200, "image/png", png),
                None => respond(404, "text/plain", b"no pin".to_vec()),
            }
        }
        _ => respond(404, "text/plain", b"not found".to_vec()),
    }
}

/// A top-down 32-bit BMP (no compression): WebView2 shows it as is, nothing to encode.
pub fn bmp(w: u32, h: u32, bgra: &[u8]) -> Vec<u8> {
    let size = 14 + 40 + bgra.len();
    let mut out = Vec::with_capacity(size);
    out.extend_from_slice(b"BM");
    out.extend_from_slice(&(size as u32).to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&54u32.to_le_bytes());
    out.extend_from_slice(&40u32.to_le_bytes());
    out.extend_from_slice(&(w as i32).to_le_bytes());
    out.extend_from_slice(&(-(h as i32)).to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&32u16.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes()); // BI_RGB
    out.extend_from_slice(&(bgra.len() as u32).to_le_bytes());
    out.extend_from_slice(&[0u8; 16]);
    out.extend_from_slice(bgra);
    out
}

// ---------------------------------------------------------------- files

/// The folder «Save» writes to: the setting, else «Pictures\LuxShot».
pub fn save_dir(setting: &str) -> PathBuf {
    if !setting.is_empty() {
        return PathBuf::from(setting);
    }
    default_dir()
}

pub fn default_dir() -> PathBuf {
    crate::win::Known::Pictures.path().unwrap_or_else(crate::paths::data_dir).join("LuxShot")
}

/// «Скриншот 2026-11-28 14.32.05» / «Screenshot 2026-11-28 14.32.05», without the extension.
pub fn file_stem() -> String {
    format!("{} {}", t("Скриншот", "Screenshot"), crate::win::stamp())
}

/// A free name in `dir`: «<stem>.<ext>», else «<stem> (2).<ext>» and on.
pub fn free_name(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let mut path = dir.join(format!("{stem}.{ext}"));
    let mut i = 2;
    while path.exists() {
        path = dir.join(format!("{stem} ({i}).{ext}"));
        i += 1;
    }
    path
}

fn write_file(dir: &Path, bytes: &[u8], ext: &str) -> Result<PathBuf, String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", t("Папка недоступна", "The folder is not available")))?;
    let path = free_name(dir, &file_stem(), ext);
    std::fs::write(&path, bytes).map_err(|e| format!("{}: {e}", t("Не сохранилось", "Could not save")))?;
    log::info!("screenshot saved ({} KB)", bytes.len() / 1024);
    Ok(path)
}

/// Ctrl+Shift+S: Windows' «Save as» on the UI thread (an STA), the overlay already hidden.
fn save_as<R: Runtime>(app: &AppHandle<R>, dir: &Path, bytes: Vec<u8>, ext: &'static str) -> Result<String, String> {
    #[cfg(windows)]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        let dir = dir.to_path_buf();
        let name = format!("{}.{ext}", file_stem());
        let label = format!("{} {}", t("Картинка", "Picture"), ext.to_ascii_uppercase());
        app.run_on_main_thread(move || {
            let _ = tx.send(crate::win::save_dialog(&dir, &name, ext, &label).and_then(|p| match p {
                Some(path) => std::fs::write(&path, &bytes)
                    .map(|()| path.to_string_lossy().into_owned())
                    .map_err(|e| format!("{}: {e}", t("Не сохранилось", "Could not save"))),
                None => Ok(String::new()),
            }));
        })
        .map_err(|e| e.to_string())?;
        rx.recv().map_err(|_| t("Окно сохранения закрылось", "The save window closed").to_owned())?
    }
    #[cfg(not(windows))]
    {
        let _ = (app, dir, bytes, ext);
        Err("Windows only".into())
    }
}

/// A data URL from the overlay's canvas → (extension, bytes). PNG, JPEG and WebP only.
pub fn decode_data_url(url: &str) -> Result<(&'static str, Vec<u8>), String> {
    let (ext, b64) = if let Some(b) = url.strip_prefix("data:image/png;base64,") {
        ("png", b)
    } else if let Some(b) = url.strip_prefix("data:image/jpeg;base64,") {
        ("jpg", b)
    } else if let Some(b) = url.strip_prefix("data:image/webp;base64,") {
        ("webp", b)
    } else {
        return Err(t("Неизвестный формат картинки", "Unknown picture format").into());
    };
    if b64.len() / 4 * 3 > MAX_BYTES {
        return Err(t("Слишком большая картинка", "The picture is too big").into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|_| t("Картинка повреждена", "The picture is damaged").to_owned())?;
    let ok = match ext {
        "png" => png_size(&bytes).is_some(),
        "jpg" => bytes.starts_with(&[0xFF, 0xD8, 0xFF]),
        _ => bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
    };
    if !ok {
        return Err(t("Картинка повреждена", "The picture is damaged").into());
    }
    Ok((ext, bytes))
}

/// Width and height from a PNG's IHDR.
pub fn png_size(b: &[u8]) -> Option<(u32, u32)> {
    if b.len() < 24 || &b[..8] != b"\x89PNG\r\n\x1a\n" || &b[12..16] != b"IHDR" {
        return None;
    }
    let w = u32::from_be_bytes(b[16..20].try_into().ok()?);
    let h = u32::from_be_bytes(b[20..24].try_into().ok()?);
    (w > 0 && h > 0).then_some((w, h))
}

/// Frame `group`'s pixels inside `rect` (clamped to it).
fn crop(group: usize, rect: [u32; 4]) -> Result<(u32, u32, Vec<u8>), String> {
    let guard = FRAMES.lock().map_err(|_| t("Снимок недоступен", "The capture is not available"))?;
    let f = guard.get(group).ok_or_else(|| t("Снимка уже нет", "The capture is gone").to_owned())?;
    crop_bgra(f.info.w, f.info.h, &f.bgra, rect).ok_or_else(|| t("Пустая область", "The area is empty").into())
}

pub fn crop_bgra(fw: u32, fh: u32, bgra: &[u8], [x, y, w, h]: [u32; 4]) -> Option<(u32, u32, Vec<u8>)> {
    let x = x.min(fw);
    let y = y.min(fh);
    let w = w.min(fw - x);
    let h = h.min(fh - y);
    if w == 0 || h == 0 {
        return None;
    }
    let mut out = Vec::with_capacity((w * h * 4) as usize);
    for row in y..y + h {
        let start = ((row * fw + x) * 4) as usize;
        out.extend_from_slice(bgra.get(start..start + (w * 4) as usize)?);
    }
    Some((w, h, out))
}

// ---------------------------------------------------------------- Windows

#[cfg(windows)]
fn capture(left: i32, top: i32, w: i32, h: i32) -> Result<Vec<u8>, String> {
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, CAPTUREBLT, CreateCompatibleBitmap, CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDC,
        GetDIBits, HGDIOBJ, ReleaseDC, SRCCOPY, SelectObject,
    };
    if w <= 0 || h <= 0 {
        return Err("empty monitor".into());
    }
    let mut bgra = vec![0u8; (w * h * 4) as usize];
    // SAFETY: GDI handles created and released here; the buffer is w × h × 4 as the header says.
    unsafe {
        let screen = GetDC(None);
        let mem = CreateCompatibleDC(Some(screen));
        let bmp = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(mem, HGDIOBJ(bmp.0));
        let blt = BitBlt(mem, 0, 0, w, h, Some(screen), left, top, SRCCOPY | CAPTUREBLT);
        SelectObject(mem, old);
        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let lines = GetDIBits(mem, bmp, 0, h as u32, Some(bgra.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS);
        let _ = DeleteObject(HGDIOBJ(bmp.0));
        let _ = DeleteDC(mem);
        ReleaseDC(None, screen);
        blt.map_err(|e| e.to_string())?;
        if lines != h {
            return Err("GetDIBits".into());
        }
    }
    for px in bgra.as_chunks_mut::<4>().0 {
        px[3] = 255;
    }
    Ok(bgra)
}

#[cfg(not(windows))]
fn capture(_: i32, _: i32, _: i32, _: i32) -> Result<Vec<u8>, String> {
    Err("Windows only".into())
}

/// Visible top-level windows on the monitor, topmost first, as DWM draws them (no invisible borders),
/// not ours and not cloaked (other virtual desktops, suspended Store apps).
#[cfg(windows)]
fn windows_on(left: i32, top: i32, w: i32, h: i32) -> Vec<WinRect> {
    use windows::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute};
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, IsIconic, IsWindowVisible};
    use windows::core::BOOL;

    struct Acc {
        me: u32,
        out: Vec<RECT>,
    }
    unsafe extern "system" fn each(hwnd: HWND, lp: LPARAM) -> BOOL {
        // SAFETY: lp is the &mut Acc passed to EnumWindows below, alive for the call.
        let acc = unsafe { &mut *(lp.0 as *mut Acc) };
        // SAFETY: read-only queries on a window handle EnumWindows gave.
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
                return true.into();
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == acc.me {
                return true.into();
            }
            let mut cloaked = 0u32;
            let _ = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, (&mut cloaked as *mut u32).cast(), 4);
            if cloaked != 0 {
                return true.into();
            }
            let mut r = RECT::default();
            if DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, (&mut r as *mut RECT).cast(), size_of::<RECT>() as u32).is_ok()
                && r.right - r.left > 8
                && r.bottom - r.top > 8
            {
                acc.out.push(r);
            }
        }
        true.into()
    }
    let mut acc = Acc { me: std::process::id(), out: Vec::new() };
    // SAFETY: the callback only touches `acc` through lp during this call.
    let _ = unsafe { EnumWindows(Some(each), LPARAM(&mut acc as *mut Acc as isize)) };
    clip_windows(acc.out.iter().map(|r| (r.left, r.top, r.right, r.bottom)), left, top, w, h)
}

#[cfg(not(windows))]
fn windows_on(_: i32, _: i32, _: i32, _: i32) -> Vec<WinRect> {
    Vec::new()
}

/// Screen rects → the monitor's, clipped; the ones off the monitor go.
pub fn clip_windows(rects: impl Iterator<Item = (i32, i32, i32, i32)>, left: i32, top: i32, w: i32, h: i32) -> Vec<WinRect> {
    let mut out = Vec::new();
    for (l, t, r, b) in rects {
        let (l, t, r, b) = ((l - left).max(0), (t - top).max(0), (r - left).min(w), (b - top).min(h));
        if r - l < 8 || b - t < 8 {
            continue;
        }
        let rect = WinRect { x: l, y: t, w: r - l, h: b - t };
        if !out.contains(&rect) {
            out.push(rect);
        }
        if out.len() >= 64 {
            break;
        }
    }
    out
}

// ---------------------------------------------------------------- text recognition

/// A recognition language Windows has: its tag and its name in Windows' language.
#[derive(Clone, Debug, Serialize)]
pub struct OcrLang {
    pub tag: String,
    pub name: String,
}

/// Keeps the process's multithreaded COM apartment alive for good. The `windows` crate caches WinRT
/// factories (OcrEngine's) process-wide; they belong to the MTA they were made in, and the MTA goes
/// away when its last thread ends. Without this, listing the OCR languages and then reading text, each
/// on a short thread of its own, used a dead factory and crashed the app.
#[cfg(windows)]
fn keep_mta() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        // SAFETY: a plain call; the usage is never released on purpose (the process's lifetime).
        if let Err(err) = unsafe { windows::Win32::System::Com::CoIncrementMTAUsage() } {
            log::warn!("cannot keep the COM apartment: {err}");
        }
    });
}

/// The OCR languages installed in Windows («Language packs» with «Optical character recognition»).
#[cfg(windows)]
pub fn ocr_languages() -> Vec<OcrLang> {
    keep_mta();
    std::thread::spawn(|| {
        use windows::Media::Ocr::OcrEngine;
        use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
        // SAFETY: this short-lived thread's apartment.
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let mut out = Vec::new();
        if let Ok(list) = OcrEngine::AvailableRecognizerLanguages() {
            for l in list {
                let tag = l.LanguageTag().map(|s| s.to_string()).unwrap_or_default();
                let name = l.NativeName().map(|s| s.to_string()).unwrap_or_else(|_| tag.clone());
                if !tag.is_empty() {
                    out.push(OcrLang { tag, name });
                }
            }
        }
        out
    })
    .join()
    .unwrap_or_default()
}

#[cfg(not(windows))]
pub fn ocr_languages() -> Vec<OcrLang> {
    Vec::new()
}

/// What OCR read: its lines, every word with its box (for tables), the language's own name.
#[derive(Debug, Default)]
pub struct Read {
    pub lines: Vec<String>,
    pub words: Vec<table::Word>,
    pub lang: String,
}

/// Windows.Media.Ocr (offline) in `lang` (a tag), else the Windows profile's languages. On its own MTA
/// thread: the command threads are not COM-ready.
#[cfg(windows)]
pub fn ocr(w: u32, h: u32, bgra: &[u8], lang: &str) -> Result<Read, String> {
    keep_mta();
    let bgra = bgra.to_vec();
    let lang = lang.to_owned();
    std::thread::spawn(move || -> Result<Read, String> {
        use windows::Globalization::Language;
        use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap};
        use windows::Media::Ocr::OcrEngine;
        use windows::Storage::Streams::DataWriter;
        use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
        use windows::core::HSTRING;
        // SAFETY: this short-lived thread's apartment.
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let chosen = (!lang.is_empty())
            .then(|| Language::CreateLanguage(&HSTRING::from(lang.as_str())).ok().and_then(|l| OcrEngine::TryCreateFromLanguage(&l).ok()))
            .flatten();
        let engine = chosen
            .or_else(|| OcrEngine::TryCreateFromUserProfileLanguages().ok())
            .ok_or_else(|| t("Распознавание текста недоступно: в Windows нет языкового пакета с OCR", "Text recognition is unavailable: Windows has no language pack with OCR").to_owned())?;
        let max = OcrEngine::MaxImageDimension().unwrap_or(2600);
        if w > max || h > max {
            return Err(format!("{} {max} px", t("Область слишком большая для распознавания, предел", "The area is too big to read, the limit is")));
        }
        let writer = DataWriter::new().map_err(|e| e.to_string())?;
        writer.WriteBytes(&bgra).map_err(|e| e.to_string())?;
        let buffer = writer.DetachBuffer().map_err(|e| e.to_string())?;
        let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(&buffer, BitmapPixelFormat::Bgra8, w as i32, h as i32, BitmapAlphaMode::Premultiplied)
            .map_err(|e| e.to_string())?;
        let result = engine.RecognizeAsync(&bitmap).and_then(|op| op.join()).map_err(|e| e.to_string())?;
        let mut read = Read::default();
        for line in result.Lines().map_err(|e| e.to_string())? {
            if let Ok(text) = line.Text() {
                read.lines.push(text.to_string());
            }
            for word in line.Words().into_iter().flatten() {
                if let (Ok(text), Ok(r)) = (word.Text(), word.BoundingRect()) {
                    read.words.push(table::Word { text: text.to_string(), x: r.X, y: r.Y, w: r.Width, h: r.Height });
                }
            }
        }
        read.lang = engine.RecognizerLanguage().and_then(|l| l.NativeName()).map(|t| t.to_string()).unwrap_or_default().to_lowercase();
        Ok(read)
    })
    .join()
    .map_err(|_| t("Распознавание текста упало", "Text recognition crashed").to_owned())?
}

#[cfg(not(windows))]
pub fn ocr(_: u32, _: u32, _: &[u8], _: &str) -> Result<Read, String> {
    Err("Windows only".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing;

    fn put_frame(n: u32, w: u32, h: u32, bgra: Vec<u8>) {
        let info = ShotInfo {
            n,
            group: 0,
            mode: "area".into(),
            w,
            h,
            scale: 1.0,
            windows: vec![],
            monitors: vec![WinRect { x: 0, y: 0, w: w as i32, h: h as i32 }],
            work: vec![WinRect { x: 0, y: 0, w: w as i32, h: h as i32 }],
            cursor: None,
            after: "panel".into(),
            color: "#D9C26A".into(),
            format: "png".into(),
            lang: "en".into(),
        };
        *FRAMES.lock().unwrap() = vec![Frame { info, left: 0, top: 0, bgra, from_settings: false }];
    }

    fn png_of(w: u32, h: u32) -> Vec<u8> {
        let mut out = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut out, w, h);
            enc.set_color(png::ColorType::Rgba);
            enc.write_header().unwrap().write_image_data(&vec![200; (w * h * 4) as usize]).unwrap();
        }
        out
    }

    fn url(mime: &str, bytes: &[u8]) -> String {
        format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
    }

    #[test]
    fn the_protocol_serves_the_frame_and_the_pins() {
        let _turn = testing::serial();
        put_frame(7, 2, 1, vec![1, 2, 3, 255, 4, 5, 6, 255]);
        let r = serve("/frame/7/0");
        assert_eq!(r.status(), 200);
        assert_eq!(r.headers()["Content-Type"], "image/bmp");
        assert_eq!(r.headers()["Access-Control-Allow-Origin"], "*", "the overlay's canvas must stay readable");
        assert_eq!(r.body(), &bmp(2, 1, &[1, 2, 3, 255, 4, 5, 6, 255]));
        assert_eq!(serve("/frame/8/0").status(), 404, "an old frame number");
        assert_eq!(serve("/frame/7/1").status(), 404, "no such group");
        assert_eq!(serve("/frame/7").status(), 404, "the group is needed");
        assert_eq!(serve("/frame/x/0").status(), 404);
        assert_eq!(serve("/elsewhere").status(), 404);
        PINS.lock().unwrap().get_or_insert_with(HashMap::new).insert(4242, png_of(1, 1));
        let r = serve("/pin/4242");
        assert_eq!(r.status(), 200);
        assert_eq!(r.headers()["Content-Type"], "image/png");
        PINS.lock().unwrap().as_mut().unwrap().remove(&4242);
        assert_eq!(serve("/pin/4242").status(), 404);
        FRAMES.lock().unwrap().clear();
        assert_eq!(serve("/frame/7/0").status(), 404, "no frame once the overlay is done");
    }

    #[test]
    fn save_writes_each_format_and_lets_the_frame_go() {
        let _turn = testing::serial();
        let dir = testing::temp_dir("save");
        let app = testing::app(&dir);
        let shots = dir.join("shots");
        let jpg = [0xFF, 0xD8, 0xFF, 0xE0, 0, 16];
        let webp = *b"RIFF\x04\0\0\0WEBPVP8 ";
        for (mime, ext, bytes) in [("image/png", "png", png_of(2, 2)), ("image/jpeg", "jpg", jpg.to_vec()), ("image/webp", "webp", webp.to_vec())] {
            put_frame(1, 4, 4, vec![255; 64]);
            let path = finish(app.handle(), 0, "save", Some(&url(mime, &bytes)), [0, 0, 2, 2]).unwrap();
            let path = PathBuf::from(path);
            assert_eq!(path.parent(), Some(shots.as_path()), "into the folder the settings name");
            assert_eq!(path.extension().unwrap(), ext);
            assert_eq!(std::fs::read(&path).unwrap(), bytes);
            assert!(state(0).is_none(), "a result closes the overlay");
        }
        assert_eq!(std::fs::read_dir(&shots).unwrap().count(), 3, "three files, none overwritten");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn wrong_requests_fail_and_keep_the_overlay() {
        let _turn = testing::serial();
        let dir = testing::temp_dir("wrong");
        let app = testing::app(&dir);
        put_frame(2, 4, 4, vec![255; 64]);
        let jpeg = url("image/jpeg", &[0xFF, 0xD8, 0xFF, 0xE0]);
        assert!(finish(app.handle(), 0, "copy", Some(&jpeg), [0, 0, 1, 1]).is_err(), "the clipboard takes a PNG only");
        assert!(finish(app.handle(), 0, "pin", Some(&jpeg), [0, 0, 1, 1]).is_err(), "a pin takes a PNG only");
        assert!(finish(app.handle(), 0, "fly", Some(&url("image/png", &png_of(1, 1))), [0, 0, 1, 1]).is_err());
        assert!(finish(app.handle(), 0, "save", None, [0, 0, 1, 1]).is_err(), "nothing to save");
        assert!(finish(app.handle(), 0, "save", Some("data:image/gif;base64,R0lG"), [0, 0, 1, 1]).is_err());
        assert!(state(0).is_some(), "an error leaves the overlay open with a toast");
        cancel(app.handle());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn text_recognition_reads_the_frame() {
        let _turn = testing::serial();
        let dir = testing::temp_dir("ocr");
        let app = testing::app(&dir);
        // a white area: Windows OCR runs (offline) and finds nothing
        put_frame(3, 64, 32, vec![255; 64 * 32 * 4]);
        match finish(app.handle(), 0, "ocr", None, [0, 0, 64, 32]) {
            Err(e) if e == "no-text" => {}
            // a Windows without any OCR language pack
            Err(e) if e.contains("OCR") => eprintln!("OCR unavailable here: {e}"),
            other => panic!("unexpected: {other:?}"),
        }
        assert!(state(0).is_some(), "reading text keeps the overlay open");
        assert!(finish(app.handle(), 0, "ocr", None, [64, 0, 5, 5]).is_err(), "an area outside the frame");
        cancel(app.handle());
        assert!(finish(app.handle(), 0, "ocr", None, [0, 0, 5, 5]).is_err(), "no frame any more");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn leaving_lets_the_frame_go() {
        let _turn = testing::serial();
        let dir = testing::temp_dir("abort");
        let app = testing::app(&dir);
        put_frame(4, 1, 1, vec![0, 0, 0, 255]);
        assert_eq!(state(0).map(|s| s.n), Some(4));
        abort(app.handle(), false);
        assert!(state(0).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn pins_copy_save_and_close() {
        let _turn = testing::serial();
        let dir = testing::temp_dir("pins");
        let app = testing::app(&dir);
        assert!(pin_action(app.handle(), "pin-123456", "copy", None).is_err(), "no such pin");
        assert!(pin_action(app.handle(), "settings", "save", None).is_err(), "not a pin");
        let png = png_of(3, 3);
        PINS.lock().unwrap().get_or_insert_with(HashMap::new).insert(777, png.clone());
        assert!(pin_action(app.handle(), "pin-777", "fly", None).is_err());
        let saved = pin_action(app.handle(), "pin-777", "save", None).unwrap();
        assert_eq!(std::fs::read(&saved).unwrap(), png, "a pin saves its own PNG");
        let jpg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2];
        let saved = pin_action(app.handle(), "pin-777", "save", Some(&url("image/jpeg", &jpg))).unwrap();
        assert!(saved.ends_with(".jpg"), "or the picture it drew in the chosen format");
        pin_close(app.handle(), "pin-777");
        assert!(PINS.lock().unwrap().as_ref().is_none_or(|m| !m.contains_key(&777)));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn file_names_and_folders() {
        let stem = file_stem();
        assert!(stem.starts_with("Скриншот ") || stem.starts_with("Screenshot "), "{stem}");
        let stamp = stem.rsplit_once(' ').map(|(d, t)| (d.rsplit(' ').next().unwrap_or(""), t)).unwrap();
        assert_eq!((stamp.0.len(), stamp.1.len()), (10, 8), "«2026-11-28 14.32.05»: {stem}");
        assert_eq!(save_dir("D:\\Shots"), PathBuf::from("D:\\Shots"));
        assert_eq!(save_dir(""), default_dir());
        assert!(default_dir().ends_with("LuxShot"));
    }

    #[test]
    fn ocr_languages_are_listed() {
        for l in ocr_languages() {
            assert!(!l.tag.is_empty() && !l.name.is_empty(), "{l:?}");
        }
    }

    /// The settings list the languages, then the overlay reads text, each on a short thread: this
    /// crashed the process before `keep_mta`.
    #[test]
    fn listing_languages_then_reading_text_does_not_crash() {
        let _turn = testing::serial();
        for _ in 0..3 {
            let _ = ocr_languages();
            match ocr(32, 16, &[255; 32 * 16 * 4], "") {
                Ok(read) => assert!(read.lines.join("").trim().is_empty() && read.words.is_empty(), "a white area has no text"),
                Err(e) => assert!(e.contains("OCR"), "{e}"),
            }
        }
    }

    #[test]
    fn monitors_with_one_scale_share_an_overlay() {
        // the 2560 × 1440 above and to the left of a 1920 × 1080, both at 100 %; the taskbar (48) is on
        // the lower one
        let mons = [
            Mon { x: -313, y: -1440, w: 2560, h: 1440, scale: 1.0, work: [-313, -1440, 2560, 1440] },
            Mon { x: 0, y: 0, w: 1920, h: 1080, scale: 1.0, work: [0, 0, 1920, 1032] },
        ];
        let g = group_monitors(&mons);
        assert_eq!(g.len(), 1, "one overlay: an area may cross between them");
        assert_eq!((g[0].left, g[0].top, g[0].w, g[0].h), (-313, -1440, 2560, 2520));
        assert_eq!(g[0].monitors, vec![WinRect { x: 0, y: 0, w: 2560, h: 1440 }, WinRect { x: 313, y: 1440, w: 1920, h: 1080 }]);
        assert!(g[0].contains(100, 100), "the cursor on the lower monitor");
        assert!(g[0].contains(-300, -1000), "on the upper one");
        assert!(!g[0].contains(2000, 500), "not in the empty corner of the rectangle");
        assert_eq!(g[0].work, vec![WinRect { x: 0, y: 0, w: 2560, h: 1440 }, WinRect { x: 313, y: 1440, w: 1920, h: 1032 }], "work areas in the frame");
    }

    #[test]
    fn monitors_with_other_scales_get_their_own_overlays() {
        let mons = [
            Mon { x: 0, y: 0, w: 1920, h: 1080, scale: 1.0, work: [0, 0, 1920, 1040] },
            // Windows gave no work area: the whole monitor
            Mon { x: 1920, y: 0, w: 3840, h: 2160, scale: 1.5, work: [0, 0, 0, 0] },
            // a taskbar on the left
            Mon { x: -1920, y: 0, w: 1920, h: 1080, scale: 1.0, work: [-1858, 0, 1858, 1080] },
        ];
        let g = group_monitors(&mons);
        assert_eq!(g.len(), 2);
        assert_eq!((g[0].left, g[0].w, g[0].scale, g[0].monitors.len()), (-1920, 3840, 1.0, 2));
        assert_eq!((g[1].left, g[1].w, g[1].scale), (1920, 3840, 1.5));
        assert_eq!(g[1].work, vec![WinRect { x: 0, y: 0, w: 3840, h: 2160 }]);
        assert_eq!(g[0].work, vec![WinRect { x: 1920, y: 0, w: 1920, h: 1040 }, WinRect { x: 62, y: 0, w: 1858, h: 1080 }]);
        assert!(group_monitors(&[]).is_empty());
        assert_eq!((group_of("shot-0"), group_of("shot-3"), group_of("settings"), group_of("shot-x")), (Some(0), Some(3), None, None));
    }

    #[test]
    fn bmp_is_top_down_32_bit() {
        let b = bmp(2, 1, &[1, 2, 3, 255, 4, 5, 6, 255]);
        assert_eq!(&b[..2], b"BM");
        assert_eq!(b.len(), 54 + 8);
        assert_eq!(i32::from_le_bytes(b[22..26].try_into().unwrap()), -1);
        assert_eq!(u16::from_le_bytes(b[28..30].try_into().unwrap()), 32);
        assert_eq!(&b[54..], &[1, 2, 3, 255, 4, 5, 6, 255]);
    }

    #[test]
    fn crop_takes_the_rows_inside() {
        // 3 × 2, each pixel's B = its index
        let px: Vec<u8> = (0..6u8).flat_map(|i| [i, 0, 0, 255]).collect();
        let (w, h, out) = crop_bgra(3, 2, &px, [1, 0, 2, 2]).unwrap();
        assert_eq!((w, h), (2, 2));
        assert_eq!(out.chunks(4).map(|p| p[0]).collect::<Vec<_>>(), vec![1, 2, 4, 5]);
        assert!(crop_bgra(3, 2, &px, [3, 0, 2, 2]).is_none());
        let (w, _, _) = crop_bgra(3, 2, &px, [2, 0, 9, 9]).unwrap();
        assert_eq!(w, 1);
    }

    #[test]
    fn windows_are_clipped_to_the_monitor() {
        let rects = vec![(-10, -10, 50, 50), (100, 100, 300, 200), (5000, 0, 5100, 100), (100, 100, 300, 200)];
        let out = clip_windows(rects.into_iter(), 0, 0, 1920, 1080);
        assert_eq!(out, vec![WinRect { x: 0, y: 0, w: 50, h: 50 }, WinRect { x: 100, y: 100, w: 200, h: 100 }]);
        // a second monitor at x 1920
        let out = clip_windows(vec![(2000, 10, 2100, 110)].into_iter(), 1920, 0, 1920, 1080);
        assert_eq!(out, vec![WinRect { x: 80, y: 10, w: 100, h: 100 }]);
    }

    #[test]
    fn data_urls_by_format() {
        let mut png = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut png, 3, 2);
            enc.set_color(png::ColorType::Rgba);
            enc.write_header().unwrap().write_image_data(&[0; 24]).unwrap();
        }
        assert_eq!(png_size(&png), Some((3, 2)));
        assert_eq!(png_size(b"nope"), None);
        let b64 = |b: &[u8]| base64::engine::general_purpose::STANDARD.encode(b);
        assert_eq!(decode_data_url(&format!("data:image/png;base64,{}", b64(&png))).unwrap(), ("png", png.clone()));
        let jpg = [0xFF, 0xD8, 0xFF, 0xE0, 0, 0];
        assert_eq!(decode_data_url(&format!("data:image/jpeg;base64,{}", b64(&jpg))).unwrap().0, "jpg");
        let webp = *b"RIFF\0\0\0\0WEBPVP8 ";
        assert_eq!(decode_data_url(&format!("data:image/webp;base64,{}", b64(&webp))).unwrap().0, "webp");
        assert!(decode_data_url(&format!("data:image/jpeg;base64,{}", b64(&png))).is_err(), "a PNG labelled JPEG");
        assert!(decode_data_url("data:image/gif;base64,AAAA").is_err());
        assert!(decode_data_url("data:image/png;base64,***").is_err());
    }

    #[test]
    fn names_never_overwrite() {
        let dir = std::env::temp_dir().join(format!("luxshot-names-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let first = free_name(&dir, "Shot", "png");
        assert_eq!(first.file_name().unwrap(), "Shot.png");
        std::fs::write(&first, b"x").unwrap();
        assert_eq!(free_name(&dir, "Shot", "png").file_name().unwrap(), "Shot (2).png");
        assert_eq!(free_name(&dir, "Shot", "jpg").file_name().unwrap(), "Shot.jpg");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn modes_and_pins() {
        assert_eq!(mode_of("ocr"), "ocr");
        assert_eq!(mode_of("anything"), "area");
        assert_eq!(pin_id("pin-12"), Some(12));
        assert_eq!(pin_id("settings"), None);
    }
}
