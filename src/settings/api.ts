/**
 * The settings window's link to the shell (src-tauri/src/main.rs `settings_*`), and a stand-in for it
 * when the page runs in a plain browser (`bun run dev`), so the window can be looked at without Tauri.
 */
import { invoke, isTauri } from "@tauri-apps/api/core";

export type Role = "area" | "window" | "screen" | "ocr";

export interface Settings {
  lang: string;
  keys: Record<Role, string>;
  after: string;
  format: string;
  color: string;
  dir: string;
  autostart: boolean;
  ocr_lang: string;
  /** Where the global keys work: everywhere, everywhere except `apps`, only in `apps`. */
  apps_mode: "all" | "except" | "only";
  /** Programs by exe name, lower case. */
  apps: string[];
  /** Look for a new version on GitHub when the settings window opens. */
  update_auto: boolean;
}

export interface View {
  settings: Settings;
  lang: string;
  version: string;
  dir_label: string;
  dir_path: string;
  file_example: string;
  keys_ok: Partial<Record<Role, boolean>>;
  /** This run was started by an update. */
  just_updated: boolean;
}

/** What «Check for updates» found (update.rs). */
export interface UpdateView {
  current: string;
  latest: string;
  newer: boolean;
  notes: string;
  size: number;
}

/** Where the update stands in the window. */
export type Upd =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "latest" | "available"; info: UpdateView }
  | { state: "downloading"; info: UpdateView; pct: number }
  | { state: "restarting"; info: UpdateView }
  | { state: "error"; error: string };

/** A program with a window open now (for «Add»). */
export interface RunningApp {
  exe: string;
  title: string;
}

export interface OcrLang {
  tag: string;
  name: string;
}

export const tauri = isTauri();

export function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  return tauri ? invoke<T>(cmd, args) : demoCall<T>(cmd, args);
}

const browserLang = (): string => ((globalThis.navigator?.language ?? "en").toLowerCase().startsWith("ru") ? "ru" : "en");

let demo: View = {
  settings: { lang: "auto", keys: { area: "Ctrl+Shift+S", window: "", screen: "Ctrl+Alt+Q", ocr: "Ctrl+Alt+T" }, after: "panel", format: "png", color: "#D9C26A", dir: "", autostart: false, ocr_lang: "", apps_mode: "except", apps: ["photoshop.exe", "figma.exe"], update_auto: true },
  lang: browserLang(),
  version: "0.4.2",
  dir_label: "",
  dir_path: "C:\\Users\\you\\Pictures\\LuxShot",
  file_example: "",
  keys_ok: { area: true, screen: false, ocr: true },
  just_updated: false,
};

function demoCall<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (cmd === "settings_set") {
    const patch = (args?.patch ?? {}) as Partial<Settings> & { keys?: Partial<Settings["keys"]> };
    demo = { ...demo, settings: { ...demo.settings, ...patch, keys: { ...demo.settings.keys, ...(patch.keys ?? {}) } } };
    if (patch.lang) demo.lang = patch.lang === "auto" ? browserLang() : patch.lang;
  }
  if (cmd === "ocr_languages") return Promise.resolve([{ tag: "en-US", name: "English (United States)" }, { tag: "ru", name: "Русский" }] as T);
  if (cmd === "settings_keys_pause") return Promise.resolve(demo.keys_ok as T);
  if (cmd === "apps_running")
    return Promise.resolve([
      { exe: "figma.exe", title: "Figma" },
      { exe: "photoshop.exe", title: "Adobe Photoshop 2026" },
      { exe: "telegram.exe", title: "Telegram" },
      { exe: "winword.exe", title: "Отчёт по практике - Word" },
    ] as T);
  if (cmd === "apps_pick_exe") return Promise.resolve("obs64.exe" as T);
  if (cmd === "update_check") return Promise.resolve({ current: demo.version, latest: demo.version, newer: false, notes: "", size: 4220416 } as T);
  if (cmd === "settings_get" || cmd === "settings_set") {
    const ru = demo.lang === "ru";
    demo.dir_label = ru ? "Изображения\\LuxShot" : "Pictures\\LuxShot";
    demo.file_example = `${ru ? "Скриншот" : "Screenshot"} 2026-11-28 14.32.05.${demo.settings.format}`;
    return Promise.resolve(structuredClone(demo) as T);
  }
  console.log("demo", cmd, args);
  return Promise.resolve(null as T);
}
