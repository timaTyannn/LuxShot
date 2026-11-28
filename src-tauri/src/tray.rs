//! The tray icon: a left click takes an area; the menu has the four modes, the screenshots folder,
//! the settings and «Quit». The words follow the interface language ([`relabel`]).

use tauri::{
    AppHandle, Manager, Runtime, Wry,
    image::Image,
    menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
};

use crate::i18n::t;

const TRAY_ID: &str = "luxshot";
const TRAY_PNG: &[u8] = include_bytes!("../icons/tray.png");

/// The menu's items, kept to rename them when the language changes.
pub struct TrayItems(Vec<(&'static str, MenuItem<Wry>)>);

/// Each item's id and its words.
fn label(id: &str) -> &'static str {
    match id {
        "area" => t("Снять область", "Capture area"),
        "window" => t("Снять окно", "Capture window"),
        "screen" => t("Снять весь экран", "Capture full screen"),
        "ocr" => t("Текст с экрана", "Text from screen"),
        "folder" => t("Открыть папку снимков", "Open screenshots folder"),
        "settings" => t("Настройки", "Settings"),
        "quit" => t("Выход", "Quit"),
        _ => "",
    }
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let mut items = Vec::new();
    let mut item = |id: &'static str| -> tauri::Result<MenuItem<Wry>> {
        let it = MenuItem::with_id(app, id, label(id), true, None::<&str>)?;
        items.push((id, it.clone()));
        Ok(it)
    };
    let (area, window, screen, ocr) = (item("area")?, item("window")?, item("screen")?, item("ocr")?);
    let (folder, settings, quit) = (item("folder")?, item("settings")?, item("quit")?);
    let line1 = PredefinedMenuItem::separator(app)?;
    let line2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&area, &window, &screen, &ocr, &line1, &folder, &settings, &line2, &quit])?;
    app.manage(TrayItems(items));

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("LuxShot")
        .menu(&menu)
        // left click takes a screenshot; the menu opens on right click only
        .show_menu_on_left_click(false)
        .on_menu_event(on_menu_event)
        .on_tray_icon_event(on_tray_icon_event);
    match Image::from_bytes(TRAY_PNG) {
        Ok(icon) => builder = builder.icon(icon),
        Err(err) => {
            log::warn!("tray icon: {err}");
            if let Some(icon) = app.default_window_icon() {
                builder = builder.icon(icon.clone());
            }
        }
    }
    // the tray manager keeps the icon alive
    builder.build(app)?;
    Ok(())
}

/// The language changed: new words for every item.
pub fn relabel<R: Runtime>(app: &AppHandle<R>) {
    if let Some(items) = app.try_state::<TrayItems>() {
        for (id, item) in &items.0 {
            let _ = item.set_text(label(id));
        }
    }
}

fn on_tray_icon_event(tray: &TrayIcon, event: TrayIconEvent) {
    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
        crate::screenshot::start(tray.app_handle(), "area", false);
    }
}

fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        id @ ("area" | "window" | "screen" | "ocr") => {
            // the menu is still fading out: let it go before the screen is frozen
            let app = app.clone();
            let mode = id.to_owned();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(200));
                let handle = app.clone();
                let _ = app.run_on_main_thread(move || crate::screenshot::start(&handle, &mode, false));
            });
        }
        "folder" => {
            let dir = crate::screenshot::save_dir(&app.state::<crate::settings::Store>().get().dir);
            if let Err(err) = crate::win::open_folder(&dir) {
                log::warn!("cannot open the screenshots folder: {err}");
            }
        }
        "settings" => crate::open_settings(app),
        "quit" => {
            log::info!("quit from the tray");
            app.exit(0);
        }
        other => log::debug!("unknown tray item {other}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::i18n::{Lang, set};

    #[test]
    fn every_item_speaks_both_languages() {
        let _turn = crate::testing::serial();
        let ids = ["area", "window", "screen", "ocr", "folder", "settings", "quit"];
        set(Lang::Ru);
        let ru: Vec<&str> = ids.iter().map(|id| label(id)).collect();
        set(Lang::En);
        let en: Vec<&str> = ids.iter().map(|id| label(id)).collect();
        for (i, id) in ids.iter().enumerate() {
            assert!(!ru[i].is_empty() && !en[i].is_empty(), "{id}");
            assert_ne!(ru[i], en[i], "{id}");
        }
        assert_eq!(label("nope"), "");
        assert!(Image::from_bytes(TRAY_PNG).is_ok(), "the tray icon decodes");
    }
}
