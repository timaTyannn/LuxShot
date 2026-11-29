fn main() {
    // Declaring the app's own commands makes tauri-build generate `allow-<command>` permissions, so
    // each command is reachable only from the windows whose capability grants it (capabilities/*.json).
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "settings_get",
        "settings_set",
        "settings_pick_folder",
        "settings_open_folder",
        "settings_keys_pause",
        "settings_take",
        "settings_quit",
        "open_source",
        "apps_running",
        "apps_pick_exe",
        "update_check",
        "update_install",
        "update_page",
        "ocr_languages",
        "shot_state",
        "shot_show",
        "shot_cancel",
        "shot_finish",
        "shot_color",
        "clipboard_write_text",
        "pin_info",
        "pin_close",
        "pin_action",
    ])))
    .expect("failed to run tauri-build");
}
