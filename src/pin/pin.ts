/**
 * A pinned screenshot («Pin over windows»; shell: src-tauri/src/screenshot.rs). The window is
 * transparent with 16 px of room for the shadow; the picture sits in an r10 box. Drag to move, wheel to
 * size (25…400 %), double-click for 100 %, Esc or × to close; right click: «Copy», «Save», «100 %»,
 * «Close».
 */
import "../common/tokens.css";
import "./pin.css";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow, PhysicalSize } from "@tauri-apps/api/window";
import { icon } from "../common/icons.ts";
import { setLang, t } from "../common/i18n.ts";

const PAD = 16;
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
const win = getCurrentWindow();
const id = win.label.replace(/^pin-/, "");
let format = "png";

document.body.className = "pin";
const box = document.createElement("div");
box.className = "pin-box";
const img = document.createElement("img");
img.className = "pin-img";
img.alt = "";
img.draggable = false;
img.crossOrigin = "anonymous";
const x = document.createElement("button");
x.type = "button";
x.className = "pin-x";
x.innerHTML = icon("x");
box.append(img, x);
const menu = document.createElement("div");
menu.className = "pin-menu";
const note = document.createElement("div");
note.className = "pin-note";
document.body.append(box, menu, note);

let natural = { w: 0, h: 0 };
let zoom = 1;
/** The window while the menu is open is grown to hold it; the picture keeps its size. */
let grown: { w: number; h: number } | null = null;

invoke<{ format: string; lang: string }>("pin_info")
  .then((i) => {
    format = i.format;
    setLang(i.lang);
  })
  .catch(() => undefined)
  .finally(() => {
    x.title = `${t("close")} (Esc)`;
    img.src = `http://luxshot.localhost/pin/${id}`;
  });

img.onload = () => {
  natural = { w: img.naturalWidth, h: img.naturalHeight };
  const dpr = devicePixelRatio || 1;
  box.style.width = `${natural.w / dpr}px`;
  box.style.height = `${natural.h / dpr}px`;
  void win.show();
};

/** The window for the picture at `z`, plus the shadow's room (physical px; the picture is in physical px). */
function size(z: number): void {
  zoom = Math.min(4, Math.max(0.25, z));
  const dpr = devicePixelRatio || 1;
  const pad = Math.round(PAD * 2 * dpr);
  const pw = Math.max(40, Math.round(natural.w * zoom));
  const ph = Math.max(40, Math.round(natural.h * zoom));
  box.style.width = `${pw / dpr}px`;
  box.style.height = `${ph / dpr}px`;
  void win.setSize(new PhysicalSize(pw + pad, ph + pad));
}

let noteTimer = 0;
function flash(text: string): void {
  note.textContent = text;
  note.classList.add("on");
  window.clearTimeout(noteTimer);
  noteTimer = window.setTimeout(() => note.classList.remove("on"), 1400);
}

async function copy(): Promise<void> {
  try {
    await invoke("pin_action", { action: "copy", data: null });
    flash(t("pinCopied"));
  } catch (e) {
    flash(String(e));
  }
}

/** «Save» in the format the settings chose: the picture is drawn again here for JPEG and WebP. */
async function save(): Promise<void> {
  let data: string | null = null;
  if (format !== "png" && natural.w) {
    const c = document.createElement("canvas");
    c.width = natural.w;
    c.height = natural.h;
    c.getContext("2d")!.drawImage(img, 0, 0);
    data = c.toDataURL(MIME[format] ?? "image/png", 0.92);
  }
  try {
    await invoke("pin_action", { action: "save", data });
    flash(t("pinSaved"));
  } catch (e) {
    flash(String(e));
  }
}

img.addEventListener("mousedown", (e) => {
  if (e.button === 0 && e.detail === 1) void win.startDragging();
});
img.addEventListener("dblclick", () => size(1));
x.addEventListener("click", close);
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") return menu.classList.contains("on") ? closeMenu() : close();
  if ((e.ctrlKey || e.metaKey) && e.code === "KeyC") void copy();
  if ((e.ctrlKey || e.metaKey) && e.code === "KeyS") {
    e.preventDefault();
    void save();
  }
});
window.addEventListener(
  "wheel",
  (e) => {
    if (natural.w) size(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  },
  { passive: true },
);

window.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  menu.innerHTML = "";
  const item = (text: string, keyLabel: string, run: () => void): void => {
    const b = document.createElement("button");
    b.type = "button";
    b.innerHTML = `<span>${text}</span>${keyLabel ? `<kbd>${keyLabel}</kbd>` : ""}`;
    b.addEventListener("click", () => {
      closeMenu();
      run();
    });
    menu.append(b);
  };
  item(t("actCopy"), "CTRL+C", () => void copy());
  item(t("actSave"), "CTRL+S", () => void save());
  item(t("pinFull"), "", () => size(1));
  menu.append(document.createElement("hr"));
  item(t("close"), "ESC", close);
  // a small picture: the window grows to hold the 260 menu (the picture stays as it is)
  const needW = e.clientX + 264;
  const needH = e.clientY + 170;
  if (needW > innerWidth || needH > innerHeight) {
    const dpr = devicePixelRatio || 1;
    grown = { w: innerWidth, h: innerHeight };
    void win.setSize(new PhysicalSize(Math.round(Math.max(innerWidth, needW) * dpr), Math.round(Math.max(innerHeight, needH) * dpr)));
  }
  menu.style.left = `${e.clientX}px`;
  menu.style.top = `${e.clientY}px`;
  menu.classList.add("on");
});

function closeMenu(): void {
  menu.classList.remove("on");
  if (grown) {
    const dpr = devicePixelRatio || 1;
    void win.setSize(new PhysicalSize(Math.round(grown.w * dpr), Math.round(grown.h * dpr)));
    grown = null;
  }
}

window.addEventListener("click", (e) => {
  if (!menu.contains(e.target as Node)) closeMenu();
});
window.addEventListener("blur", closeMenu);

function close(): void {
  void invoke("pin_close");
}
