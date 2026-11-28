/**
 * The screenshot overlay's interface (React + Tailwind) over the engine (engine.ts): the canvas, the
 * magnifier, the size chip and the hints are elements the engine paints on every mouse move; the tool
 * column, the action row, the tooltips, the toasts, the recognised text and the text being typed are
 * React, fed by the engine's slow state. Panels r14, buttons r10, chips r8, shadow 0 8 20 black 50 %.
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { t, type Key } from "../common/i18n.ts";
import { COLORS, colorName } from "../common/palette.ts";
import { placeBars } from "../common/layout.ts";
import { Icon, Kc, MouseHint } from "../common/ui.tsx";
import { Engine, type Tool, type Toast } from "./engine.ts";

const engine = new Engine();

const TOOLS: Array<{ id: Tool; icon: string; title: Key; key: string }> = [
  { id: "arrow", icon: "arrow", title: "toolArrow", key: "1" },
  { id: "rect", icon: "rect", title: "toolRect", key: "2" },
  { id: "marker", icon: "marker", title: "toolMarker", key: "3" },
  { id: "text", icon: "text", title: "toolText", key: "4" },
  { id: "blur", icon: "blur", title: "toolBlur", key: "5" },
  { id: "step", icon: "step", title: "toolStep", key: "6" },
];

/** A tooltip: beside the column, or under the row. */
type Tip = { text: string; keys: string; x: number; y: number; beside: boolean } | null;

export function Overlay() {
  const ui = useSyncExternalStore(engine.subscribe, engine.snapshot);
  const canvas = useRef<HTMLCanvasElement>(null);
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
    engine.attach({ canvas: canvas.current!, chip: chip.current!, loupe: loupe.current!, loupeCanvas: loupeCanvas.current!, loupeInfo: loupeInfo.current!, hints: hints.current! });
    return () => engine.detach();
  }, []);

  // the two panels around the area (Lightshot's layout), measured after each render
  useLayoutEffect(() => {
    if (!ui.sel || !column.current || !row.current) return;
    const p = placeBars(ui.sel, { w: row.current.offsetWidth, h: row.current.offsetHeight }, { w: column.current.offsetWidth, h: column.current.offsetHeight }, { w: innerWidth, h: innerHeight });
    row.current.style.transform = `translate(${p.row.x}px, ${p.row.y}px)`;
    column.current.style.transform = `translate(${p.col.x}px, ${p.col.y}px)`;
  });

  /** After 400 ms: beside the column, under the row (above it at the screen's bottom). */
  const showTip = (el: HTMLElement, text: string, keys: string): void => {
    window.clearTimeout(tipTimer.current);
    tipTimer.current = window.setTimeout(() => {
      const r = el.getBoundingClientRect();
      const beside = column.current?.contains(el) ?? false;
      setTip({ text, keys, x: beside ? r.right : r.left + r.width / 2, y: beside ? r.top + r.height / 2 : r.bottom, beside });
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
      <canvas ref={canvas} className="fixed inset-0 block" />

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
      <div ref={hints} className="pointer-events-none fixed bottom-[120px] left-1/2 flex h-12 -translate-x-1/2 items-center gap-[22px] rounded-[14px] border border-l1 bg-ink0 px-[18px] opacity-0 shadow-panel transition-opacity duration-150">
        <MouseHint label={t("hintDrag")} />
        <MouseHint label={t("hintClick")} />
        {[
          ["F", t("hintScreen")],
          ...(ui.multi ? [["SHIFT+F", t("hintAll")]] : []),
          ["C", t("hintColor")],
          ["ESC", t("hintCancel")],
        ].map(([k, w]) => (
          <span key={k} className="flex items-center gap-2 text-[11px] font-medium tracking-[0.08em] whitespace-nowrap text-ash uppercase">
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
      {ui.toast ? <ToastView toast={ui.toast} /> : null}
      {ui.textPop !== null && ui.sel ? <TextPop text={ui.textPop} anchor={ui.sel} /> : null}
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
    let x: number;
    let y: number;
    if (column && tip.beside) {
      // beside the column: to its right, or to its left at the screen's edge
      const col = column.getBoundingClientRect();
      x = col.right + 8 + w > innerWidth - 4 ? col.left - 8 - w : col.right + 8;
      y = tip.y - h / 2;
    } else {
      x = Math.min(Math.max(tip.x - w / 2, 4), innerWidth - w - 4);
      y = tip.y + 6 + h > innerHeight - 4 ? tip.y - 36 - 6 - h : tip.y + 6;
    }
    el.style.transform = `translate(${x}px, ${y}px)`;
    el.style.opacity = "1";
  });
  return (
    <div ref={ref} className="pointer-events-none fixed top-0 left-0 flex h-7 items-center gap-2 rounded-lg border border-l2 bg-ink1 px-2.5 text-[12px] whitespace-nowrap opacity-0">
      <span>{tip.text}</span>
      {tip.keys ? <kbd className="font-mono text-[10px] tracking-[0.04em] text-ash">{tip.keys}</kbd> : null}
    </div>
  );
}

/** Bottom centre, 40 from the edge, 340 × 58: an icon, a title, a line, an action on the right. */
function ToastView({ toast }: { toast: Toast }) {
  const err = toast.kind === "err";
  return (
    <div key={toast.id} className="fixed bottom-10 left-1/2 h-[58px] w-[340px] -translate-x-1/2 animate-[toast-in_220ms_var(--ease-lux)] rounded-[14px] border border-l1 bg-ink0 shadow-panel">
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

/** «Show»: the recognised text by the area's bottom-right corner, with «Copy». */
function TextPop({ text, anchor }: { text: string; anchor: { x: number; y: number; w: number; h: number } }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = 360;
    const h = el.offsetHeight;
    const x = Math.min(Math.max(anchor.x + anchor.w - w, 8), innerWidth - w - 8);
    let y = anchor.y + anchor.h + 72;
    if (y + h > innerHeight - 8) y = Math.min(Math.max(anchor.y + anchor.h - h - 76, 8), innerHeight - h - 8);
    el.style.transform = `translate(${x}px, ${y}px)`;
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

