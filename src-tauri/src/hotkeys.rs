//! The global keys: one per mode (area, window, screen, text), from the settings. A key another
//! program already holds is reported to the settings window («taken by another program»).

use std::collections::BTreeMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Runtime};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::settings::Keys;

#[derive(Default)]
pub struct Hotkeys {
    registered: Mutex<Vec<Shortcut>>,
    /// role → registered (false = taken by another program); roles without a key are absent.
    status: Mutex<BTreeMap<String, bool>>,
    /// The settings window is listening for a new combination: no key may fire meanwhile.
    paused: AtomicBool,
}

impl Hotkeys {
    pub fn status(&self) -> BTreeMap<String, bool> {
        self.status.lock().map(|s| s.clone()).unwrap_or_default()
    }

    /// Registers what `keys` asks for (everything of ours is unregistered first).
    pub fn apply<R: Runtime>(&self, app: &AppHandle<R>, keys: &Keys) {
        let Ok(mut registered) = self.registered.lock() else { return };
        for shortcut in registered.drain(..) {
            if let Err(err) = app.global_shortcut().unregister(shortcut) {
                log::debug!("cannot unregister a key: {err}");
            }
        }
        if self.paused.load(Ordering::SeqCst) {
            // the status stays as the window showed it: it is only listening
            return;
        }
        let mut status = BTreeMap::new();
        for (role, key) in keys.roles() {
            if key.is_empty() {
                continue;
            }
            let Ok(shortcut) = key.parse::<Shortcut>() else {
                status.insert(role.to_owned(), false);
                continue;
            };
            // the overlay's own «Save as» (Ctrl+Shift+S) must still work while it is open, even when the
            // same combination is a global key: then the press goes to the overlay
            let save_as = crate::settings::same_key(key, crate::settings::OVERLAY_SAVE_AS);
            let result = app.global_shortcut().on_shortcut(shortcut, move |app, _shortcut, event| {
                if event.state != ShortcutState::Pressed {
                    return;
                }
                if save_as && crate::screenshot::overlay_open(app) {
                    crate::screenshot::forward_save_as(app);
                } else {
                    crate::screenshot::start(app, role, false);
                }
            });
            match result {
                Ok(()) => {
                    log::info!("key {key} registered for {role}");
                    registered.push(shortcut);
                    status.insert(role.to_owned(), true);
                }
                Err(err) => {
                    log::warn!("cannot register {key} for {role}: {err} (taken by another program?)");
                    status.insert(role.to_owned(), false);
                }
            }
        }
        if let Ok(mut s) = self.status.lock() {
            *s = status;
        }
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(Ordering::SeqCst)
    }

    /// While the settings window records a combination, our keys are off (else pressing the current
    /// key would take a screenshot instead of being recorded).
    pub fn pause<R: Runtime>(&self, app: &AppHandle<R>, paused: bool, keys: &Keys) {
        self.paused.store(paused, Ordering::SeqCst);
        self.apply(app, keys);
    }
}
