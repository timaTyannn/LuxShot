//! «Which programs the keys work in» (the settings' «Programs»): everywhere, everywhere except the listed
//! programs, or only in them. The rule is checked against the program of the window in front. While a
//! program the keys must not work in is in front, LuxShot lets its keys go, so the press reaches that
//! program (Ctrl+Shift+S stays its own «Save as»), and takes them back when it leaves (hotkeys.rs).

use serde::Serialize;

/// `all` | `except` | `only`, as in `settings.json` (`apps_mode`).
pub const MODES: [&str; 3] = ["all", "except", "only"];
/// More than anyone would list; a longer list is cut.
pub const MAX_APPS: usize = 64;

/// What is in front: one of LuxShot's own windows, a program (its exe name, lower case), or a window
/// whose program cannot be read.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Front {
    Own,
    Exe(String),
    Unknown,
}

/// The rule acts at all: «everywhere but» or «only in» (as LuxMorph: «only in» with an empty list means
/// nowhere, and the settings say the list is empty).
pub fn rule_on(mode: &str) -> bool {
    mode == "except" || mode == "only"
}

/// Do the keys work with `front` in front? LuxShot's own windows (the overlay, the settings) always.
pub fn works_in(mode: &str, apps: &[String], front: &Front) -> bool {
    if !rule_on(mode) {
        return true;
    }
    let listed = |exe: &str| apps.iter().any(|a| a == exe);
    match (mode, front) {
        (_, Front::Own) => true,
        ("except", Front::Exe(exe)) => !listed(exe),
        ("only", Front::Exe(exe)) => listed(exe),
        // a program that cannot be named is not on any list
        ("only", Front::Unknown) => false,
        _ => true,
    }
}

/// «C:\Program Files\Adobe\Photoshop.EXE» or « photoshop.exe » → «photoshop.exe»; not an exe → `None`.
pub fn exe_name(raw: &str) -> Option<String> {
    let name = raw.trim().rsplit(['\\', '/']).next()?.trim().to_lowercase();
    let ok = name.len() > ".exe".len() && name.len() <= 255 && name.ends_with(".exe") && !name.chars().any(|c| c.is_control() || "<>:\"|?*".contains(c));
    ok.then_some(name)
}

/// The list as it is kept: exe names only, lower case, each once, in the order given, at most `MAX_APPS`.
pub fn clean_list(list: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for name in list.iter().filter_map(|a| exe_name(a)) {
        if out.len() < MAX_APPS && !out.contains(&name) {
            out.push(name);
        }
    }
    out
}

/// A program with a window open now, for «Add»: its exe name and one of its window titles.
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct Running {
    pub exe: String,
    pub title: String,
}

#[cfg(windows)]
mod imp {
    use std::sync::OnceLock;

    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
    use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW};
    use windows::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook};
    use windows::Win32::UI::WindowsAndMessaging::{
        DispatchMessageW, EVENT_SYSTEM_FOREGROUND, EnumChildWindows, EnumWindows, GW_OWNER, GWL_EXSTYLE, GetForegroundWindow, GetMessageW, GetWindow, GetWindowLongW, GetWindowTextLengthW,
        GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible, MSG, WINEVENT_OUTOFCONTEXT, WS_EX_TOOLWINDOW,
    };
    use windows::core::{BOOL, PWSTR};

    use super::{Front, Running, exe_name};

    /// The program of the window in front now.
    pub fn front() -> Front {
        // SAFETY: no arguments; a null window is handled.
        let hwnd = unsafe { GetForegroundWindow() };
        if hwnd.is_invalid() { Front::Unknown } else { of_window(hwnd) }
    }

    fn pid_of(hwnd: HWND) -> u32 {
        let mut pid = 0u32;
        // SAFETY: a window handle (a dead one only gives 0) and a local out-value.
        unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
        pid
    }

    fn of_window(hwnd: HWND) -> Front {
        let pid = pid_of(hwnd);
        if pid == 0 {
            return Front::Unknown;
        }
        if pid == std::process::id() {
            return Front::Own;
        }
        match exe_of(pid) {
            // a Store app's frame belongs to ApplicationFrameHost; the app itself is a child window of
            // another process
            Some(exe) if exe == "applicationframehost.exe" => app_inside(hwnd, pid).and_then(exe_of).map_or(Front::Exe(exe), Front::Exe),
            Some(exe) => Front::Exe(exe),
            None => Front::Unknown,
        }
    }

    /// The process of the first child window that is not the frame's own.
    fn app_inside(frame: HWND, frame_pid: u32) -> Option<u32> {
        struct Find {
            frame_pid: u32,
            found: Option<u32>,
        }
        unsafe extern "system" fn each(hwnd: HWND, data: LPARAM) -> BOOL {
            // SAFETY: `data` is the `Find` below, alive for the whole enumeration.
            let find = unsafe { &mut *(data.0 as *mut Find) };
            let pid = pid_of(hwnd);
            if pid != 0 && pid != find.frame_pid {
                find.found = Some(pid);
                return false.into();
            }
            true.into()
        }
        let mut find = Find { frame_pid, found: None };
        // SAFETY: the callback only reads windows and writes `find`, which outlives the call.
        let _ = unsafe { EnumChildWindows(Some(frame), Some(each), LPARAM(&mut find as *mut Find as isize)) };
        find.found
    }

    /// A process's exe name, lower case; `None` if it cannot be opened (a protected process).
    pub fn exe_of(pid: u32) -> Option<String> {
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        // SAFETY: limited query rights only; the handle is closed; `buf` and `len` are local.
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let read = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len);
            let _ = CloseHandle(h);
            read.ok()?;
        }
        exe_name(&String::from_utf16_lossy(&buf[..len as usize]))
    }

    /// Programs with a window on the taskbar now (visible, top level, not a tool window, not hidden by
    /// DWM, with a title), each once, without LuxShot, by name.
    pub fn running() -> Vec<Running> {
        unsafe extern "system" fn each(hwnd: HWND, data: LPARAM) -> BOOL {
            // SAFETY: `data` is the list below, alive for the whole enumeration; the rest only reads.
            let list = unsafe { &mut *(data.0 as *mut Vec<Running>) };
            unsafe {
                let owned = GetWindow(hwnd, GW_OWNER).is_ok_and(|o| !o.is_invalid());
                let tool = (GetWindowLongW(hwnd, GWL_EXSTYLE) as u32) & WS_EX_TOOLWINDOW.0 != 0;
                if !IsWindowVisible(hwnd).as_bool() || owned || tool || GetWindowTextLengthW(hwnd) == 0 {
                    return true.into();
                }
                let mut cloaked = 0u32;
                let _ = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, (&mut cloaked as *mut u32).cast(), size_of::<u32>() as u32);
                if cloaked != 0 {
                    return true.into();
                }
                if let Front::Exe(exe) = of_window(hwnd)
                    && !list.iter().any(|r| r.exe == exe)
                {
                    let mut text = [0u16; 256];
                    let n = GetWindowTextW(hwnd, &mut text).max(0) as usize;
                    list.push(Running { exe, title: String::from_utf16_lossy(&text[..n]) });
                }
            }
            true.into()
        }
        let mut list: Vec<Running> = Vec::new();
        // SAFETY: the callback writes only `list`, which outlives the call.
        let _ = unsafe { EnumWindows(Some(each), LPARAM(&mut list as *mut Vec<Running> as isize)) };
        list.sort_by(|a, b| a.exe.cmp(&b.exe));
        list
    }

    static ON_FRONT: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

    unsafe extern "system" fn on_event(_hook: HWINEVENTHOOK, _event: u32, _hwnd: HWND, _object: i32, _child: i32, _thread: u32, _time: u32) {
        if let Some(f) = ON_FRONT.get() {
            f();
        }
    }

    /// Calls `on_change` (on its own thread) each time another window comes to the front. Once per run.
    pub fn watch(on_change: impl Fn() + Send + Sync + 'static) {
        if ON_FRONT.set(Box::new(on_change)).is_err() {
            return;
        }
        let spawned = std::thread::Builder::new().name("luxshot-front".into()).spawn(|| {
            // SAFETY: an out-of-context hook: Windows calls `on_event` on this thread while it pumps
            // messages, which it does for the rest of the run.
            unsafe {
                let hook = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, None, Some(on_event), 0, 0, WINEVENT_OUTOFCONTEXT);
                if hook.is_invalid() {
                    log::warn!("cannot watch the window in front: the «Programs» rule acts only at start");
                    return;
                }
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                    DispatchMessageW(&msg);
                }
            }
        });
        if let Err(err) = spawned {
            log::warn!("cannot start the window watcher: {err}");
        }
    }
}

#[cfg(all(windows, test))]
use imp::exe_of;
#[cfg(windows)]
pub use imp::{front, running, watch};

#[cfg(not(windows))]
pub fn front() -> Front {
    Front::Unknown
}

#[cfg(not(windows))]
pub fn running() -> Vec<Running> {
    Vec::new()
}

#[cfg(not(windows))]
pub fn watch(_on_change: impl Fn() + Send + Sync + 'static) {}

#[cfg(test)]
mod tests {
    use super::*;

    fn list(names: &[&str]) -> Vec<String> {
        names.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn where_the_keys_work() {
        let apps = list(&["photoshop.exe", "figma.exe"]);
        let ps = Front::Exe("photoshop.exe".into());
        let word = Front::Exe("winword.exe".into());
        // everywhere
        assert!(works_in("all", &apps, &ps) && works_in("all", &apps, &word) && works_in("all", &apps, &Front::Unknown));
        // everywhere except the list
        assert!(!works_in("except", &apps, &ps), "not in a listed program");
        assert!(works_in("except", &apps, &word));
        assert!(works_in("except", &apps, &Front::Unknown), "an unnamed program is not on the list");
        // only in the list
        assert!(works_in("only", &apps, &ps));
        assert!(!works_in("only", &apps, &word));
        assert!(!works_in("only", &apps, &Front::Unknown));
        // LuxShot's own windows always: the overlay must take its own «Save as»
        assert!(works_in("except", &apps, &Front::Own) && works_in("only", &apps, &Front::Own));
        // an empty list: «everywhere but» nothing is everywhere, «only in» nothing is nowhere (as LuxMorph)
        assert!(works_in("except", &[], &ps));
        assert!(!works_in("only", &[], &word));
        assert!(works_in("only", &[], &Front::Own), "but LuxShot's own windows");
        assert!(!rule_on("all") && rule_on("only") && rule_on("except") && !rule_on("sometimes"));
        // an unknown mode acts as «everywhere»
        assert!(works_in("sometimes", &apps, &ps));
    }

    #[test]
    fn programs_are_kept_by_exe_name() {
        assert_eq!(exe_name(r"C:\Program Files\Adobe\Photoshop 2026\Photoshop.EXE").as_deref(), Some("photoshop.exe"));
        assert_eq!(exe_name(" figma.exe ").as_deref(), Some("figma.exe"));
        assert_eq!(exe_name("D:/tools/obs64.exe").as_deref(), Some("obs64.exe"));
        assert_eq!(exe_name("notes.txt"), None);
        assert_eq!(exe_name(".exe"), None);
        assert_eq!(exe_name(""), None);
        assert_eq!(exe_name("bad|name.exe"), None);
        let cleaned = clean_list(&list(&["Photoshop.exe", r"C:\x\photoshop.exe", "readme.md", "Figma.exe"]));
        assert_eq!(cleaned, list(&["photoshop.exe", "figma.exe"]), "names only, each once, in order");
        let many: Vec<String> = (0..100).map(|i| format!("app{i}.exe")).collect();
        assert_eq!(clean_list(&many).len(), MAX_APPS);
    }

    #[cfg(windows)]
    #[test]
    fn the_programs_on_screen_can_be_named() {
        // this test's own exe
        let me = exe_of(std::process::id()).expect("our own process can be read");
        assert!(me.ends_with(".exe"), "{me}");
        // what is open now: names only, each once, never LuxShot's own process
        let open = running();
        for r in &open {
            assert!(exe_name(&r.exe).as_deref() == Some(r.exe.as_str()), "{}", r.exe);
            assert_eq!(open.iter().filter(|o| o.exe == r.exe).count(), 1);
        }
        // the window in front is named or unknown, never a crash
        let _ = front();
    }
}
