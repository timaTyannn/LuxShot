/**
 * The overlay's engine, without React: the frozen frame, the selection, the mark-up and the actions
 * (shell: src-tauri/src/screenshot.rs). It draws on the canvas itself and writes the fast-changing bits
 * (magnifier, size chip, hints) straight into their elements on every mouse move; React (Overlay.tsx)
 * gets only the slow state through `subscribe` / `snapshot`: the phase, the selection, the tool, the
 * colour, the toast.
 *
 * The frame may hold several monitors (all with the same scale share one overlay window): `monitors`
 * are their rectangles in the frame. A click outside any window takes the monitor under it, F the
 * monitor under the cursor, Shift+F all of them. An area may cross from one monitor to the next.
 * Nothing floats across a seam or into the frame's empty corners: the panels, the toast and the text
 * stay on the selection's monitor (inside its work area), the magnifier and the hints on the cursor's.
 *
 * Coordinates: the canvas works in CSS px; the frame is in physical px (× `scale`). The behaviour
 * follows Snow Shot (GPL-3); none of its code or look.
 *
 * Fast whatever the load (owner 2026-11-29: «рисовалось моментально, вне зависимости от того, насколько
 * загружена видеокарта или процессор»): the frozen frame is an <img> shown once; the veil, the selection's
 * frame and the window under the cursor are plain sized blocks, all painted in the same frame; the marks live on a canvas the size of
 * the selection, redrawn only when they change; all of it at most once per screen frame. The magnifier
 * reads the pixel from a copy in memory, never back from the video card.
 */
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { setLang, t, lines, words } from "../common/i18n.ts";
import { COLORS, inkOn } from "../common/palette.ts";
import { clamp, fit as fitIn, norm as normIn, screenAt as screenAtIn, screenOf as screenOfIn, type Box, type Screen } from "../common/layout.ts";

export interface WinRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ShotInfo {
  n: number;
  /** This overlay's place among the overlays of one capture (one per monitor scale). */
  group: number;
  mode: "area" | "window" | "screen" | "ocr";
  w: number;
  h: number;
  scale: number;
  windows: WinRect[];
  /** The monitors in this frame, in its physical px. */
  monitors: WinRect[];
  /** Each monitor's work area (without the taskbar), in the same order. */
  work?: WinRect[];
  /** Where the cursor was at the key press, when it was over this frame. */
  cursor: [number, number] | null;
  /** `panel` | `copy` | `save` */
  after: string;
  color: string;
  /** `png` | `jpg` | `webp`: what «Save» writes */
  format: string;
  lang: string;
}

export type Tool = "arrow" | "rect" | "marker" | "pen" | "text" | "blur" | "step";

/** Drawn by hand, point after point: the see-through marker and the solid pen (felt-tip). */
const FREEHAND: Tool[] = ["marker", "pen"];
/** Half a freehand line's width, CSS px: how near a press must be to pick it. */
const HALF_LINE: Partial<Record<Tool, number>> = { marker: 8, pen: 2 };
export type Action = "copy" | "save" | "saveas" | "pin" | "ocr";
export type Sel = Box;

interface Mark {
  kind: Tool;
  color: string;
  /** In the selection's CSS px. */
  pts: Array<[number, number]>;
  text?: string;
  n?: number;
  /** A frame's line or a blur's block, CSS px (the wheel over the mark changes it). */
  w?: number;
}

export interface Toast {
  id: number;
  kind: "ok" | "err";
  icon: "ocr" | "table" | "err";
  title: string;
  line: string;
  /** A number shown in the mono face at the start of the line. */
  em?: string;
  action?: { label: string; run: () => void };
}

/** What React draws. */
export interface Ui {
  ready: boolean;
  phase: "pick" | "edit";
  sel: Sel | null;
  tool: Tool | null;
  color: string;
  toast: Toast | null;
  /** The recognised text, shown by «Show». */
  textPop: string | null;
  /** The text being typed on the picture, where and in which colour. */
  typing: { x: number; y: number; color: string } | null;
  /** More than one monitor in this frame (the hints mention Shift+F). */
  multi: boolean;
  lang: string;
}

export interface Elements {
  /** Over the picture: the pointer and the cursor. */
  surface: HTMLElement;
  /** The frozen frame, shown once. */
  frame: HTMLImageElement;
  /** The veil: four blocks (top, left, right, bottom) around the selection, or the first over everything. */
  veil: HTMLElement;
  /** The selection: its 1.5 px frame, then its eight handles. */
  box: HTMLElement;
  /** The window under the cursor while aiming. */
  hover: HTMLElement;
  /** The marks: a canvas the size of the selection. */
  canvas: HTMLCanvasElement;
  chip: HTMLElement;
  loupe: HTMLElement;
  loupeCanvas: HTMLCanvasElement;
  loupeInfo: HTMLElement;
  hints: HTMLElement;
}

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
const FONT_TEXT = `"Geologica", sans-serif`;
const FONT_MONO = `"Plex Mono", monospace`;
const FAIL_TITLE = { copy: "failCopy", save: "failSave", saveas: "failSave", pin: "failPin", ocr: "failOcr" } as const;

type Drag = { kind: "new" | "move" | "resize" | "mark" | "shift" | "frame"; x0: number; y0: number; start: Sel | null; edge?: string; pts?: Array<[number, number]> };

export class Engine {
  private el: Elements | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private shot: ShotInfo | null = null;
  private img: HTMLImageElement | null = null;
  /** The frame in memory (the magnifier's pixel colour without a read-back from the video card). */
  private cpu: CanvasRenderingContext2D | null = null;
  /** A repaint is asked for this screen frame; the marks changed since the last one. */
  private raf = 0;
  private marksDirty = true;
  private notifyRaf = 0;
  /** Mosaic blocks by their place in the frame (a blur mark is not recomputed on every repaint). */
  private mosaics = new Map<string, HTMLCanvasElement>();
  /** The hints' size, measured once per frame shown (their words do not change meanwhile). */
  private hintsW = 0;
  private hintsH = 0;
  /** The line of the next frame: the last one set with the wheel (owner 2026-12-02). */
  private frameW = FRAME_W;
  /** The strength of the next blur: the last one set with the wheel (owner 2026-12-20). */
  private blurW = BLOCK;
  /** «4 px» by the cursor for a moment after the wheel changed a frame's line or a blur's strength. */
  private widthHint: { x: number; y: number; w: number; until: number } | null = null;
  private hoverWin: Sel | null = null;
  private drag: Drag | null = null;
  private mouse = { x: -1, y: -1 };
  private marks: Mark[] = [];
  private redoList: Mark[] = [];
  /** The mark picked to move or delete (Del). */
  private picked: Mark | null = null;
  private busy = false;
  private toastTimer = 0;
  private toastSeq = 0;
  private listeners = new Set<() => void>();
  private off: Array<() => void> = [];
  private ui: Ui = { ready: false, phase: "pick", sel: null, tool: null, color: COLORS[0], toast: null, textPop: null, typing: null, multi: false, lang: "en" };

  // ------------------------------------------------------------ the store React reads

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  snapshot = (): Ui => this.ui;

  /** The state changes at once; React hears of it once per screen frame, however many moves came. */
  private set(patch: Partial<Ui>): void {
    this.ui = { ...this.ui, ...patch };
    // an area being dragged out: nothing React draws depends on it yet (the size chip is the engine's)
    const onlySel = Object.keys(patch).length === 1 && "sel" in patch;
    if (onlySel && this.ui.phase === "pick" && this.ui.textPop === null) return;
    if (this.notifyRaf) return;
    this.notifyRaf = nextFrame(() => {
      this.notifyRaf = 0;
      for (const fn of this.listeners) fn();
    });
  }

  // ------------------------------------------------------------ life

  attach(el: Elements): void {
    this.el = el;
    this.ctx = el.canvas.getContext("2d");
    el.loupeCanvas.width = el.loupeCanvas.height = 120;
    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void): void => {
      window.addEventListener(type, fn);
      this.off.push(() => window.removeEventListener(type, fn));
    };
    const onCanvas = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void): void => {
      el.surface.addEventListener(type, fn);
      this.off.push(() => el.surface.removeEventListener(type, fn));
    };
    on("resize", () => {
      this.fit();
      this.draw();
    });
    onCanvas("pointerdown", (e) => this.down(e));
    onCanvas("wheel", (e) => this.wheel(e));
    on("pointermove", (e) => this.move(e));
    on("pointerup", (e) => this.up(e));
    onCanvas("dblclick", () => this.ui.phase === "edit" && !this.ui.tool && void this.act("copy"));
    onCanvas("contextmenu", (e) => {
      e.preventDefault();
      // right click: drop the selection, or leave
      if (this.ui.phase === "edit") this.reset();
      else void this.cancel();
    });
    on("keydown", (e) => this.key(e));
    if (!isTauri()) return this.demo();
    const unlisten = listen<ShotInfo>("luxshot://shot", (e) => this.load(e.payload));
    this.off.push(() => void unlisten.then((f) => f()));
    // Ctrl+Shift+S may be a global key too: the shell then hands the press over as «Save as»
    const unlistenSave = listen("luxshot://save-as", () => this.ui.phase === "edit" && void this.act("saveas"));
    this.off.push(() => void unlistenSave.then((f) => f()));
    invoke<ShotInfo | null>("shot_state").then((s) => s && this.load(s), () => undefined);
  }

  detach(): void {
    for (const f of this.off) f();
    this.off = [];
    this.el = null;
  }

  private load(s: ShotInfo): void {
    this.shot = s;
    setLang(s.lang);
    const c = (s.color ?? "").toUpperCase();
    this.reset();
    this.set({ color: COLORS.includes(c) ? c : this.ui.color, multi: s.monitors.length > 1, lang: s.lang });
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => {
      this.shown(im);
      // the magnifier starts where the cursor is, before the mouse moves
      if (s.cursor) this.mouse = { x: s.cursor[0] * this.k(), y: s.cursor[1] * this.k() };
      if (s.mode === "screen") {
        this.choose(this.monitorAt(this.mouse.x, this.mouse.y) ?? this.whole());
      }
      this.draw();
      this.set({ ready: true });
      // shown only now: no flash of an empty window
      void invoke("shot_show");
    };
    im.onerror = () => void this.cancel();
    im.src = `http://luxshot.localhost/frame/${s.n}/${s.group}`;
  }

  /** `bun run dev` → /shot.html: a drawn «desktop» of two monitors with two windows, no shell. */
  private demo(): void {
    const w = innerWidth;
    const h = innerHeight;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d")!;
    const split = Math.round(w * 0.58);
    const left = g.createLinearGradient(0, 0, split, h);
    left.addColorStop(0, "#2f3a52");
    left.addColorStop(1, "#6b5240");
    g.fillStyle = left;
    g.fillRect(0, 0, split, h);
    const right = g.createLinearGradient(split, 0, w, h);
    right.addColorStop(0, "#3d4a3a");
    right.addColorStop(1, "#2a2f3f");
    g.fillStyle = right;
    g.fillRect(split, Math.round(h * 0.12), w - split, h);
    const wins: WinRect[] = [
      { x: Math.round(w * 0.08), y: Math.round(h * 0.14), w: Math.round(w * 0.36), h: Math.round(h * 0.5) },
      { x: Math.round(w * 0.42), y: Math.round(h * 0.3), w: Math.round(w * 0.36), h: Math.round(h * 0.45) },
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
    const monitors = [
      { x: 0, y: 0, w: split, h },
      { x: split, y: Math.round(h * 0.12), w: w - split, h: h - Math.round(h * 0.12) },
    ];
    // a taskbar on the left monitor
    const work = [{ ...monitors[0], h: h - 48 }, monitors[1]];
    const lang = navigator.language.toLowerCase().startsWith("ru") ? "ru" : "en";
    this.shot = { n: 0, group: 0, mode: "area", w, h, scale: 1, windows: wins, monitors, work, cursor: null, after: "panel", color: COLORS[0], format: "png", lang };
    setLang(lang);
    this.set({ multi: true, lang });
    const im = new Image();
    im.onload = () => {
      this.shown(im);
      this.draw();
      this.set({ ready: true });
    };
    im.src = c.toDataURL();
    (window as unknown as { __shot?: unknown }).__shot = this;
  }

  reset(): void {
    this.marks = [];
    this.redoList = [];
    this.picked = null;
    this.drag = null;
    window.clearTimeout(this.toastTimer);
    this.set({ phase: "pick", sel: null, tool: null, toast: null, textPop: null, typing: null });
    this.draw();
  }

  /** Leave the overlay; `done` = something came of it (the pixel's colour), so the settings stay hidden. */
  async cancel(done = false): Promise<void> {
    this.reset();
    this.img = null;
    this.cpu = null;
    this.mosaics.clear();
    this.set({ ready: false });
    if (isTauri()) await invoke("shot_cancel", { done }).catch(() => undefined);
  }

  /** The frame is loaded: it goes on screen once, and into memory for the magnifier. */
  private shown(im: HTMLImageElement): void {
    this.img = im;
    this.hintsW = this.hintsH = 0;
    this.mosaics.clear();
    const c = document.createElement("canvas");
    c.width = im.naturalWidth;
    c.height = im.naturalHeight;
    this.cpu = c.getContext("2d", { willReadFrequently: true });
    this.cpu?.drawImage(im, 0, 0);
    if (this.el) this.el.frame.src = im.src;
    this.fit();
  }

  private fit(): void {
    if (!this.el) return;
    this.el.frame.style.width = `${innerWidth}px`;
    this.el.frame.style.height = `${innerHeight}px`;
    this.draw();
  }

  // ------------------------------------------------------------ drawing

  /** CSS px per frame px. */
  private k(): number {
    return this.shot ? innerWidth / this.shot.w : 1;
  }

  /**
   * One repaint on the next screen frame, however many moves come before it. `marks`: the marks (or what
   * they stand on) may have changed; a plain cursor move passes false.
   */
  draw(marks = true): void {
    if (marks) this.marksDirty = true;
    if (this.raf) return;
    this.raf = nextFrame(() => {
      this.raf = 0;
      this.paint();
    });
  }

  private paint(): void {
    const el = this.el;
    if (!el) return;
    const sel = this.ui.sel;
    const on = this.img !== null;
    const dpr = devicePixelRatio || 1;
    // whole device pixels: the blocks meet without a seam
    const px = (v: number): number => Math.round(v * dpr) / dpr;
    el.frame.style.visibility = on ? "visible" : "hidden";
    // the veil: black 55 %, clear inside the selection
    const [top, left, right, bottom] = Array.from(el.veil.children) as HTMLElement[];
    el.veil.style.display = on ? "block" : "none";
    // sized blocks, painted with the selection's frame in the same frame: stretched 1 px blocks went to the
    // screen on the compositor's quicker path and, under load, lagged a frame behind the frame (2026-12-02:
    // translucent dark rectangles inside the area)
    if (sel) {
      const [x0, y0, x1, y1] = [px(sel.x), px(sel.y), px(sel.x + sel.w), px(sel.y + sel.h)];
      place(top, 0, 0, innerWidth, y0);
      place(left, 0, y0, x0, y1 - y0);
      place(right, x1, y0, innerWidth - x1, y1 - y0);
      place(bottom, 0, y1, innerWidth, innerHeight - y1);
    } else {
      place(top, 0, 0, innerWidth, innerHeight);
      for (const b of [left, right, bottom]) place(b, 0, 0, 0, 0);
    }
    // the selection: a 1.5 px paper frame and 8 handles 8 × 8
    el.box.style.display = on && sel ? "block" : "none";
    if (on && sel) {
      const [frame, ...handles] = Array.from(el.box.children) as HTMLElement[];
      place(frame, px(sel.x), px(sel.y), px(sel.x + sel.w) - px(sel.x), px(sel.y + sel.h) - px(sel.y));
      corners(sel).forEach(([hx, hy], i) => handles[i] && place(handles[i], Math.round(hx) - 4, Math.round(hy) - 4, 8, 8));
    }
    // the window under the cursor while aiming: a 2 px paper frame
    const hw = on && !sel && this.ui.phase === "pick" && !this.drag ? this.hoverWin : null;
    el.hover.style.display = hw ? "block" : "none";
    if (hw) place(el.hover, px(hw.x), px(hw.y), px(hw.x + hw.w) - px(hw.x), px(hw.y + hw.h) - px(hw.y));
    this.renderMarks(sel);
    this.paintBits();
  }

  /** The marks on their own canvas, the size of the selection, redrawn only when something changed. */
  private renderMarks(sel: Sel | null): void {
    const el = this.el;
    const ctx = this.ctx;
    if (!el || !ctx) return;
    const cv = el.canvas;
    if (!sel || !this.img || (!this.marks.length && !this.picked)) {
      if (cv.style.display !== "none") cv.style.display = "none";
      this.marksDirty = false;
      return;
    }
    const dpr = devicePixelRatio || 1;
    const w = Math.max(1, Math.round(sel.w * dpr));
    const h = Math.max(1, Math.round(sel.h * dpr));
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
      this.marksDirty = true;
    }
    cv.style.display = "block";
    place(cv, sel.x, sel.y, sel.w, sel.h);
    if (!this.marksDirty) return;
    this.marksDirty = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, sel.w, sel.h);
    this.drawMarks(ctx, this.marks, 1, (sx, sy, sw, sh, dx, dy, dw, dh, block) => this.mosaic(ctx, sel.x + sx, sel.y + sy, sw, sh, dx, dy, dw, dh, block));
    if (this.picked?.kind === "rect") {
      // a picked frame: its eight handles (drag one to resize it)
      const [x0, y0, x1, y1] = frameBox(this.picked.pts);
      for (const [hx, hy] of corners({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 })) {
        ctx.fillStyle = "#ede8e1";
        ctx.fillRect(Math.round(hx) - 3.5, Math.round(hy) - 3.5, 7, 7);
        ctx.strokeStyle = "rgba(11, 11, 11, 0.6)";
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(hx) - 3.5, Math.round(hy) - 3.5, 7, 7);
      }
    } else if (this.picked) {
      const b = this.bounds(this.picked);
      ctx.strokeStyle = "rgba(237, 232, 225, 0.8)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(b.x - 4.5, b.y - 4.5, b.w + 9, b.h + 9);
      ctx.setLineDash([]);
    }
  }

  private paintBits(): void {
    this.paintChip();
    this.paintLoupe();
    this.paintHints();
  }

  /** «640 × 380» over the top-left corner, y − 34; inside the area when there is no room. */
  private paintChip(): void {
    const chip = this.el?.chip;
    if (!chip) return;
    const wh = this.widthHint && performance.now() < this.widthHint.until ? this.widthHint : null;
    if (wh) {
      // the frame's new line (the blur's new block) by the cursor
      chip.innerHTML = `<b>${wh.w}</b><i>px</i>`;
      // by the cursor, inside its monitor's work area like the other hints
      const p = fitIn(wh.x + 16, wh.y - 36, chip.offsetWidth || 60, chip.offsetHeight || 26, this.screenOf({ x: wh.x, y: wh.y, w: 1, h: 1 }).work);
      chip.style.left = `${p.x}px`;
      chip.style.top = `${p.y}px`;
      chip.style.opacity = "1";
      return;
    }
    const box = this.ui.sel ?? (this.ui.phase === "pick" && !this.drag ? this.hoverWin : null);
    if (!box || !this.shot || !this.img) {
      chip.style.opacity = "0";
      return;
    }
    const k = this.k();
    chip.innerHTML = `<b>${Math.round(box.w / k)}</b><i>×</i><b>${Math.round(box.h / k)}</b>`;
    // above the box's corner on the box's own monitor; at that monitor's top, inside the box
    const mon = this.screenOf(box).mon;
    chip.style.left = `${Math.max(mon.x, box.x)}px`;
    chip.style.top = `${box.y - 34 >= mon.y ? box.y - 34 : Math.max(mon.y, box.y) + 8}px`;
    chip.style.opacity = "1";
  }

  /**
   * 132 × 168: 15 × 15 pixels × 8 with a grid, the colour and HEX, the position. Shown while aiming;
   * gone while dragging an area (it only gets in the way then; the size chip stays).
   */
  private paintLoupe(): void {
    const el = this.el;
    if (!el) return;
    const show = this.ui.phase === "pick" && this.img !== null && this.mouse.x >= 0 && !this.drag;
    el.loupe.style.opacity = show ? "1" : "0";
    if (!show || !this.img || !this.shot) return;
    const f = 1 / this.k();
    const px = Math.min(this.shot.w - 1, Math.floor(this.mouse.x * f));
    const py = Math.min(this.shot.h - 1, Math.floor(this.mouse.y * f));
    const g = el.loupeCanvas.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    g.fillStyle = "#0b0b0b";
    g.fillRect(0, 0, 120, 120);
    g.drawImage(this.img, px - 7, py - 7, 15, 15, 0, 0, 120, 120);
    // from the copy in memory: reading the screen's canvas back would wait for a busy video card
    const d = this.cpu?.getImageData(px, py, 1, 1).data ?? [0, 0, 0];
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
    el.loupe.dataset.hex = hex;
    el.loupeInfo.innerHTML = `<span class="flex items-center gap-1.5"><i class="h-3.5 w-3.5 rounded shadow-[inset_0_0_0_1px_rgba(237,232,225,0.2)]" style="background:${hex}"></i><b class="font-mono text-[11px] font-normal tracking-[0.04em]">${hex}</b></span><span class="font-mono text-[10px] tracking-[0.04em] text-ash">${px}&nbsp;&nbsp;${py}</span>`;
    // right-bottom of the cursor by 22; over its monitor's edge it moves to the other side
    const a = this.screenAtCursor().work;
    const lx = this.mouse.x + 22 + 132 > a.x + a.w ? this.mouse.x - 22 - 132 : this.mouse.x + 22;
    const ly = this.mouse.y + 22 + 168 > a.y + a.h ? this.mouse.y - 22 - 168 : this.mouse.y + 22;
    el.loupe.style.transform = `translate(${lx}px, ${ly}px)`;
  }

  /**
   * The hints at the bottom of the cursor's monitor while choosing (120 from its bottom, as on one
   * screen); they step aside when the cursor (with its magnifier) comes near.
   */
  private paintHints(): void {
    const hints = this.el?.hints;
    if (!hints) return;
    const on = this.ui.phase === "pick" && this.img !== null && !this.drag;
    const mon = this.screenAtCursor().mon;
    const left = `${mon.x + mon.w / 2}px`;
    const bottom = `${innerHeight - mon.y - mon.h + 120}px`;
    if (hints.style.left !== left) hints.style.left = left;
    if (hints.style.bottom !== bottom) hints.style.bottom = bottom;
    // its box from the numbers, not from the page: asking the page would lay it out again on every move
    const w = (this.hintsW ||= hints.offsetWidth);
    const h = (this.hintsH ||= hints.offsetHeight);
    const top = mon.y + mon.h - 120 - h;
    const x0 = mon.x + mon.w / 2 - w / 2;
    const near = this.mouse.y > top - 200 && this.mouse.x > x0 - 160 && this.mouse.x < x0 + w + 160;
    const opacity = on && !near ? "1" : "0";
    if (hints.style.opacity !== opacity) hints.style.opacity = opacity;
  }

  /** Marks in the selection's CSS px, drawn × `z` (1 on screen, the frame's scale when saving). */
  private drawMarks(c: CanvasRenderingContext2D, list: Mark[], z: number, pix: Pix): void {
    for (const m of list) {
      const p = m.pts.map(([x, y]) => [x * z, y * z] as [number, number]);
      c.strokeStyle = m.color;
      c.fillStyle = m.color;
      c.lineCap = "round";
      c.lineJoin = "round";
      if (m.kind === "rect" && p.length > 1) {
        // 3 px by default (the wheel over its line changes it), r4
        c.lineWidth = (m.w ?? FRAME_W) * z;
        const [[x0, y0], [x1, y1]] = [p[0], p[p.length - 1]];
        const w = Math.abs(x1 - x0);
        const h = Math.abs(y1 - y0);
        c.beginPath();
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
      } else if (m.kind === "pen") {
        // the felt-tip: a solid 4 px line, round, smoothed through the midpoints
        c.lineWidth = 4 * z;
        c.lineCap = "round";
        c.beginPath();
        c.moveTo(p[0][0], p[0][1]);
        for (let i = 1; i < p.length - 1; i++) c.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
        c.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
        c.stroke();
      } else if (m.kind === "blur" && p.length > 1) {
        const b = this.bounds(m);
        if (b.w > 2 && b.h > 2) pix(b.x, b.y, b.w, b.h, b.x * z, b.y * z, b.w * z, b.h * z, m.w ?? BLOCK);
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
  private bounds(m: Mark): Sel {
    if (m.kind === "step") return { x: m.pts[0][0] - 13, y: m.pts[0][1] - 13, w: 26, h: 26 };
    if (m.kind === "text" && this.ctx) {
      this.ctx.font = `600 20px ${FONT_TEXT}`;
      const ls = (m.text ?? "").split("\n");
      const w = Math.max(...ls.map((l) => this.ctx!.measureText(l).width));
      return { x: m.pts[0][0], y: m.pts[0][1], w, h: ls.length * 24 };
    }
    const xs = m.pts.map((p) => p[0]);
    const ys = m.pts.map((p) => p[1]);
    const pad = m.kind === "rect" ? (m.w ?? FRAME_W) / 2 : (HALF_LINE[m.kind] ?? 0);
    const x = Math.min(...xs) - pad;
    const y = Math.min(...ys) - pad;
    return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
  }

  /** The topmost mark under a point (selection CSS px), within a few px of its line; `kinds`: only these. */
  private markAt(x: number, y: number, kinds?: Tool[]): Mark | null {
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i];
      if (kinds && !kinds.includes(m.kind)) continue;
      const b = this.bounds(m);
      const slack = 6;
      if (x < b.x - slack || x > b.x + b.w + slack || y < b.y - slack || y > b.y + b.h + slack) continue;
      if (m.kind === "arrow") {
        const [[x0, y0], [x1, y1]] = [m.pts[0], m.pts[m.pts.length - 1]];
        const l2 = (x1 - x0) ** 2 + (y1 - y0) ** 2 || 1;
        const tt = Math.max(0, Math.min(1, ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / l2));
        if (Math.hypot(x - (x0 + tt * (x1 - x0)), y - (y0 + tt * (y1 - y0))) > 8) continue;
      } else if (m.kind === "rect") {
        // on its line (a thick one is easier to hit), not inside it
        if (toFrame(m.pts, x, y) > Math.max(7, (m.w ?? FRAME_W) / 2 + 4)) continue;
      } else if (FREEHAND.includes(m.kind)) {
        // on the line itself, not anywhere in its box: a new stroke may start over an old one
        if (toPolyline(m.pts, x, y) > (HALF_LINE[m.kind] ?? 0) + 4) continue;
      }
      return m;
    }
    return null;
  }

  /** The mosaic: the frame's area squeezed to blocks of `block` CSS px, stretched without smoothing. */
  private mosaic(c: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number, block: number): void {
    if (!this.img || !this.shot) return;
    const f = 1 / this.k();
    const key = `${sx},${sy},${sw},${sh},${block}`;
    let tmp = this.mosaics.get(key);
    if (!tmp) {
      tmp = document.createElement("canvas");
      tmp.width = Math.max(1, Math.round(sw / block));
      tmp.height = Math.max(1, Math.round(sh / block));
      const g = tmp.getContext("2d")!;
      // each block is the average of its area: the default samples a few points, big blocks came out blank
      g.imageSmoothingQuality = "medium";
      g.drawImage(this.img, sx * f, sy * f, sw * f, sh * f, 0, 0, tmp.width, tmp.height);
      if (this.mosaics.size > 64) this.mosaics.clear();
      this.mosaics.set(key, tmp);
    }
    c.save();
    c.imageSmoothingEnabled = false;
    c.drawImage(tmp, 0, 0, tmp.width, tmp.height, dx, dy, dw, dh);
    c.restore();
  }

  // ------------------------------------------------------------ the mouse

  private down(e: PointerEvent): void {
    if (e.button !== 0 || this.busy) return;
    this.set({ textPop: null });
    // keep receiving the moves when the drag crosses into the next monitor or off the window
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const x = e.clientX;
    const y = e.clientY;
    const sel = this.ui.sel;
    if (this.ui.phase === "edit" && sel) {
      const inSel = x >= sel.x && x <= sel.x + sel.w && y >= sel.y && y <= sel.y + sel.h;
      // a picked frame's handle: resize the frame (owner 2026-12-02)
      const handle = this.picked?.kind === "rect" && this.marks.includes(this.picked) ? frameHandleAt(this.picked.pts, x - sel.x, y - sel.y) : null;
      if (handle && this.picked) {
        this.drag = { kind: "frame", x0: x, y0: y, start: null, edge: handle, pts: this.picked.pts.map((p) => [...p] as [number, number]) };
        return;
      }
      if (inSel) {
        // a mark under the cursor: pick it to move (Del removes it)
        const hit = this.markAt(x - sel.x, y - sel.y);
        if (hit) {
          this.picked = hit;
          this.drag = { kind: "shift", x0: x, y0: y, start: null, pts: hit.pts.map((p) => [...p] as [number, number]) };
          return this.draw();
        }
        this.picked = null;
        const tool = this.ui.tool;
        if (tool) {
          const pt: [number, number] = [x - sel.x, y - sel.y];
          if (tool === "text") {
            // the click must not take the focus from the text box that opens under it
            e.preventDefault();
            return this.set({ typing: { x, y, color: this.ui.color } });
          }
          if (tool === "step") {
            this.push({ kind: "step", color: this.ui.color, pts: [pt], n: this.marks.filter((m) => m.kind === "step").length + 1 });
            return this.draw();
          }
          this.push({ kind: tool, color: this.ui.color, pts: [pt, pt], ...(tool === "rect" ? { w: this.frameW } : tool === "blur" ? { w: this.blurW } : {}) });
          this.drag = { kind: "mark", x0: x, y0: y, start: null };
          return;
        }
      }
      if (!this.ui.tool) {
        const edge = corners(sel).find(([hx, hy]) => Math.abs(hx - x) < 8 && Math.abs(hy - y) < 8)?.[2];
        if (edge) {
          this.drag = { kind: "resize", x0: x, y0: y, start: { ...sel }, edge };
          return;
        }
        if (inSel) {
          this.drag = { kind: "move", x0: x, y0: y, start: { ...sel } };
          return;
        }
      }
      if (this.marks.length || inSel) return this.draw();
      // outside, nothing drawn: a new area
      this.reset();
    }
    this.drag = { kind: "new", x0: x, y0: y, start: null };
  }

  private move(e: PointerEvent): void {
    this.mouse = { x: e.clientX, y: e.clientY };
    if (!this.shot) return;
    const d = this.drag;
    if (!d) {
      if (this.ui.phase === "pick") this.hoverWin = this.windowAt(this.mouse.x, this.mouse.y);
      if (this.el) this.el.surface.style.cursor = this.cursorAt(this.mouse.x, this.mouse.y);
      // only the cursor moved: the marks stay as drawn
      return this.draw(false);
    }
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (d.kind === "new") {
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return this.draw();
      this.set({ sel: this.norm(d.x0, d.y0, e.clientX, e.clientY) });
    } else if (d.kind === "move" && d.start) {
      const s = d.start;
      this.set({ sel: { ...s, x: clamp(s.x + dx, 0, innerWidth - s.w), y: clamp(s.y + dy, 0, innerHeight - s.h) } });
    } else if (d.kind === "resize" && d.start) {
      const s = d.start;
      let [x0, y0, x1, y1] = [s.x, s.y, s.x + s.w, s.y + s.h];
      if (d.edge!.includes("w")) x0 += dx;
      if (d.edge!.includes("e")) x1 += dx;
      if (d.edge!.includes("n")) y0 += dy;
      if (d.edge!.includes("s")) y1 += dy;
      this.set({ sel: this.norm(x0, y0, x1, y1) });
    } else if (d.kind === "frame" && this.picked && d.pts) {
      this.picked.pts = resizeFrame(d.pts, d.edge ?? "se", dx, dy);
    } else if (d.kind === "shift" && this.picked && d.pts) {
      this.picked.pts = d.pts.map(([px, py]) => [px + dx, py + dy]);
    } else if (d.kind === "mark" && this.ui.sel) {
      const sel = this.ui.sel;
      const m = this.marks[this.marks.length - 1];
      const at = (ev: PointerEvent): [number, number] => [clamp(ev.clientX, sel.x, sel.x + sel.w) - sel.x, clamp(ev.clientY, sel.y, sel.y + sel.h) - sel.y];
      // a hand-drawn line takes every point the mouse gave since the last screen frame: smooth even when frames are rare
      if (FREEHAND.includes(m.kind)) for (const ev of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) m.pts.push(at(ev));
      else m.pts[1] = at(e);
    }
    this.draw();
  }

  /**
   * The wheel over a frame's line: thicker up, thinner down (1…24 px); anywhere over a blur: stronger up,
   * weaker down (blocks of 4…48 px). The next frame or blur takes it too.
   */
  private wheel(e: WheelEvent): void {
    const sel = this.ui.sel;
    if (this.ui.phase !== "edit" || !sel || !e.deltaY) return;
    const m = this.markAt(e.clientX - sel.x, e.clientY - sel.y, ["rect", "blur"]);
    if (!m) return;
    e.preventDefault();
    if (m.kind === "blur") m.w = this.blurW = wheelBlock(m.w ?? BLOCK, e.deltaY);
    else m.w = this.frameW = wheelWidth(m.w ?? FRAME_W, e.deltaY);
    this.widthHint = { x: e.clientX, y: e.clientY, w: m.w, until: performance.now() + 900 };
    window.setTimeout(() => this.draw(false), 950);
    this.draw();
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (d.kind === "new") {
      // a click: the window under it, else the monitor under it, else the whole frame
      const sel = this.ui.sel ?? this.windowAt(e.clientX, e.clientY) ?? this.monitorAt(e.clientX, e.clientY) ?? this.whole();
      if (sel.w < 4 || sel.h < 4) return this.reset();
      this.choose(sel);
    } else if (d.kind === "mark") {
      const m = this.marks[this.marks.length - 1];
      const [[x0, y0], [x1, y1]] = [m.pts[0], m.pts[m.pts.length - 1]];
      // a click with the marker or the pen leaves a dot; the other tools need a drag
      if (!FREEHAND.includes(m.kind) && Math.hypot(x1 - x0, y1 - y0) < 4) this.marks.pop();
    }
    this.draw();
  }

  /** An area is chosen: read its text, copy or save at once, or open the panel (the settings say). */
  private choose(sel: Sel): void {
    this.set({ sel });
    if (this.shot?.mode === "ocr") return void this.ocrAndLeave();
    if (this.shot?.after === "copy") return void this.act("copy");
    if (this.shot?.after === "save") return void this.act("save");
    this.set({ phase: "edit" });
    this.draw();
  }

  private windowAt(x: number, y: number): Sel | null {
    if (!this.shot || this.shot.mode === "screen") return null;
    return this.toCss(this.shot.windows.find((r) => this.inside(r, x, y)) ?? null);
  }

  private monitorAt(x: number, y: number): Sel | null {
    return this.shot ? this.toCss(this.shot.monitors.find((r) => this.inside(r, x, y)) ?? null) : null;
  }

  private whole(): Sel {
    return { x: 0, y: 0, w: innerWidth, h: innerHeight };
  }

  /** The monitors in CSS px, each with its work area. */
  private screens(): Screen[] {
    const s = this.shot;
    if (!s) return [];
    const work = s.work?.length === s.monitors.length ? s.work : s.monitors;
    return s.monitors.map((m, i) => ({ mon: this.toCss(m)!, work: this.toCss(work[i])! }));
  }

  /** The monitor that holds most of `box` (the panels stay inside its work area). */
  screenOf = (box: Box): Screen => screenOfIn(box, this.screens(), { w: innerWidth, h: innerHeight });

  /** The monitor under the cursor; before the mouse is known, the first one. */
  private screenAtCursor(): Screen {
    const all = this.screens();
    if (this.mouse.x < 0 && all.length) return all[0];
    return screenAtIn(this.mouse.x, this.mouse.y, all, { w: innerWidth, h: innerHeight });
  }

  /** Where a toast goes: the selection's monitor, else the cursor's. */
  toastScreen = (): Screen => (this.ui.sel ? this.screenOf(this.ui.sel) : this.screenAtCursor());

  private inside(r: WinRect, x: number, y: number): boolean {
    const z = this.k();
    return x >= r.x * z && x <= (r.x + r.w) * z && y >= r.y * z && y <= (r.y + r.h) * z;
  }

  private toCss(r: WinRect | null): Sel | null {
    const z = this.k();
    return r ? { x: r.x * z, y: r.y * z, w: r.w * z, h: r.h * z } : null;
  }

  private cursorAt(x: number, y: number): string {
    const sel = this.ui.sel;
    if (this.ui.phase !== "edit" || !sel) return "crosshair";
    const inSel = x >= sel.x && x <= sel.x + sel.w && y >= sel.y && y <= sel.y + sel.h;
    const handle = this.picked?.kind === "rect" ? frameHandleAt(this.picked.pts, x - sel.x, y - sel.y) : null;
    if (handle) return `${handle}-resize`;
    if (inSel && this.markAt(x - sel.x, y - sel.y)) return "move";
    if (this.ui.tool) return inSel ? (this.ui.tool === "text" ? "text" : "crosshair") : "default";
    const edge = corners(sel).find(([hx, hy]) => Math.abs(hx - x) < 8 && Math.abs(hy - y) < 8)?.[2];
    if (edge) return `${edge}-resize`;
    return inSel ? "move" : "default";
  }

  private norm(x0: number, y0: number, x1: number, y1: number): Sel {
    return normIn(x0, y0, x1, y1, { w: innerWidth, h: innerHeight });
  }

  private push(m: Mark): void {
    this.marks.push(m);
    this.redoList = [];
  }

  // ------------------------------------------------------------ the panels' commands

  pickTool(tool: Tool | null): void {
    this.picked = null;
    this.set({ tool });
    this.draw();
  }

  pickColor(color: string): void {
    if (isTauri()) void invoke("shot_color", { color }).catch(() => undefined);
    if (this.picked) this.picked.color = color;
    this.set({ color });
    this.draw();
  }

  /** The text typed on the picture: a mark at the place it was typed (empty = nothing). */
  commitText(value: string): void {
    const typing = this.ui.typing;
    const sel = this.ui.sel;
    this.set({ typing: null });
    const text = value.replace(/\s+$/, "");
    if (!typing || !sel || !text.trim()) return this.draw();
    this.push({ kind: "text", color: typing.color, pts: [[typing.x - sel.x, typing.y - sel.y]], text });
    this.draw();
  }

  undo(): void {
    const m = this.marks.pop();
    if (m) this.redoList.push(m);
    if (m === this.picked) this.picked = null;
    this.draw();
  }

  redo(): void {
    const m = this.redoList.pop();
    if (m) this.marks.push(m);
    this.draw();
  }

  closeTextPop(): void {
    this.set({ textPop: null });
  }

  copyText(text: string): void {
    if (isTauri()) void invoke("clipboard_write_text", { text }).catch(() => undefined);
    this.set({ textPop: null });
  }

  // ------------------------------------------------------------ the result

  /** The area with its marks at the frame's full resolution, as a data URL in `mime`. */
  private render(mime: string): { data: string; rect: [number, number, number, number] } | null {
    const sel = this.ui.sel;
    if (!this.img || !this.shot || !sel) return null;
    const f = 1 / this.k();
    const rect: [number, number, number, number] = [Math.round(sel.x * f), Math.round(sel.y * f), Math.max(1, Math.round(sel.w * f)), Math.max(1, Math.round(sel.h * f))];
    const out = document.createElement("canvas");
    out.width = rect[2];
    out.height = rect[3];
    const c = out.getContext("2d")!;
    c.drawImage(this.img, rect[0], rect[1], rect[2], rect[3], 0, 0, rect[2], rect[3]);
    this.drawMarks(c, this.marks, f, (sx, sy, sw, sh, dx, dy, dw, dh, block) => this.mosaic(c, sel.x + sx, sel.y + sy, sw, sh, dx, dy, dw, dh, block));
    return { data: out.toDataURL(mime, 0.92), rect };
  }

  async act(action: Action): Promise<void> {
    if (this.busy) return;
    if (this.ui.typing) this.set({ typing: null });
    // the clipboard and pins always get a PNG; files are in the format the settings chose
    const toFile = action === "save" || action === "saveas";
    const r = this.render(toFile ? (MIME[this.shot?.format ?? "png"] ?? "image/png") : "image/png");
    if (!r) return;
    this.busy = true;
    try {
      if (!isTauri()) return void console.log("demo", action, r.rect);
      const out = await invoke<string>("shot_finish", { action, data: action === "ocr" ? null : r.data, rect: r.rect });
      if (action === "ocr") this.ocrDone(JSON.parse(out) as OcrResult);
      else if (action !== "saveas" || out) {
        this.reset();
        this.img = null;
        this.set({ ready: false });
      }
    } catch (e) {
      const msg = String(e instanceof Error ? e.message : e);
      if (action === "ocr" && msg === "no-text") this.noText();
      else this.failed(action, msg);
      // «copy / save at once» failed: the panel is there to retry or do something else
      if (this.ui.phase === "pick" && this.ui.sel) this.set({ phase: "edit" });
    } finally {
      this.busy = false;
    }
  }

  /** The «Text from screen» mode: read the area, copy, leave. */
  private async ocrAndLeave(): Promise<void> {
    const r = this.render("image/png");
    if (!r) return;
    try {
      await invoke<string>("shot_finish", { action: "ocr", data: null, rect: r.rect });
      await this.cancel(true);
    } catch (e) {
      this.set({ phase: "edit" });
      const msg = String(e instanceof Error ? e.message : e);
      if (msg === "no-text") this.noText();
      else this.failed("ocr", msg);
    }
  }

  private toast(toast: Omit<Toast, "id">): void {
    window.clearTimeout(this.toastTimer);
    this.set({ toast: { ...toast, id: ++this.toastSeq } });
    // ordinary toasts go after 2.6 s; an error stays until closed or «Retry»
    if (toast.kind !== "err") this.toastTimer = window.setTimeout(() => this.set({ toast: null }), 2600);
  }

  hideToast(): void {
    window.clearTimeout(this.toastTimer);
    this.set({ toast: null });
  }

  /** A table: «Table copied, 5 rows, 3 columns», «As text». Plain text: «Text copied, 4 lines», «Show». */
  ocrDone(r: OcrResult): void {
    const lang = r.lang ? `, ${r.lang}` : "";
    if (r.table) {
      const plain = r.text;
      return this.toast({
        kind: "ok",
        icon: "table",
        title: t("tableDone"),
        em: String(r.table.rows),
        line: `${words(r.table.rows, "row")}, ${r.table.cols} ${words(r.table.cols, "column")}`,
        action: { label: t("asText"), run: () => this.copyPlain(plain) },
      });
    }
    this.toast({
      kind: "ok",
      icon: "ocr",
      title: t("ocrDone"),
      em: String(r.lines),
      line: `${lines(r.lines)}${lang}`,
      action: { label: t("show"), run: () => this.set({ textPop: r.text, toast: null }) },
    });
  }

  private copyPlain(text: string): void {
    if (isTauri()) void invoke("clipboard_write_text", { text }).catch(() => undefined);
    this.toast({ kind: "ok", icon: "ocr", title: t("ocrDone"), line: t("asTextDone") });
  }

  noText(): void {
    this.toast({ kind: "ok", icon: "ocr", title: t("ocrNone"), line: t("ocrNoneLine") });
  }

  /** The only red toast: «!» in signal, the reason in ash, «Retry». */
  failed(action: Action, msg: string): void {
    this.toast({ kind: "err", icon: "err", title: t(FAIL_TITLE[action] ?? "failOther"), line: msg, action: { label: t("retry"), run: () => void this.act(action) } });
  }

  private key(e: KeyboardEvent): void {
    if (this.ui.typing || (e.target as HTMLElement)?.tagName === "TEXTAREA") return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === "Escape") {
      e.preventDefault();
      if (this.ui.textPop) return this.set({ textPop: null });
      if (this.picked) {
        this.picked = null;
        return this.draw();
      }
      if (this.ui.tool) return this.pickTool(null);
      return void this.cancel();
    }
    if (this.ui.phase === "pick") {
      // F: the monitor under the cursor, Shift+F: every monitor; C: the pixel's HEX to the clipboard
      if (!ctrl && e.code === "KeyF") return this.choose(e.shiftKey ? this.whole() : (this.monitorAt(this.mouse.x, this.mouse.y) ?? this.whole()));
      const hex = this.el?.loupe.dataset.hex;
      if (!ctrl && e.code === "KeyC" && hex && isTauri()) void invoke("clipboard_write_text", { text: hex }).then(() => this.cancel(true), () => undefined);
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && this.picked) {
      this.marks = this.marks.filter((m) => m !== this.picked);
      this.picked = null;
      return this.draw();
    }
    if (ctrl && e.code === "KeyZ") return e.shiftKey ? this.redo() : this.undo();
    if (ctrl && e.code === "KeyY") return this.redo();
    if (ctrl && e.code === "KeyC") return void this.act("copy");
    if (ctrl && e.code === "KeyS") {
      e.preventDefault();
      return void this.act(e.shiftKey ? "saveas" : "save");
    }
    if (e.key === "Enter") return void this.act("copy");
    if (ctrl || e.altKey) return;
    const tool = TOOL_KEYS[e.key] ?? TOOL_KEYS[e.code.replace("Digit", "")];
    if (tool) return this.pickTool(this.ui.tool === tool ? null : tool);
    if (e.code === "KeyT") return void this.act("ocr");
    if (e.code === "KeyP") return void this.act("pin");
  }
}

/** What the shell's OCR returns: the text, and the table when the words stand in columns. */
export interface OcrResult {
  text: string;
  lines: number;
  lang: string;
  table: { rows: number; cols: number } | null;
}

/** Keys 1–7 pick the tools. */
export const TOOL_KEYS: Record<string, Tool> = { "1": "arrow", "2": "rect", "3": "marker", "4": "pen", "5": "text", "6": "blur", "7": "step" };

/** A frame's line when nothing else was set, CSS px. */
export const FRAME_W = 3;

/** The mosaic's block when nothing else was set, CSS px (blocks of 12 hide text better than a blur). */
export const BLOCK = 12;

/** A frame mark's box as [x0, y0, x1, y1], left and top first (it may have been drawn either way). */
export function frameBox(pts: Array<[number, number]>): [number, number, number, number] {
  const [[ax, ay], [bx, by]] = [pts[0], pts[pts.length - 1]];
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
}

/** How far a point is from a frame's line (inside or outside it). */
export function toFrame(pts: Array<[number, number]>, x: number, y: number): number {
  const [x0, y0, x1, y1] = frameBox(pts);
  const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1;
  if (inside) return Math.min(x - x0, x1 - x, y - y0, y1 - y);
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
}

/** The handle of a frame under a point (within 6 px): "nw", "n", … "w"; null when none. */
export function frameHandleAt(pts: Array<[number, number]>, x: number, y: number): string | null {
  const [x0, y0, x1, y1] = frameBox(pts);
  return corners({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }).find(([hx, hy]) => Math.abs(hx - x) <= 6 && Math.abs(hy - y) <= 6)?.[2] ?? null;
}

/** A frame resized by dragging its handle `edge` by dx, dy from where it was (`start`). */
export function resizeFrame(start: Array<[number, number]>, edge: string, dx: number, dy: number): Array<[number, number]> {
  let [x0, y0, x1, y1] = frameBox(start);
  if (edge.includes("w")) x0 += dx;
  if (edge.includes("e")) x1 += dx;
  if (edge.includes("n")) y0 += dy;
  if (edge.includes("s")) y1 += dy;
  return [
    [x0, y0],
    [x1, y1],
  ];
}

/** A frame's line after one wheel step: up (deltaY < 0) thicker, down thinner, 1…24 px. */
export function wheelWidth(w: number, deltaY: number): number {
  return Math.min(24, Math.max(1, Math.round(w) + (deltaY < 0 ? 1 : -1)));
}

/** A blur's block after one wheel step: up (deltaY < 0) coarser, down finer, 4…48 px by 2. */
export function wheelBlock(w: number, deltaY: number): number {
  return Math.min(48, Math.max(4, Math.round(w / 2) * 2 + (deltaY < 0 ? 2 : -2)));
}

/** How far a point is from a line through `pts` (a single point: from it). */
export function toPolyline(pts: Array<[number, number]>, x: number, y: number): number {
  if (pts.length === 1) return Math.hypot(x - pts[0][0], y - pts[0][1]);
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const l2 = (x1 - x0) ** 2 + (y1 - y0) ** 2 || 1;
    const t = Math.max(0, Math.min(1, ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / l2));
    best = Math.min(best, Math.hypot(x - (x0 + t * (x1 - x0)), y - (y0 + t * (y1 - y0))));
  }
  return best;
}

type Pix = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number, block: number) => void;

/** The next screen frame (a timer where there is no screen, as in the tests). */
const nextFrame = (fn: () => void): number => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(fn) : (setTimeout(fn, 16) as unknown as number));

/** A block at x, y, w × h CSS px (moved, never repainted). */
function place(d: HTMLElement, x: number, y: number, w: number, h: number): void {
  d.style.transform = `translate(${x}px, ${y}px)`;
  d.style.width = `${Math.max(0, w)}px`;
  d.style.height = `${Math.max(0, h)}px`;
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
