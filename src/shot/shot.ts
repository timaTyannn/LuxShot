/**
 * The screenshot overlay (shell: src-tauri/src/screenshot.rs). The monitor is frozen by the shell;
 * here one picks an area (drag) or a window (click on its highlight), with a magnifier showing the
 * pixel's position and colour, then marks it up (arrow, frame, marker, text, mosaic, numbered steps)
 * and chooses what happens: copy, save, pin over the windows, or copy its text (Windows OCR).
 * The behaviour follows Snow Shot (GPL-3); none of its code or look.
 *
 * Coordinates: the canvas works in CSS px; the frame is in physical px (× `scale`).
 */
import "../common/tokens.css";
import "../common/keycap.css";
import "./shot.css";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { icon } from "../common/icons.ts";
import { getLang, lines, setLang, t, type Key } from "../common/i18n.ts";
import { COLORS, colorName, inkOn } from "../common/palette.ts";
import { kc } from "../common/keycap.ts";

interface WinRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface ShotInfo {
  n: number;
  mode: "area" | "window" | "screen" | "ocr";
  w: number;
  h: number;
  scale: number;
  windows: WinRect[];
  /** `panel` | `copy` | `save` */
  after: string;
  /** the mark-up colour (HEX) */
  color: string;
  /** `png` | `jpg` | `webp`: what «Save» writes */
  format: string;
  lang: string;
}
type Tool = "arrow" | "rect" | "marker" | "text" | "blur" | "step";
interface Mark {
  kind: Tool;
  color: string;
  /** In the selection's CSS px. */
  pts: Array<[number, number]>;
  text?: string;
  n?: number;
}
interface Sel {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Keys 1–6; T, P are actions. */
const TOOLS: Array<{ id: Tool; icon: string; title: Key; key: string }> = [
  { id: "arrow", icon: "arrow", title: "toolArrow", key: "1" },
  { id: "rect", icon: "rect", title: "toolRect", key: "2" },
  { id: "marker", icon: "marker", title: "toolMarker", key: "3" },
  { id: "text", icon: "text", title: "toolText", key: "4" },
  { id: "blur", icon: "blur", title: "toolBlur", key: "5" },
  { id: "step", icon: "step", title: "toolStep", key: "6" },
];
/** The mosaic's block, CSS px (blocks of 12 hide text better than a blur). */
const BLOCK = 12;
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
const FONT_TEXT = `"Geologica", sans-serif`;
const FONT_MONO = `"Plex Mono", monospace`;

const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d")!;
/** Lightshot's layout: the drawing tools stand in a column right of the area, the actions in a row under it. */
const tools = document.createElement("div");
const bar = document.createElement("div");
const chip = document.createElement("div");
const loupe = document.createElement("div");
const loupeCanvas = document.createElement("canvas");
const loupeCtx = loupeCanvas.getContext("2d")!;
const hints = document.createElement("div");
const tip = document.createElement("div");
const toast = document.createElement("div");
const textPop = document.createElement("div");

let shot: ShotInfo | null = null;
let img: HTMLImageElement | null = null;
let phase: "pick" | "edit" = "pick";
let sel: Sel | null = null;
let hoverWin: Sel | null = null;
let drag: { kind: "new" | "move" | "resize" | "mark" | "shift"; x0: number; y0: number; start: Sel | null; edge?: string; pts?: Array<[number, number]> } | null = null;
let mouse = { x: -1, y: -1 };
let tool: Tool | null = null;
let color = COLORS[0];
let marks: Mark[] = [];
let redo: Mark[] = [];
/** The mark picked to move or delete (Del). */
let picked: Mark | null = null;
let busy = false;
let ocrText = "";

function boot(): void {
  document.body.className = "shot";
  canvas.className = "shot-canvas";
  tools.className = "shot-bar vert";
  bar.className = "shot-bar";
  chip.className = "shot-chip";
  loupe.className = "shot-loupe";
  loupeCanvas.width = loupeCanvas.height = 120;
  loupe.append(loupeCanvas, document.createElement("div"));
  hints.className = "shot-hints";
  tip.className = "shot-tip";
  toast.className = "shot-toast";
  textPop.className = "shot-textpop";
  document.body.append(canvas, chip, loupe, hints, tools, bar, tip, toast, textPop);
  window.addEventListener("resize", () => {
    fit();
    draw();
  });
  canvas.addEventListener("pointerdown", down);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  canvas.addEventListener("dblclick", () => phase === "edit" && !tool && void act("copy"));
  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    // right click: drop the selection, or leave
    if (phase === "edit") reset();
    else void cancel();
  });
  window.addEventListener("keydown", key);
  if (!isTauri()) return demo();
  void listen<ShotInfo>("luxshot://shot", (e) => load(e.payload));
  invoke<ShotInfo | null>("shot_state").then((s) => s && load(s), () => undefined);
}

function fillHints(): void {
  hints.innerHTML = [
    [t("hintDragKey"), t("hintDrag")],
    [t("hintClickKey"), t("hintClick")],
    ["F", t("hintScreen")],
    ["C", t("hintColor")],
    ["ESC", t("hintCancel")],
  ]
    .map(([k, w]) => `<span>${kc(k)}${w}</span>`)
    .join("");
}

/** `npm run dev` → /shot.html: a drawn «desktop» with two windows, no shell. */
function demo(): void {
  const w = innerWidth;
  const h = innerHeight;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#2f3a52");
  grad.addColorStop(1, "#6b5240");
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  const wins: WinRect[] = [
    { x: Math.round(w * 0.12), y: Math.round(h * 0.14), w: Math.round(w * 0.42), h: Math.round(h * 0.5) },
    { x: Math.round(w * 0.5), y: Math.round(h * 0.3), w: Math.round(w * 0.36), h: Math.round(h * 0.45) },
  ];
  for (const r of [...wins].reverse()) {
    g.fillStyle = "#f4f1ec";
    g.fillRect(r.x, r.y, r.w, r.h);
    g.fillStyle = "#d9d4cc";
    g.fillRect(r.x, r.y, r.w, 32);
    g.fillStyle = "#1a1a1a";
    g.font = "600 22px sans-serif";
    g.fillText("Weekly sync, Friday 15:30", r.x + 24, r.y + 80);
    g.font = "400 16px sans-serif";
    for (let i = 0; i < 6; i++) g.fillText("Bring the references and the draft.", r.x + 24, r.y + 120 + i * 28);
    g.fillStyle = "#2c6e9e";
    g.fillRect(r.x + 24, r.y + 300, 130, 36);
  }
  shot = { n: 0, mode: "area", w, h, scale: 1, windows: wins, after: "panel", color: COLORS[0], format: "png", lang: navigator.language.startsWith("ru") ? "ru" : "en" };
  setLang(shot.lang);
  fillHints();
  const im = new Image();
  im.onload = () => {
    img = im;
    fit();
    draw();
  };
  im.src = c.toDataURL();
  (window as unknown as { __shot?: unknown }).__shot = { act, pickTool, ocrDone, noText, failed, enterEdit, setSel: (s: Sel) => (sel = s) };
}

function load(s: ShotInfo): void {
  shot = s;
  setLang(s.lang);
  fillHints();
  const c = (s.color ?? "").toUpperCase();
  if (COLORS.includes(c)) color = c;
  reset();
  const im = new Image();
  im.crossOrigin = "anonymous";
  im.onload = () => {
    img = im;
    fit();
    if (s.mode === "screen") {
      sel = { x: 0, y: 0, w: innerWidth, h: innerHeight };
      enterEdit();
    }
    draw();
    // shown only now: no flash of an empty window
    void invoke("shot_show");
  };
  im.onerror = () => void cancel();
  im.src = `http://luxshot.localhost/frame/${s.n}`;
}

function reset(): void {
  phase = "pick";
  sel = null;
  marks = [];
  redo = [];
  picked = null;
  tool = null;
  drag = null;
  tools.classList.remove("on");
  bar.classList.remove("on");
  toast.classList.remove("on");
  textPop.classList.remove("on");
  hideTip();
  closeText();
  draw();
}

/** Leave the overlay; `done` = something came of it (the pixel's colour), so the settings stay hidden. */
async function cancel(done = false): Promise<void> {
  reset();
  img = null;
  if (isTauri()) await invoke("shot_cancel", { done }).catch(() => undefined);
}

function fit(): void {
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  canvas.style.width = `${innerWidth}px`;
  canvas.style.height = `${innerHeight}px`;
}

// ---------------------------------------------------------------- drawing

/** CSS px per frame px. */
const k = (): number => (shot ? innerWidth / shot.w : 1);

function draw(): void {
  const dpr = devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  if (!img) return;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, 0, 0, innerWidth, innerHeight);
  // the veil: black 55 %, clear inside the selection
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.beginPath();
  ctx.rect(0, 0, innerWidth, innerHeight);
  if (sel) ctx.rect(sel.x + sel.w, sel.y, -sel.w, sel.h);
  ctx.fill("evenodd");
  if (sel) {
    ctx.save();
    ctx.translate(sel.x, sel.y);
    ctx.beginPath();
    ctx.rect(0, 0, sel.w, sel.h);
    ctx.clip();
    drawMarks(ctx, marks, 1, (sx, sy, sw, sh, dx, dy, dw, dh) => mosaic(ctx, sel!.x + sx, sel!.y + sy, sw, sh, dx, dy, dw, dh));
    if (picked) {
      const b = bounds(picked);
      ctx.strokeStyle = "rgba(237, 232, 225, 0.8)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(b.x - 4.5, b.y - 4.5, b.w + 9, b.h + 9);
      ctx.setLineDash([]);
    }
    ctx.restore();
    // the frame: 1.5 px paper, 8 handles 8 × 8
    ctx.strokeStyle = "#ede8e1";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(sel.x + 0.75, sel.y + 0.75, sel.w - 1.5, sel.h - 1.5);
    ctx.fillStyle = "#ede8e1";
    for (const [hx, hy] of corners(sel)) ctx.fillRect(Math.round(hx) - 4, Math.round(hy) - 4, 8, 8);
  } else if (hoverWin && phase === "pick" && !drag) {
    // the window under the cursor: a 2 px paper frame
    ctx.strokeStyle = "#ede8e1";
    ctx.lineWidth = 2;
    ctx.strokeRect(hoverWin.x + 1, hoverWin.y + 1, hoverWin.w - 2, hoverWin.h - 2);
  }
  paintChip();
  paintLoupe();
  paintHints();
}

/** «640 × 380» over the top-left corner, y − 34; inside the area when there is no room. */
function paintChip(): void {
  const box = sel ?? (phase === "pick" && !drag ? hoverWin : null);
  if (!box || !shot) {
    chip.classList.remove("on");
    return;
  }
  chip.innerHTML = `<b>${Math.round(box.w / k())}</b><i>×</i><b>${Math.round(box.h / k())}</b>`;
  chip.style.left = `${Math.max(0, box.x)}px`;
  chip.style.top = `${box.y >= 34 ? box.y - 34 : box.y + 8}px`;
  chip.classList.add("on");
}

function corners(s: Sel): Array<[number, number, string]> {
  const { x, y, w, h } = s;
  return [
    [x, y, "nw"],
    [x + w / 2, y, "n"],
    [x + w, y, "ne"],
    [x + w, y + h / 2, "e"],
    [x + w, y + h, "se"],
    [x + w / 2, y + h, "s"],
    [x, y + h, "sw"],
    [x, y + h / 2, "w"],
  ];
}

type Pix = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => void;

/** Marks in the selection's CSS px, drawn × `z` (1 on screen, the frame's scale when saving). */
function drawMarks(c: CanvasRenderingContext2D, list: Mark[], z: number, pix: Pix): void {
  for (const m of list) {
    const p = m.pts.map(([x, y]) => [x * z, y * z] as [number, number]);
    c.strokeStyle = m.color;
    c.fillStyle = m.color;
    c.lineCap = "round";
    c.lineJoin = "round";
    if (m.kind === "rect" && p.length > 1) {
      // 3 px, r4
      c.lineWidth = 3 * z;
      const [[x0, y0], [x1, y1]] = [p[0], p[p.length - 1]];
      c.beginPath();
      const w = Math.abs(x1 - x0);
      const h = Math.abs(y1 - y0);
      c.roundRect(Math.min(x0, x1), Math.min(y0, y1), w, h, Math.min(4 * z, w / 2, h / 2));
      c.stroke();
    } else if (m.kind === "arrow" && p.length > 1) {
      // a 4 px line, the head 20 × 22
      const [x0, y0] = p[0];
      const [x1, y1] = p[p.length - 1];
      const a = Math.atan2(y1 - y0, x1 - x0);
      const len = 22 * z;
      const half = 10 * z;
      const bx = x1 - Math.cos(a) * len;
      const by = y1 - Math.sin(a) * len;
      c.lineWidth = 4 * z;
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x1 - Math.cos(a) * len * 0.7, y1 - Math.sin(a) * len * 0.7);
      c.stroke();
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(bx + Math.sin(a) * half, by - Math.cos(a) * half);
      c.lineTo(bx - Math.sin(a) * half, by + Math.cos(a) * half);
      c.closePath();
      c.fill();
    } else if (m.kind === "marker" && p.length > 1) {
      // a 16 px band at 35 %
      c.save();
      c.globalAlpha = 0.35;
      c.lineWidth = 16 * z;
      c.lineCap = "butt";
      c.beginPath();
      p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.stroke();
      c.restore();
    } else if (m.kind === "blur" && p.length > 1) {
      const b = bounds(m);
      if (b.w > 2 && b.h > 2) pix(b.x, b.y, b.w, b.h, b.x * z, b.y * z, b.w * z, b.h * z);
    } else if (m.kind === "text" && m.text) {
      // SemiBold 20 in the colour, a soft dark halo
      c.font = `600 ${20 * z}px ${FONT_TEXT}`;
      c.textBaseline = "top";
      c.save();
      c.shadowColor = "rgba(11, 11, 11, 0.8)";
      c.shadowBlur = 3 * z;
      m.text.split("\n").forEach((line, i) => c.fillText(line, p[0][0], p[0][1] + i * 24 * z));
      c.restore();
    } else if (m.kind === "step") {
      // a 26 circle, mono SemiBold 13: ink on light colours, paper on dark ones
      c.beginPath();
      c.arc(p[0][0], p[0][1], 13 * z, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = inkOn(m.color) ? "#0b0b0b" : "#ede8e1";
      c.font = `600 ${13 * z}px ${FONT_MONO}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(String(m.n ?? 1), p[0][0], p[0][1] + z);
      c.textAlign = "start";
    }
  }
}

/** A mark's box in the selection's CSS px (picking, moving, the mosaic). */
function bounds(m: Mark): Sel {
  if (m.kind === "step") return { x: m.pts[0][0] - 13, y: m.pts[0][1] - 13, w: 26, h: 26 };
  if (m.kind === "text") {
    ctx.font = `600 20px ${FONT_TEXT}`;
    const ls = (m.text ?? "").split("\n");
    const w = Math.max(...ls.map((l) => ctx.measureText(l).width));
    return { x: m.pts[0][0], y: m.pts[0][1], w, h: ls.length * 24 };
  }
  const xs = m.pts.map((p) => p[0]);
  const ys = m.pts.map((p) => p[1]);
  const pad = m.kind === "marker" ? 8 : 0;
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}

/** The topmost mark under a point (selection CSS px), within a few px of its line. */
function markAt(x: number, y: number): Mark | null {
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i];
    const b = bounds(m);
    const slack = 6;
    if (x < b.x - slack || x > b.x + b.w + slack || y < b.y - slack || y > b.y + b.h + slack) continue;
    if (m.kind === "arrow") {
      const [[x0, y0], [x1, y1]] = [m.pts[0], m.pts[m.pts.length - 1]];
      const l2 = (x1 - x0) ** 2 + (y1 - y0) ** 2 || 1;
      const tt = Math.max(0, Math.min(1, ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / l2));
      if (Math.hypot(x - (x0 + tt * (x1 - x0)), y - (y0 + tt * (y1 - y0))) > 8) continue;
    } else if (m.kind === "rect") {
      const near = Math.min(Math.abs(x - b.x), Math.abs(x - b.x - b.w), Math.abs(y - b.y), Math.abs(y - b.y - b.h));
      if (near > 7) continue;
    }
    return m;
  }
  return null;
}

/** The mosaic: the frame's area squeezed to blocks of 12 CSS px, stretched without smoothing. */
function mosaic(c: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void {
  if (!img || !shot) return;
  const f = 1 / k();
  const tmp = document.createElement("canvas");
  tmp.width = Math.max(1, Math.round(sw / BLOCK));
  tmp.height = Math.max(1, Math.round(sh / BLOCK));
  const tc = tmp.getContext("2d")!;
  tc.drawImage(img, sx * f, sy * f, sw * f, sh * f, 0, 0, tmp.width, tmp.height);
  c.save();
  c.imageSmoothingEnabled = false;
  c.drawImage(tmp, 0, 0, tmp.width, tmp.height, dx, dy, dw, dh);
  c.restore();
}

/** 132 × 168: 15 × 15 pixels × 8 with a grid, the colour and HEX, the position. */
function paintLoupe(): void {
  const show = phase === "pick" && img !== null && mouse.x >= 0 && (!drag || drag.kind === "new");
  loupe.classList.toggle("on", show);
  if (!show || !img || !shot) return;
  const f = 1 / k();
  const px = Math.min(shot.w - 1, Math.floor(mouse.x * f));
  const py = Math.min(shot.h - 1, Math.floor(mouse.y * f));
  const g = loupeCtx;
  g.imageSmoothingEnabled = false;
  g.fillStyle = "#0b0b0b";
  g.fillRect(0, 0, 120, 120);
  g.drawImage(img, px - 7, py - 7, 15, 15, 0, 0, 120, 120);
  const d = g.getImageData(60, 60, 1, 1).data;
  g.strokeStyle = "rgba(11, 11, 11, 0.2)";
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 1; i < 15; i++) {
    g.moveTo(i * 8 + 0.5, 0);
    g.lineTo(i * 8 + 0.5, 120);
    g.moveTo(0, i * 8 + 0.5);
    g.lineTo(120, i * 8 + 0.5);
  }
  g.stroke();
  g.strokeStyle = "#ede8e1";
  g.strokeRect(56.5, 56.5, 8, 8);
  const hex = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
  loupe.dataset.hex = hex;
  loupe.lastElementChild!.innerHTML = `<span><i style="background:${hex}"></i><b>${hex}</b></span><span class="xy">${px}&nbsp;&nbsp;${py}</span>`;
  // right-bottom of the cursor by 22; over the edge it moves to the other side
  const lx = mouse.x + 22 + 132 > innerWidth ? mouse.x - 22 - 132 : mouse.x + 22;
  const ly = mouse.y + 22 + 168 > innerHeight ? mouse.y - 22 - 168 : mouse.y + 22;
  loupe.style.transform = `translate(${lx}px, ${ly}px)`;
}

/** The hints at the bottom while choosing; they step aside when the cursor (with its magnifier) comes near. */
function paintHints(): void {
  const on = phase === "pick" && img !== null && !drag;
  const r = hints.getBoundingClientRect();
  const near = mouse.y > r.top - 200 && mouse.x > r.left - 160 && mouse.x < r.right + 160;
  hints.classList.toggle("on", on && !near);
}

// ---------------------------------------------------------------- the mouse

function down(e: PointerEvent): void {
  if (e.button !== 0 || busy) return;
  closeText();
  textPop.classList.remove("on");
  const x = e.clientX;
  const y = e.clientY;
  if (phase === "edit" && sel) {
    const inSel = x >= sel.x && x <= sel.x + sel.w && y >= sel.y && y <= sel.y + sel.h;
    if (inSel) {
      // a mark under the cursor: pick it to move (Del removes it)
      const hit = markAt(x - sel.x, y - sel.y);
      if (hit) {
        picked = hit;
        drag = { kind: "shift", x0: x, y0: y, start: null, pts: hit.pts.map((p) => [...p] as [number, number]) };
        return draw();
      }
      picked = null;
      if (tool) {
        const pt: [number, number] = [x - sel.x, y - sel.y];
        if (tool === "text") return openText(pt);
        if (tool === "step") {
          push({ kind: "step", color, pts: [pt], n: marks.filter((m) => m.kind === "step").length + 1 });
          return draw();
        }
        push({ kind: tool, color, pts: [pt, pt] });
        drag = { kind: "mark", x0: x, y0: y, start: null };
        return;
      }
    }
    if (!tool) {
      const edge = corners(sel).find(([hx, hy]) => Math.abs(hx - x) < 8 && Math.abs(hy - y) < 8)?.[2];
      if (edge) {
        drag = { kind: "resize", x0: x, y0: y, start: { ...sel }, edge };
        return;
      }
      if (inSel) {
        drag = { kind: "move", x0: x, y0: y, start: { ...sel } };
        return;
      }
    }
    if (marks.length || inSel) return draw();
    // outside, nothing drawn: a new area
    reset();
  }
  drag = { kind: "new", x0: x, y0: y, start: null };
}

function move(e: PointerEvent): void {
  mouse = { x: e.clientX, y: e.clientY };
  if (!shot) return;
  if (!drag) {
    if (phase === "pick") hoverWin = windowAt(mouse.x, mouse.y);
    canvas.style.cursor = cursorAt(mouse.x, mouse.y);
    return draw();
  }
  const dx = e.clientX - drag.x0;
  const dy = e.clientY - drag.y0;
  if (drag.kind === "new") {
    if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return draw();
    sel = norm(drag.x0, drag.y0, e.clientX, e.clientY);
  } else if (drag.kind === "move" && drag.start) {
    const s = drag.start;
    sel = { ...s, x: clamp(s.x + dx, 0, innerWidth - s.w), y: clamp(s.y + dy, 0, innerHeight - s.h) };
    placeBar();
  } else if (drag.kind === "resize" && drag.start) {
    const s = drag.start;
    let [x0, y0, x1, y1] = [s.x, s.y, s.x + s.w, s.y + s.h];
    if (drag.edge!.includes("w")) x0 += dx;
    if (drag.edge!.includes("e")) x1 += dx;
    if (drag.edge!.includes("n")) y0 += dy;
    if (drag.edge!.includes("s")) y1 += dy;
    sel = norm(x0, y0, x1, y1);
    placeBar();
  } else if (drag.kind === "shift" && picked && drag.pts) {
    picked.pts = drag.pts.map(([px, py]) => [px + dx, py + dy]);
  } else if (drag.kind === "mark" && sel) {
    const m = marks[marks.length - 1];
    const pt: [number, number] = [clamp(e.clientX, sel.x, sel.x + sel.w) - sel.x, clamp(e.clientY, sel.y, sel.y + sel.h) - sel.y];
    if (m.kind === "marker") m.pts.push(pt);
    else m.pts[1] = pt;
  }
  draw();
}

function up(e: PointerEvent): void {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.kind === "new") {
    if (!sel) {
      // a click: the window under it, else the whole monitor
      sel = windowAt(e.clientX, e.clientY) ?? { x: 0, y: 0, w: innerWidth, h: innerHeight };
    }
    if (sel.w < 4 || sel.h < 4) return reset();
    chosen();
  } else if (d.kind === "mark") {
    const m = marks[marks.length - 1];
    const [[x0, y0], [x1, y1]] = [m.pts[0], m.pts[m.pts.length - 1]];
    if (m.kind !== "marker" && Math.hypot(x1 - x0, y1 - y0) < 4) marks.pop();
  }
  draw();
}

/** An area is chosen: read its text, copy or save at once, or open the panel (the settings say). */
function chosen(): void {
  if (shot?.mode === "ocr") return void ocrAndLeave();
  if (shot?.after === "copy") return void act("copy");
  if (shot?.after === "save") return void act("save");
  enterEdit();
}

function enterEdit(): void {
  phase = "edit";
  buildBar();
  draw();
}

function windowAt(x: number, y: number): Sel | null {
  if (!shot || shot.mode === "screen") return null;
  const z = k();
  const w = shot.windows.find((r) => x >= r.x * z && x <= (r.x + r.w) * z && y >= r.y * z && y <= (r.y + r.h) * z);
  return w ? { x: w.x * z, y: w.y * z, w: w.w * z, h: w.h * z } : null;
}

function cursorAt(x: number, y: number): string {
  if (phase !== "edit" || !sel) return "crosshair";
  const inSel = x >= sel.x && x <= sel.x + sel.w && y >= sel.y && y <= sel.y + sel.h;
  if (inSel && markAt(x - sel.x, y - sel.y)) return "move";
  if (tool) return inSel ? (tool === "text" ? "text" : "crosshair") : "default";
  const edge = corners(sel).find(([hx, hy]) => Math.abs(hx - x) < 8 && Math.abs(hy - y) < 8)?.[2];
  if (edge) return `${edge}-resize`;
  return inSel ? "move" : "default";
}

const clamp = (v: number, a: number, b: number): number => Math.min(Math.max(v, a), b);
function norm(x0: number, y0: number, x1: number, y1: number): Sel {
  const l = clamp(Math.min(x0, x1), 0, innerWidth);
  const tp = clamp(Math.min(y0, y1), 0, innerHeight);
  const r = clamp(Math.max(x0, x1), 0, innerWidth);
  const b = clamp(Math.max(y0, y1), 0, innerHeight);
  return { x: l, y: tp, w: r - l, h: b - tp };
}

function push(m: Mark): void {
  marks.push(m);
  redo = [];
}

// ---------------------------------------------------------------- text

let textEl: HTMLTextAreaElement | null = null;
function openText(pt: [number, number]): void {
  if (!sel) return;
  const ta = document.createElement("textarea");
  ta.className = "shot-text";
  ta.style.left = `${sel.x + pt[0]}px`;
  ta.style.top = `${sel.y + pt[1]}px`;
  ta.style.color = color;
  ta.rows = 1;
  ta.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      closeText();
    } else if (e.key === "Escape") {
      ta.value = "";
      closeText();
    }
  });
  ta.dataset.x = String(pt[0]);
  ta.dataset.y = String(pt[1]);
  document.body.append(ta);
  textEl = ta;
  window.setTimeout(() => ta.focus(), 0);
}

function closeText(): void {
  const ta = textEl;
  if (!ta) return;
  textEl = null;
  if (ta.value.trim()) push({ kind: "text", color, pts: [[Number(ta.dataset.x), Number(ta.dataset.y)]], text: ta.value.replace(/\s+$/, "") });
  ta.remove();
  draw();
}

// ---------------------------------------------------------------- the panel

function buildBar(): void {
  tools.innerHTML = "";
  bar.innerHTML = "";
  const btn = (into: HTMLElement, ic: string, title: string, keyLabel: string, run: () => void, cls = "shot-btn"): HTMLButtonElement => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.innerHTML = icon(ic);
    b.dataset.tip = title;
    b.dataset.key = keyLabel;
    b.setAttribute("aria-label", title);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      hideTip();
      run();
    });
    b.addEventListener("mouseenter", () => showTip(b));
    b.addEventListener("mouseleave", hideTip);
    into.append(b);
    return b;
  };
  const line = (into: HTMLElement): void => void into.append(Object.assign(document.createElement("i"), { className: "shot-line" }));
  // the column: the tools, «Undo», the colours
  for (const tl of TOOLS) {
    const b = btn(tools, tl.icon, t(tl.title), tl.key, () => pickTool(tool === tl.id ? null : tl.id));
    b.dataset.tool = tl.id;
    b.classList.toggle("on", tool === tl.id);
  }
  btn(tools, "undo", t("undo"), "CTRL+Z", undo);
  line(tools);
  const colors = document.createElement("div");
  colors.className = "shot-colors";
  for (const c of COLORS) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `shot-color${c === color ? " on" : ""}${c === "#0B0B0B" ? " ink" : ""}`;
    b.style.setProperty("--c", c);
    b.setAttribute("aria-label", colorName(c, getLang()));
    b.dataset.tip = colorName(c, getLang());
    b.addEventListener("mouseenter", () => showTip(b));
    b.addEventListener("mouseleave", hideTip);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      color = c;
      if (isTauri()) void invoke("shot_color", { color: c }).catch(() => undefined);
      if (picked) {
        picked.color = c;
        draw();
      }
      for (const x of colors.children) x.classList.toggle("on", x === b);
    });
    colors.append(b);
  }
  tools.append(colors);
  // the row: what happens to the picture
  btn(bar, "ocr", t("actOcr"), "T", () => void act("ocr"));
  btn(bar, "pin", t("actPin"), "P", () => void act("pin"));
  btn(bar, "save", t("actSave"), t("actSaveKeys"), () => void act("save"));
  line(bar);
  const copy = btn(bar, "copy", t("actCopy"), "ENTER", () => void act("copy"), "shot-wide copy");
  copy.insertAdjacentHTML("beforeend", `<span>${t("actCopy")}</span>`);
  btn(bar, "x", t("close"), "ESC", () => void cancel(), "shot-btn close");
  tools.classList.add("on");
  bar.classList.add("on");
  placeBar();
}

function pickTool(tl: Tool | null): void {
  tool = tl;
  picked = null;
  for (const b of tools.querySelectorAll<HTMLElement>("[data-tool]")) b.classList.toggle("on", b.dataset.tool === tl);
  draw();
}

/**
 * The row: under the area by its right edge, 10 below; else above it; else inside its bottom. The
 * column: right of the area, 10 away, its bottom level with the area's; else left of it; else inside.
 * If the two would overlap, the column steps up above the row.
 */
function placeBar(): void {
  if (!sel) return;
  const w = bar.offsetWidth || 330;
  const h = bar.offsetHeight || 52;
  const x = clamp(sel.x + sel.w - w, 8, innerWidth - w - 8);
  let y = sel.y + sel.h + 10;
  if (y + h > innerHeight - 8) y = sel.y - h - 10;
  if (y < 8) y = sel.y + sel.h - h - 14;
  bar.style.transform = `translate(${x}px, ${y}px)`;
  const cw = tools.offsetWidth || 52;
  const ch = tools.offsetHeight || 380;
  let cx = sel.x + sel.w + 10;
  if (cx + cw > innerWidth - 8) cx = sel.x - cw - 10;
  if (cx < 8) cx = sel.x + sel.w - cw - 14;
  let cy = clamp(sel.y + sel.h - ch, 8, innerHeight - ch - 8);
  const overlap = cx < x + w && cx + cw > x && cy < y + h && cy + ch > y;
  if (overlap) cy = clamp(y - ch - 10, 8, innerHeight - ch - 8);
  tools.style.transform = `translate(${cx}px, ${cy}px)`;
}

let tipTimer = 0;
/** After 400 ms, 6 px under the button: the name and its key. */
function showTip(b: HTMLElement): void {
  window.clearTimeout(tipTimer);
  tipTimer = window.setTimeout(() => {
    const r = b.getBoundingClientRect();
    tip.innerHTML = `<span>${b.dataset.tip ?? ""}</span>${b.dataset.key ? `<kbd>${b.dataset.key}</kbd>` : ""}`;
    tip.classList.add("on");
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    if (tools.contains(b)) {
      // beside the column: to its right, or to its left at the screen's edge
      const col = tools.getBoundingClientRect();
      const left = col.right + 8 + tw > innerWidth - 4 ? col.left - 8 - tw : col.right + 8;
      tip.style.transform = `translate(${left}px, ${r.top + r.height / 2 - th / 2}px)`;
    } else {
      const top = r.bottom + 6 + th > innerHeight - 4 ? r.top - 6 - th : r.bottom + 6;
      tip.style.transform = `translate(${clamp(r.left + r.width / 2 - tw / 2, 4, innerWidth - tw - 4)}px, ${top}px)`;
    }
  }, 400);
}
function hideTip(): void {
  window.clearTimeout(tipTimer);
  tip.classList.remove("on");
}

function undo(): void {
  const m = marks.pop();
  if (m) redo.push(m);
  if (m === picked) picked = null;
  draw();
}

function redoOne(): void {
  const m = redo.pop();
  if (m) marks.push(m);
  draw();
}

// ---------------------------------------------------------------- the result

/** The area with its marks at the frame's full resolution, as a data URL in `mime`. */
function render(mime: string): { data: string; rect: [number, number, number, number] } | null {
  if (!img || !shot || !sel) return null;
  const f = 1 / k();
  const rect: [number, number, number, number] = [Math.round(sel.x * f), Math.round(sel.y * f), Math.max(1, Math.round(sel.w * f)), Math.max(1, Math.round(sel.h * f))];
  const out = document.createElement("canvas");
  out.width = rect[2];
  out.height = rect[3];
  const c = out.getContext("2d")!;
  c.drawImage(img, rect[0], rect[1], rect[2], rect[3], 0, 0, rect[2], rect[3]);
  drawMarks(c, marks, f, (sx, sy, sw, sh, dx, dy, dw, dh) => mosaic(c, sel!.x + sx, sel!.y + sy, sw, sh, dx, dy, dw, dh));
  return { data: out.toDataURL(mime, 0.92), rect };
}

type Action = "copy" | "save" | "saveas" | "pin" | "ocr";

async function act(action: Action): Promise<void> {
  if (busy) return;
  closeText();
  // the clipboard and pins always get a PNG; files are in the format the settings chose
  const toFile = action === "save" || action === "saveas";
  const r = action === "ocr" ? render("image/png") : render(toFile ? (MIME[shot?.format ?? "png"] ?? "image/png") : "image/png");
  if (!r) return;
  busy = true;
  try {
    if (!isTauri()) return void console.log("demo", action, r.rect);
    const out = await invoke<string>("shot_finish", { action, data: action === "ocr" ? null : r.data, rect: r.rect });
    if (action === "ocr") ocrDone(JSON.parse(out) as { text: string; lines: number; lang: string });
    else if (action !== "saveas" || out) {
      reset();
      img = null;
    }
  } catch (e) {
    const msg = String(e instanceof Error ? e.message : e);
    if (action === "ocr" && msg === "no-text") noText();
    else failed(action, msg);
    // «copy / save at once» failed: the panel is there to retry or do something else
    if (phase === "pick" && sel) enterEdit();
  } finally {
    busy = false;
  }
}

/** The «Text from screen» mode: read the area, copy, leave. */
async function ocrAndLeave(): Promise<void> {
  const r = render("image/png");
  if (!r) return;
  try {
    await invoke<string>("shot_finish", { action: "ocr", data: null, rect: r.rect });
    await cancel(true);
  } catch (e) {
    enterEdit();
    const msg = String(e instanceof Error ? e.message : e);
    if (msg === "no-text") noText();
    else failed("ocr", msg);
  }
}

const esc = (s: string): string => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * A toast: bottom centre, 40 from the edge, 300 × 58. Ordinary ones go after 2.6 s; an error stays
 * until closed or «Retry».
 */
function showToast(kind: "ok" | "err", ico: string, title: string, line: string, action?: { label: string; run: () => void }): void {
  toast.className = `shot-toast ${kind}`;
  toast.innerHTML = `<span class="shot-toast-ico">${ico}</span><span class="shot-toast-text"><b>${title}</b><span>${line}</span></span>`;
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = action.label;
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      toast.classList.remove("on");
      action.run();
    });
    toast.append(b);
  }
  if (kind === "err") {
    const x = document.createElement("button");
    x.type = "button";
    x.className = "shot-toast-x";
    x.setAttribute("aria-label", t("close"));
    x.innerHTML = icon("x");
    x.addEventListener("click", (e) => {
      e.stopPropagation();
      toast.classList.remove("on");
    });
    toast.append(x);
  }
  toast.classList.add("on");
  window.clearTimeout(Number(toast.dataset.t));
  if (kind !== "err") toast.dataset.t = String(window.setTimeout(() => toast.classList.remove("on"), 2600));
}

/** «Text copied», «4 lines, English», «Show». */
function ocrDone(r: { text: string; lines: number; lang: string }): void {
  ocrText = r.text;
  const lang = r.lang ? `, ${esc(r.lang)}` : "";
  showToast("ok", icon("ocr"), t("ocrDone"), `<em>${r.lines}</em> ${lines(r.lines)}${lang}`, { label: t("show"), run: showText });
}

function noText(): void {
  showToast("ok", icon("ocr"), t("ocrNone"), t("ocrNoneLine"));
}

const FAIL_TITLE: Record<Action, Key> = { copy: "failCopy", save: "failSave", saveas: "failSave", pin: "failPin", ocr: "failOcr" };

/** The only red toast: «!» in signal, the reason in ash, «Retry». */
function failed(action: Action, msg: string): void {
  showToast("err", "<i>!</i>", t(FAIL_TITLE[action] ?? "failOther"), esc(msg), { label: t("retry"), run: () => void act(action) });
}

function showText(): void {
  toast.classList.remove("on");
  textPop.innerHTML = "";
  const pre = document.createElement("div");
  pre.className = "shot-textpop-body";
  pre.textContent = ocrText;
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "shot-wide copy";
  copy.innerHTML = `${icon("copy")}<span>${t("actCopy")}</span>`;
  copy.addEventListener("click", (e) => {
    e.stopPropagation();
    if (isTauri()) void invoke("clipboard_write_text", { text: ocrText }).catch(() => undefined);
    textPop.classList.remove("on");
  });
  textPop.append(pre, copy);
  textPop.classList.add("on");
  placeNear(textPop, 360, Math.min(320, textPop.offsetHeight || 220));
}

/** By the area's bottom-right corner, inside the screen. */
function placeNear(el: HTMLElement, w: number, h: number): void {
  const s = sel ?? { x: innerWidth / 2, y: innerHeight / 2, w: 0, h: 0 };
  const x = clamp(s.x + s.w - w, 8, innerWidth - w - 8);
  let y = s.y + s.h + 10 + (bar.classList.contains("on") ? 62 : 0);
  if (y + h > innerHeight - 8) y = clamp(s.y + s.h - h - 14 - (bar.classList.contains("on") ? 62 : 0), 8, innerHeight - h - 8);
  el.style.transform = `translate(${x}px, ${y}px)`;
}

function key(e: KeyboardEvent): void {
  if (textEl) return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (e.key === "Escape") {
    e.preventDefault();
    if (textPop.classList.contains("on")) return void textPop.classList.remove("on");
    if (picked) {
      picked = null;
      return draw();
    }
    if (tool) return pickTool(null);
    return void cancel();
  }
  if (phase === "pick") {
    // F: the whole monitor; C: the pixel's HEX to the clipboard
    if (!ctrl && e.code === "KeyF") {
      sel = { x: 0, y: 0, w: innerWidth, h: innerHeight };
      return chosen();
    }
    if (!ctrl && e.code === "KeyC" && loupe.dataset.hex) {
      const hex = loupe.dataset.hex;
      if (isTauri()) void invoke("clipboard_write_text", { text: hex }).then(() => cancel(true), () => undefined);
    }
    return;
  }
  if ((e.key === "Delete" || e.key === "Backspace") && picked) {
    marks = marks.filter((m) => m !== picked);
    picked = null;
    return draw();
  }
  if (ctrl && e.code === "KeyZ") return e.shiftKey ? redoOne() : undo();
  if (ctrl && e.code === "KeyY") return redoOne();
  if (ctrl && e.code === "KeyC") return void act("copy");
  if (ctrl && e.code === "KeyS") {
    e.preventDefault();
    return void act(e.shiftKey ? "saveas" : "save");
  }
  if (e.key === "Enter") return void act("copy");
  if (ctrl || e.altKey) return;
  const tl = TOOLS.find((x) => e.key === x.key || e.code === `Digit${x.key}`);
  if (tl) return pickTool(tool === tl.id ? null : tl.id);
  if (e.code === "KeyT") return void act("ocr");
  if (e.code === "KeyP") return void act("pin");
}

boot();
