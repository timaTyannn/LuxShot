/**
 * The screenshot overlay's interface (React + Tailwind) over the engine (engine.ts): the canvas, the
 * magnifier, the size chip and the hints are elements the engine paints on every mouse move; the tool
 * column, the action row, the tooltips, the toasts, the recognised text and the text being typed are
 * React, fed by the engine's slow state. Panels r14, buttons r10, chips r8, shadow 0 8 20 black 50 %.
 * All of them stay on the selection's monitor, inside its work area (engine.screenOf).
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { t, type Key } from "../common/i18n.ts";
import { COLORS, colorName } from "../common/palette.ts";
import { fit, placeBars, type Box } from "../common/layout.ts";
import { Icon, Kc, MouseHint } from "../common/ui.tsx";
import { Engine, type Tool, type Toast } from "./engine.ts";

const engine = new Engine();

const TOOLS: Array<{ id: Tool; icon: string; title: Key; key: string }> = [
  { id: "arrow", icon: "arrow", title: "toolArrow", key: "1" },
  { id: "rect", icon: "rect", title: "toolRect", key: "2" },
  { id: "marker", icon: "marker", title: "toolMarker", key: "3" },
  { id: "pen", icon: "pen", title: "toolPen", key: "4" },
  { id: "text", icon: "text", title: "toolText", key: "5" },
  { id: "blur", icon: "blur", title: "toolBlur", key: "6" },
  { id: "step", icon: "step", title: "toolStep", key: "7" },
];

/** A tooltip: beside the column, or under the row; `area` is the work area the panels are on. */
type Tip = { text: string; keys: string; x: number; y: number; beside: boolean; area: Box } | null;

export function Overlay() {
  const ui = useSyncExternalStore(engine.subscribe, engine.snapshot);
  const canvas = useRef<HTMLCanvasElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLImageElement>(null);
  const veil = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const hover = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLDivElement>(null);
  const loupe = useRef<HTMLDivElement>(null);
  const loupeCanvas = useRef<HTMLCanvasElement>(null);
  const loupeInfo = useRef<HTMLDivElement>(null);
  const hints = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip>(null);
  const tipTimer = useRef(0);

  useEffect(() => {
    engine.attach({
      surface: surface.current!,
      frame: frame.current!,
      veil: veil.current!,
      box: box.current!,
      hover: hover.current!,
      canvas: canvas.current!,
      chip: chip.current!,
      loupe: loupe.current!,
      loupeCanvas: loupeCanvas.current!,
      loupeInfo: loupeInfo.current!,
      hints: hints.current!,
    });
    return () => engine.detach();
  }, []);

  // the two panels around the area (Lightshot's layout), measured after each render
  useLayoutEffect(() => {
    if (!ui.sel || !column.current || !row.current) return;
    const area = engine.screenOf(ui.sel).work;
    const p = placeBars(ui.sel, { w: row.current.offsetWidth, h: row.current.offsetHeight }, { w: column.current.offsetWidth, h: column.current.offsetHeight }, area);
    row.current.style.transform = `translate(${p.row.x}px, ${p.row.y}px)`;
    column.current.style.transform = `translate(${p.col.x}px, ${p.col.y}px)`;
  });

  /** After 400 ms: beside the column, under the row (above it at the screen's bottom). */
  const showTip = (el: HTMLElement, text: string, keys: string): void => {
    window.clearTimeout(tipTimer.current);
    tipTimer.current = window.setTimeout(() => {
      const r = el.getBoundingClientRect();
      const beside = column.current?.contains(el) ?? false;
      const area = engine.screenOf({ x: r.left, y: r.top, w: r.width, h: r.height }).work;
      setTip({ text, keys, x: beside ? r.right : r.left + r.width / 2, y: beside ? r.top + r.height / 2 : r.bottom, beside, area });
    }, 400);
  };
  const hideTip = (): void => {
    window.clearTimeout(tipTimer.current);
    setTip(null);
  };

  const editing = ui.phase === "edit" && ui.sel !== null;
  const btn = (icon: string, title: string, keys: string, run: () => void, on = false): ReactNode => (
    <PanelButton key={title} icon={icon} title={title} on={on} onClick={() => (hideTip(), run())} onEnter={(el) => showTip(el, title, keys)} onLeave={hideTip} />
  );

  return (
    <div className="fixed inset-0 overflow-hidden bg-ink0 text-paper">
      {/* the picture once, then plain blocks moved over it: nothing full-screen is redrawn on a move */}
      <img ref={frame} alt="" draggable={false} className="pointer-events-none fixed top-0 left-0 block max-w-none select-none" />
      <div ref={veil} className="pointer-events-none fixed inset-0 [&>i]:absolute [&>i]:top-0 [&>i]:left-0 [&>i]:block [&>i]:h-px [&>i]:w-px [&>i]:origin-top-left [&>i]:bg-black/55">
        <i />
        <i />
        <i />
        <i />
      </div>
      <canvas ref={canvas} className="pointer-events-none fixed top-0 left-0 hidden" />
      <div ref={box} className="pointer-events-none fixed inset-0 hidden [&>i]:absolute [&>i]:top-0 [&>i]:left-0 [&>i]:block">
        <i className="shadow-[inset_0_0_0_1.5px_#ede8e1]" />
        {Array.from({ length: 8 }, (_, i) => (
          <i key={i} className="bg-paper" />
        ))}
      </div>
      <div ref={hover} className="pointer-events-none fixed top-0 left-0 hidden shadow-[inset_0_0_0_2px_#ede8e1]" />
      <div ref={surface} className="fixed inset-0" />

      {/* «640 × 380» */}
      <div
        ref={chip}
        className="pointer-events-none fixed flex h-[26px] items-center gap-1.5 rounded-lg bg-ink0 px-2.5 opacity-0 [&_b]:font-mono [&_b]:text-[12px] [&_b]:font-normal [&_b]:tracking-[0.04em] [&_i]:text-[12px] [&_i]:text-ash [&_i]:not-italic"
      />

      {/* the magnifier */}
      <div ref={loupe} className="pointer-events-none fixed top-0 left-0 z-[2] h-[168px] w-[132px] rounded-xl border border-l1 bg-ink0 p-1.5 opacity-0 shadow-panel">
        <canvas ref={loupeCanvas} className="block h-[120px] w-[120px] rounded-lg [image-rendering:pixelated]" />
        <div ref={loupeInfo} className="flex flex-col gap-[3px] px-0.5 pt-[7px]" />
      </div>

      {/* the hints while choosing */}
      <div ref={hints} className="pointer-events-none fixed bottom-[120px] left-1/2 flex h-12 -translate-x-1/2 items-center gap-6 rounded-[14px] border border-l1 bg-ink0 px-4 opacity-0 shadow-panel transition-opacity duration-150">
        <MouseHint label={t("hintDrag")} />
        <MouseHint label={t("hintClick")} />
        {[
          ["F", t("hintScreen")],
          ...(ui.multi ? [["SHIFT+F", t("hintAll")]] : []),
          ["C", t("hintColor")],
          ["ESC", t("hintCancel")],
        ].map(([k, w]) => (
          <span key={k} className="flex items-center gap-2 text-[11px] tracking-[0.08em] whitespace-nowrap text-ash uppercase">
            <Kc label={k} />
            {w}
          </span>
        ))}
      </div>

      {editing ? (
        <>
          {/* the column right of the area: the tools, «Undo», twelve colours in two columns */}
          <div ref={column} className="fixed top-0 left-0 flex w-[52px] flex-col items-center gap-1 rounded-[14px] border border-l1 bg-ink0 py-2 shadow-panel">
            {TOOLS.map((tl) => btn(tl.icon, t(tl.title), tl.key, () => engine.pickTool(ui.tool === tl.id ? null : tl.id), ui.tool === tl.id))}
            {btn("undo", t("undo"), "CTRL+Z", () => engine.undo())}
            <i className="my-1 h-px w-6 flex-none bg-l1" />
            <div className="grid grid-cols-[repeat(2,16px)] gap-x-2.5 gap-y-2 pt-2 pb-1">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={colorName(c, ui.lang)}
                  onClick={(e) => (e.stopPropagation(), engine.pickColor(c))}
                  onMouseEnter={(e) => showTip(e.currentTarget, colorName(c, ui.lang), "")}
                  onMouseLeave={hideTip}
                  className="h-4 w-4 rounded-full p-0 transition-transform duration-150 ease-lux hover:scale-[1.12]"
                  style={{
                    background: c,
                    boxShadow: [c === "#0B0B0B" ? "inset 0 0 0 1px var(--color-l2)" : "inset 0 0 0 1px rgba(237, 232, 225, 0.2)", ui.color === c ? "0 0 0 2px var(--color-ink0), 0 0 0 3.5px var(--color-paper)" : ""]
                      .filter(Boolean)
                      .join(", "),
                  }}
                />
              ))}
            </div>
          </div>

          {/* the row under the area: what happens to the picture */}
          <div ref={row} className="fixed top-0 left-0 flex h-[52px] items-center gap-1 rounded-[14px] border border-l1 bg-ink0 px-2 shadow-panel">
            {btn("ocr", t("actOcr"), "T", () => void engine.act("ocr"))}
            {btn("pin", t("actPin"), "P", () => void engine.act("pin"))}
            {btn("save", t("actSave"), t("actSaveKeys"), () => void engine.act("save"))}
            <i className="mx-1 h-6 w-px flex-none bg-l1" />
            <button
              type="button"
              onClick={() => (hideTip(), void engine.act("copy"))}
              onMouseEnter={(e) => showTip(e.currentTarget, t("actCopy"), "ENTER")}
              onMouseLeave={hideTip}
              className="flex h-9 w-32 flex-none items-center justify-center gap-2 rounded-[10px] bg-paper text-[13px] font-medium text-ink0 transition-transform duration-150 ease-lux hover:scale-[1.018] active:scale-[0.965]"
            >
              <Icon name="copy" />
              <span>{t("actCopy")}</span>
            </button>
            <PanelButton icon="x" title={t("close")} narrow onClick={() => void engine.cancel()} onEnter={(el) => showTip(el, t("close"), "ESC")} onLeave={hideTip} />
          </div>
        </>
      ) : null}

      {tip ? <Tooltip tip={tip} column={column.current} /> : null}
      {ui.toast ? <ToastView toast={ui.toast} area={engine.toastScreen().work} /> : null}
      {ui.textPop !== null && ui.sel ? <TextPop text={ui.textPop} anchor={ui.sel} area={engine.screenOf(ui.sel).work} /> : null}
      {ui.typing ? <Typing at={ui.typing} /> : null}
    </div>
  );
}

function PanelButton(props: { icon: string; title: string; on?: boolean; narrow?: boolean; onClick: () => void; onEnter: (el: HTMLElement) => void; onLeave: () => void }) {
  const { icon, title, on = false, narrow = false, onClick, onEnter, onLeave } = props;
  return (
    <button
      type="button"
      aria-label={title}
      onClick={(e) => (e.stopPropagation(), onClick())}
      onMouseEnter={(e) => onEnter(e.currentTarget)}
      onMouseLeave={onLeave}
      className={`grid h-9 flex-none place-items-center rounded-[10px] transition-[background,color,transform] duration-150 ease-lux hover:scale-[1.018] hover:text-paper active:scale-[0.965] ${narrow ? "ml-1 w-7" : "w-9"} ${on ? "bg-ink3 text-paper" : "text-ash"}`}
    >
      <Icon name={icon} />
    </button>
  );
}

/** ink1, r8, l2, 28 high: the name and its keys (mono, ash). */
function Tooltip({ tip, column }: { tip: NonNullable<Tip>; column: HTMLElement | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const a = tip.area;
    let x: number;
    let y: number;
    if (column && tip.beside) {
      // beside the column: to its right, or to its left at the monitor's edge
      const col = column.getBoundingClientRect();
      x = col.right + 8 + w > a.x + a.w - 4 ? col.left - 8 - w : col.right + 8;
      y = tip.y - h / 2;
    } else {
      x = tip.x - w / 2;
      y = tip.y + 6 + h > a.y + a.h - 4 ? tip.y - 36 - 6 - h : tip.y + 6;
    }
    const p = fit(x, y, w, h, a, 4);
    el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    el.style.opacity = "1";
  });
  return (
    <div ref={ref} className="pointer-events-none fixed top-0 left-0 flex h-7 items-center gap-2 rounded-lg border border-l2 bg-ink1 px-2.5 text-[12px] whitespace-nowrap opacity-0">
      <span>{tip.text}</span>
      {tip.keys ? <kbd className="font-mono text-[10px] tracking-[0.04em] text-ash">{tip.keys}</kbd> : null}
    </div>
  );
}

/** Bottom centre of the monitor's work area, 40 from its edge, 340 × 58: an icon, a title, a line, an action on the right. */
function ToastView({ toast, area }: { toast: Toast; area: Box }) {
  const err = toast.kind === "err";
  return (
    <div
      key={toast.id}
      className="fixed h-[58px] w-[340px] -translate-x-1/2 animate-[toast-in_220ms_var(--ease-lux)] rounded-[14px] border border-l1 bg-ink0 shadow-panel"
      style={{ left: area.x + area.w / 2, bottom: innerHeight - area.y - area.h + 40 }}
    >
      <span className={`absolute left-[17px] ${err ? "top-4" : "top-[17px]"} text-paper`}>
        {err ? (
          <i className="grid h-3.5 w-3.5 place-items-center rounded-full border-[1.4px] border-signal text-[9px] leading-none font-bold text-signal not-italic">!</i>
        ) : (
          <Icon name={toast.icon} />
        )}
      </span>
      <span className="absolute top-3 right-3.5 left-[41px] flex flex-col gap-1">
        <b className={`pr-[90px] text-[13px] leading-4 font-medium whitespace-nowrap ${err ? "text-signal" : ""}`}>{toast.title}</b>
        <span className="truncate text-[12px] leading-[14px] text-ash">
          {toast.em ? <em className="font-mono text-[11px] not-italic">{toast.em} </em> : null}
          {toast.line}
        </span>
      </span>
      {toast.action ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            engine.hideToast();
            toast.action!.run();
          }}
          className={`absolute top-[13px] p-0 text-[12px] leading-4 ${err ? "right-[34px] text-paper" : "right-3.5 text-ash hover:text-paper"}`}
        >
          {toast.action.label}
        </button>
      ) : null}
      {err ? (
        <button type="button" aria-label={t("close")} onClick={(e) => (e.stopPropagation(), engine.hideToast())} className="absolute top-[13px] right-2.5 grid h-4 w-4 place-items-center text-ash hover:text-paper">
          <Icon name="x" />
        </button>
      ) : null}
    </div>
  );
}

/** «Show»: the recognised text by the area's bottom-right corner, with «Copy», on the area's monitor. */
function TextPop({ text, anchor, area }: { text: string; anchor: Box; area: Box }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = 360;
    const h = el.offsetHeight;
    const bottom = Math.min(anchor.y + anchor.h, area.y + area.h);
    let y = bottom + 72;
    if (y + h > area.y + area.h - 8) y = bottom - h - 76;
    const p = fit(Math.min(anchor.x + anchor.w, area.x + area.w) - w, y, w, h, area);
    el.style.transform = `translate(${p.x}px, ${p.y}px)`;
  });
  return (
    <div ref={ref} className="fixed top-0 left-0 flex w-[360px] flex-col gap-3 rounded-[14px] border border-l1 bg-ink0 p-3.5 shadow-panel">
      <div className="max-h-[220px] overflow-y-auto text-[13px] leading-[19px] whitespace-pre-wrap select-text [scrollbar-color:var(--color-l1)_transparent] [scrollbar-width:thin]">{text}</div>
      <button
        type="button"
        onClick={(e) => (e.stopPropagation(), engine.copyText(text))}
        className="flex h-9 w-32 items-center justify-center gap-2 self-end rounded-[10px] bg-paper text-[13px] font-medium text-ink0 transition-transform duration-150 ease-lux hover:scale-[1.018]"
      >
        <Icon name="copy" />
        <span>{t("actCopy")}</span>
      </button>
    </div>
  );
}

/** The text being typed on the picture: SemiBold 20 in the colour; Enter keeps it, Esc drops it. */
function Typing({ at }: { at: { x: number; y: number; color: string } }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  // focused before the browser paints: typing can start at once
  useLayoutEffect(() => ref.current?.focus(), []);
  const finish = (value: string): void => {
    if (done.current) return;
    done.current = true;
    engine.commitText(value);
  };
  return (
    <textarea
      ref={ref}
      rows={1}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          finish(e.currentTarget.value);
        } else if (e.key === "Escape") {
          finish("");
        }
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
      className="fixed m-0 min-w-10 resize-none overflow-hidden border-0 bg-transparent p-0 text-[20px] leading-6 font-semibold outline-1 outline-paper/50 outline-dashed [field-sizing:content]"
      style={{ left: at.x, top: at.y, color: at.color }}
    />
  );
}

