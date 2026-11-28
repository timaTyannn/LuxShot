/**
 * The settings window (shell: src-tauri/src/main.rs, `settings_*`). Left: the four ways to take a
 * screenshot, each with its global key. Right: what happens after a capture, the file format, the
 * mark-up colour, the folder, starting with Windows, the language. The look follows Lux's hub: square
 * corners, ink and paper, key chips like keycaps.
 */
import "../common/tokens.css";
import "../common/keycap.css";
import "./settings.css";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { icon, logo } from "../common/icons.ts";
import { getLang, setLang, t, type Key } from "../common/i18n.ts";
import { chip, record } from "../common/keys.ts";
import { kc, keyButton } from "../common/keycap.ts";
import { mountGlow } from "../common/glow.ts";
import { COLORS, colorName } from "../common/palette.ts";

type Role = "area" | "window" | "screen" | "ocr";
interface Settings {
  lang: string;
  keys: Record<Role, string>;
  after: string;
  format: string;
  color: string;
  dir: string;
  autostart: boolean;
  ocr_lang: string;
}
interface View {
  settings: Settings;
  lang: string;
  version: string;
  dir_label: string;
  dir_path: string;
  file_example: string;
  keys_ok: Partial<Record<Role, boolean>>;
}
interface OcrLang {
  tag: string;
  name: string;
}

const MODES: Array<{ role: Role; icon: string; title: Key; line: Key; take: Key }> = [
  { role: "area", icon: "modeArea", title: "modeArea", line: "modeAreaLine", take: "takeArea" },
  { role: "window", icon: "modeWindow", title: "modeWindow", line: "modeWindowLine", take: "takeWindow" },
  { role: "screen", icon: "modeScreen", title: "modeScreen", line: "modeScreenLine", take: "takeScreen" },
  { role: "ocr", icon: "modeOcr", title: "modeOcr", line: "modeOcrLine", take: "takeOcr" },
];

const app = document.createElement("div");
let view: View | null = null;
let ocrLangs: OcrLang[] = [];
let selected: Role = "area";
/** The role whose key is being recorded, with what to say under it. */
let listening: { role: Role; note: string; live: string } | null = null;
let error = "";

const tauri = isTauri();

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!tauri) return demoCall<T>(cmd, args);
  return invoke<T>(cmd, args);
}

async function boot(): Promise<void> {
  document.body.className = "settings";
  app.className = "app";
  document.body.append(app);
  mountGlow(document.body);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("blur", () => listening && void stopListening());
  view = await call<View>("settings_get");
  setLang(view.lang);
  render();
  if (tauri) {
    void listen("luxshot://settings", () => void refresh());
    void getCurrentWindow().show();
    void getCurrentWindow().setFocus();
  }
  ocrLangs = await call<OcrLang[]>("ocr_languages").catch(() => []);
  render();
}

async function refresh(): Promise<void> {
  view = await call<View>("settings_get");
  setLang(view.lang);
  render();
}

async function change(patch: Record<string, unknown>): Promise<void> {
  try {
    view = await call<View>("settings_set", { patch });
    error = "";
    setLang(view.lang);
  } catch (e) {
    error = String(e instanceof Error ? e.message : e);
  }
  render();
}

// ---------------------------------------------------------------- render

const esc = (s: string): string => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

function render(): void {
  if (!view) return;
  const s = view.settings;
  const take = MODES.find((m) => m.role === selected)!;
  app.innerHTML = `
    <header class="top" data-tauri-drag-region>
      <div class="brand" data-tauri-drag-region>${logo(22)}<span data-tauri-drag-region>LUXSHOT</span></div>
      <div class="winbtns">
        <button type="button" class="winbtn" data-act="min" title="${t("minimize")}">${icon("minus")}</button>
        <button type="button" class="winbtn" data-act="hide" title="${t("hideToTray")}">${icon("close")}</button>
      </div>
    </header>
    <main class="body">
      <section class="left">
        <h1>LuxShot <span>${t("subtitle")}</span></h1>
        <p class="lead">${t("lead")}</p>
        <div class="label">${t("howTo")}</div>
        <div class="modes">${MODES.map((m, i) => modeRow(m, i)).join("")}</div>
        <div class="sys">
          <div class="label">${t("system")}</div>
          <div class="sysrow">
            <label class="check"><input type="checkbox" data-set="autostart"${s.autostart ? " checked" : ""} /><i></i>${t("autostart")}</label>
          </div>
          <div class="sysrow">
            <span class="field"><span>${t("language")}</span><span class="seg">${[
              ["auto", t("langAuto")],
              ["ru", "Русский"],
              ["en", "English"],
            ]
              .map(([v, l]) => `<button type="button" class="${s.lang === v ? "on" : ""}" data-lang="${v}">${l}</button>`)
              .join("")}</span></span>
            <span class="field"><span>${t("ocrLang")}</span><select data-set="ocr_lang">${ocrOptions(s.ocr_lang)}</select></span>
          </div>
        </div>
      </section>
      <aside class="panel">
        <div class="sec">
          <div class="label">${t("after")}</div>
          ${radio("after", "panel", t("afterPanel"), s.after)}
          ${radio("after", "copy", t("afterCopy"), s.after)}
          ${radio("after", "save", t("afterSave"), s.after)}
        </div>
        <div class="sec">
          <div class="label">${t("format")}</div>
          <div class="formats">${["png", "jpg", "webp"].map((f) => `<button type="button" class="fmt${s.format === f ? " on" : ""}" data-format="${f}">${f.toUpperCase()}</button>`).join("")}</div>
          <div class="note">${t("formatLine")}</div>
        </div>
        <div class="sec">
          <div class="label">${t("color")}</div>
          <div class="colors">${COLORS.map((c) => `<button type="button" class="sw${s.color === c ? " on" : ""}${c === "#0B0B0B" ? " ink" : ""}" data-color="${c}" style="--c:${c}" title="${colorName(c, view!.lang)}" aria-label="${colorName(c, view!.lang)}"></button>`).join("")}</div>
          <div class="note">${t("colorLine")}</div>
        </div>
        <div class="sec">
          <div class="label">${t("folder")}</div>
          <div class="row">
            <span class="path" title="${esc(view.dir_path)}">${icon("folder")}<span>${esc(view.dir_label)}</span></span>
            <span class="links">
              ${s.dir ? `<button type="button" class="link" data-act="dir-reset">${t("folderReset")}</button>` : ""}
              <button type="button" class="link" data-act="dir-open">${t("folderOpen")}</button>
              <button type="button" class="link" data-act="dir-pick">${t("folderChange")}</button>
            </span>
          </div>
          <div class="note">${t("fileName", esc(view.file_example))}</div>
        </div>
        <div class="grow"></div>
        <button type="button" class="take" data-act="take">${kc("ENTER", "ink")}<span>${t(take.take)}</span></button>
        <p class="take-line${error ? " err" : ""}">${error ? esc(error) : t("takeLine")}</p>
      </aside>
    </main>
    <footer class="foot">
      ${keyButton(["↑", "↓"], t("footSelect"))}
      ${keyButton(["ENTER"], t("footTake"))}
      ${keyButton(["ESC"], t("footHide"))}
      <span class="grow"></span>
      <span class="ver">v${esc(view.version)}</span>
      <button type="button" class="link" data-act="quit">${t("quit")}</button>
    </footer>`;
  wire();
}

function modeRow(m: (typeof MODES)[number], i: number): string {
  const s = view!.settings;
  const key = s.keys[m.role];
  const rec = listening?.role === m.role;
  const taken = key && view!.keys_ok[m.role] === false;
  let chipHtml: string;
  if (rec) chipHtml = kc(listening!.live ? chip(listening!.live) : t("keyListen").toUpperCase(), "listen");
  else if (key) chipHtml = kc(chip(key), taken ? "danger" : "");
  else chipHtml = kc(t("keyNone"), "ghost");
  let note = "";
  if (rec) note = `<em class="hintline">${esc(listening!.note || t("keyListenHint"))}</em>`;
  else if (taken) note = `<em class="warn">${t("keyTaken")}</em>`;
  return `
    <div class="mode${selected === m.role ? " on" : ""}${rec ? " rec" : ""}" data-mode="${m.role}">
      <span class="glyph">${icon(m.icon)}</span>
      <span class="txt"><b>${t(m.title)}</b><i>${t(m.line)}</i>${note}</span>
      <span class="key">
        <button type="button" class="kbtn" data-key="${m.role}">${chipHtml}</button>
        <button type="button" class="link" data-key="${m.role}">${key ? t("keyChange") : t("keySet")}</button>
      </span>
      <span class="num">${kc(String(i + 1))}</span>
    </div>`;
}

function radio(name: string, value: string, label: string, current: string): string {
  return `<label class="radio"><input type="radio" name="${name}" value="${value}"${current === value ? " checked" : ""} /><i></i>${label}</label>`;
}

function ocrOptions(current: string): string {
  const opts = [`<option value="">${t("ocrAuto")}</option>`];
  for (const l of ocrLangs) opts.push(`<option value="${esc(l.tag)}"${l.tag === current ? " selected" : ""}>${esc(l.name)}</option>`);
  if (current && !ocrLangs.some((l) => l.tag === current)) opts.push(`<option value="${esc(current)}" selected>${esc(current)}</option>`);
  if (!ocrLangs.length && tauri) opts.push(`<option value="" disabled>${t("ocrNoPacks")}</option>`);
  return opts.join("");
}

function wire(): void {
  app.querySelectorAll<HTMLElement>(".mode").forEach((row) => {
    row.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest("[data-key]")) return;
      selected = row.dataset.mode as Role;
      render();
    });
    row.addEventListener("dblclick", (e) => {
      if ((e.target as HTMLElement).closest("[data-key]")) return;
      takeNow();
    });
  });
  app.querySelectorAll<HTMLElement>("[data-key]").forEach((b) =>
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      void startListening(b.dataset.key as Role);
    }),
  );
  app.querySelectorAll<HTMLInputElement>('input[name="after"]').forEach((r) => r.addEventListener("change", () => void change({ after: r.value })));
  app.querySelectorAll<HTMLElement>("[data-format]").forEach((b) => b.addEventListener("click", () => void change({ format: b.dataset.format })));
  app.querySelectorAll<HTMLElement>("[data-color]").forEach((b) => b.addEventListener("click", () => void change({ color: b.dataset.color })));
  app.querySelectorAll<HTMLElement>("[data-lang]").forEach((b) => b.addEventListener("click", () => void change({ lang: b.dataset.lang })));
  app.querySelector<HTMLInputElement>('[data-set="autostart"]')?.addEventListener("change", (e) => void change({ autostart: (e.target as HTMLInputElement).checked }));
  app.querySelector<HTMLSelectElement>('[data-set="ocr_lang"]')?.addEventListener("change", (e) => void change({ ocr_lang: (e.target as HTMLSelectElement).value }));
  app.querySelectorAll<HTMLElement>("[data-act]").forEach((b) => b.addEventListener("click", () => void action(b.dataset.act!)));
}

async function action(act: string): Promise<void> {
  const w = tauri ? getCurrentWindow() : null;
  switch (act) {
    case "min":
      return void w?.minimize();
    case "hide":
      return void w?.close();
    case "take":
      return takeNow();
    case "quit":
      return void call("settings_quit");
    case "dir-open":
      return void call("settings_open_folder").catch((e) => ((error = String(e)), render()));
    case "dir-reset":
      return change({ dir: "" });
    case "dir-pick": {
      const v = await call<View | null>("settings_pick_folder").catch((e) => ((error = String(e)), null));
      if (v) view = v;
      return render();
    }
  }
}

function takeNow(): void {
  void call("settings_take", { mode: selected });
}

// ---------------------------------------------------------------- keys

async function startListening(role: Role): Promise<void> {
  selected = role;
  listening = { role, note: "", live: "" };
  render();
  const status = await call<View["keys_ok"]>("settings_keys_pause", { paused: true }).catch(() => null);
  if (status && view) view.keys_ok = status;
}

async function stopListening(): Promise<void> {
  listening = null;
  const status = await call<View["keys_ok"]>("settings_keys_pause", { paused: false }).catch(() => null);
  if (status && view) view.keys_ok = status;
  render();
}

async function setKey(role: Role, label: string): Promise<void> {
  await change({ keys: { [role]: label } });
  await stopListening();
}

function onKey(e: KeyboardEvent): void {
  if (listening) {
    e.preventDefault();
    e.stopPropagation();
    const role = listening.role;
    const plain = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;
    if (e.key === "Escape" && plain) return void stopListening();
    if ((e.key === "Backspace" || e.key === "Delete") && plain) return void setKey(role, "");
    const r = record(e);
    if (r.kind === "wait") {
      listening.live = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean).join("+") + "+…";
      listening.note = "";
    } else if (r.kind === "needs-modifier") {
      listening.live = "";
      listening.note = t("keyNeedsModifier");
    } else if (r.kind === "ok") {
      const other = MODES.find((m) => m.role !== role && view!.settings.keys[m.role].toLowerCase() === r.label.toLowerCase());
      if (other) {
        listening.live = "";
        listening.note = t("keyDuplicate", t(other.title));
      } else return void setKey(role, r.label);
    }
    return render();
  }
  if ((e.target as HTMLElement)?.tagName === "SELECT") return;
  const i = MODES.findIndex((m) => m.role === selected);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    selected = MODES[(i + (e.key === "ArrowDown" ? 1 : MODES.length - 1)) % MODES.length].role;
    return render();
  }
  if (/^[1-4]$/.test(e.key) && !e.ctrlKey && !e.altKey) {
    selected = MODES[Number(e.key) - 1].role;
    return render();
  }
  if (e.key === "Enter" && !(e.target as HTMLElement)?.closest("button, select, input")) {
    e.preventDefault();
    return takeNow();
  }
  if (e.key === "Escape") {
    e.preventDefault();
    if (tauri) void getCurrentWindow().close();
  }
}

/** Windows hands PrintScreen to pages only on release. */
function onKeyUp(e: KeyboardEvent): void {
  if (listening && e.code === "PrintScreen") {
    e.preventDefault();
    const r = record(e);
    if (r.kind === "ok") void setKey(listening.role, r.label);
  }
}

// ---------------------------------------------------------------- demo (npm run dev, no shell)

let demo: View = {
  settings: { lang: "auto", keys: { area: "Ctrl+Alt+S", window: "", screen: "Ctrl+Alt+Q", ocr: "Ctrl+Alt+T" }, after: "panel", format: "png", color: "#D9C26A", dir: "", autostart: false, ocr_lang: "" },
  lang: navigator.language.toLowerCase().startsWith("ru") ? "ru" : "en",
  version: "0.1.0",
  dir_label: "Pictures\\LuxShot",
  dir_path: "C:\\Users\\you\\Pictures\\LuxShot",
  file_example: "Screenshot 2026-11-28 14.32.05.png",
  keys_ok: { area: true, screen: false, ocr: true },
};

function demoCall<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (cmd === "settings_set") {
    const patch = (args?.patch ?? {}) as Partial<Settings> & { keys?: Partial<Settings["keys"]> };
    demo = { ...demo, settings: { ...demo.settings, ...patch, keys: { ...demo.settings.keys, ...(patch.keys ?? {}) } } };
    if (patch.lang) demo.lang = patch.lang === "auto" ? (navigator.language.toLowerCase().startsWith("ru") ? "ru" : "en") : patch.lang;
    demo.dir_label = demo.lang === "ru" ? "Изображения\\LuxShot" : "Pictures\\LuxShot";
    demo.file_example = `${demo.lang === "ru" ? "Скриншот" : "Screenshot"} 2026-11-28 14.32.05.${demo.settings.format}`;
  }
  if (cmd === "ocr_languages") return Promise.resolve([{ tag: "en-US", name: "English (United States)" }, { tag: "ru", name: "русский" }] as T);
  if (cmd === "settings_keys_pause") return Promise.resolve(demo.keys_ok as T);
  if (cmd === "settings_get" || cmd === "settings_set") {
    demo.dir_label = demo.lang === "ru" ? "Изображения\\LuxShot" : "Pictures\\LuxShot";
    demo.file_example = `${demo.lang === "ru" ? "Скриншот" : "Screenshot"} 2026-11-28 14.32.05.${demo.settings.format}`;
    return Promise.resolve(structuredClone(demo) as T);
  }
  console.log("demo", cmd, args, getLang());
  return Promise.resolve(null as T);
}

void boot();
