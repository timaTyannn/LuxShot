/**
 * The small pieces both tabs of the settings window are made of: section labels, boxes, links, the
 * window's buttons, and the tabs in the header (as LuxMorph's, after the hub's LUX/Header).
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../common/i18n.ts";
import { Icon, Kc } from "../common/ui.tsx";
import { TABS, type Tab } from "./tabs.ts";

export function Label({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mb-2.5 text-[10px] font-medium tracking-[0.14em] text-ash ${className}`}>{children}</div>;
}

export function Section({ children, first = false }: { children: ReactNode; first?: boolean }) {
  return <div className={first ? "pb-3.5" : "border-t border-l1 py-3.5"}>{children}</div>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-3">
      <span className="text-[12px] whitespace-nowrap text-ash">{label}</span>
      {children}
    </span>
  );
}

/** A square box: a radio or a checkbox, as the hub's (14, with a 6 square inside when on). */
export function Check({ checked, label, onChange }: { checked: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <label className="group flex h-[26px] cursor-pointer items-center gap-2.5 text-[13px]">
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span
        className={`relative h-3.5 w-3.5 flex-none border peer-focus-visible:outline peer-focus-visible:outline-1 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-paper ${checked ? "border-paper" : "border-l2 group-hover:border-ash"}`}
      >
        {checked ? <span className="absolute inset-[3px] bg-paper" /> : null}
      </span>
      {label}
    </label>
  );
}

export function LinkButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="p-0 text-[12px] whitespace-nowrap text-ash transition-colors hover:text-paper">
      {children}
    </button>
  );
}

/** A row of choices in one frame: the chosen one is paper. */
export function Segments<V extends string>({ value, items, onPick, tall = false }: { value: V; items: ReadonlyArray<readonly [V, string]>; onPick: (v: V) => void; tall?: boolean }) {
  return (
    <div className="flex w-fit border border-l2">
      {items.map(([v, text], i) => (
        <button
          key={v}
          type="button"
          onClick={() => onPick(v)}
          className={`${tall ? "h-7 px-3" : "h-[26px] px-2.5"} text-[12px] whitespace-nowrap ${i ? "border-l border-l2" : ""} ${value === v ? "bg-paper text-ink0" : "text-ash hover:text-paper"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function WinButton({ title, icon, onClick }: { title: string; icon: string; onClick: () => void }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} className="grid h-10 w-11 place-items-center text-ash transition-colors hover:bg-ink2 hover:text-paper">
      <Icon name={icon} />
    </button>
  );
}

/**
 * The tabs as the hub's header (LUX/Header), the same as LuxMorph's: Q, the labels (10 px caps, ash;
 * paper on hover with a line growing under it), the current one on the apricot plate (ink → apricot,
 * 28 high, 12 each side) that slides to the next in 200 ms, E.
 */
export function Tabs({ tab, setTab, lang, dot }: { tab: Tab; setTab: (t: Tab) => void; lang: string; dot?: Tab | null }) {
  const refs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const [plate, setPlate] = useState<{ left: number; width: number } | null>(null);
  const [slide, setSlide] = useState(false);
  useLayoutEffect(() => {
    const measure = (): void => {
      const b = refs.current[tab];
      if (b) setPlate({ left: b.offsetLeft, width: b.offsetWidth });
    };
    measure();
    // the fonts may come a moment later and change the widths
    void document.fonts?.ready.then(measure);
  }, [tab, lang]);
  useEffect(() => {
    // no slide on the first paint, only between tabs
    const id = requestAnimationFrame(() => setSlide(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const label = (id: Tab): string => (id === "capture" ? t("tabCapture") : t("tabSettings"));
  return (
    <nav className="flex h-full items-center">
      <TabKey label="Q" title={label(TABS[0])} onClick={() => setTab(TABS[0])} />
      <div className="relative mx-3 flex items-center">
        {plate ? (
          <span
            aria-hidden="true"
            className={`absolute top-0 h-7 bg-linear-to-b from-ink0/0 to-apricot ${slide ? "transition-[left,width] duration-200 ease-lux" : ""}`}
            style={{ left: plate.left, width: plate.width }}
          />
        ) : null}
        {TABS.map((id) => (
          <button
            key={id}
            ref={(el) => {
              refs.current[id] = el;
            }}
            type="button"
            aria-current={tab === id ? "page" : undefined}
            onClick={() => setTab(id)}
            className={`group relative z-[1] h-7 px-3 text-[10px] font-light tracking-[0.12em] transition-colors duration-150 ${tab === id ? "text-paper" : "text-ash hover:text-paper"}`}
          >
            {label(id)}
            {/* a new version waits: an apricot dot on the tab that has it */}
            {dot === id ? <span aria-hidden="true" className="absolute top-1 right-1 h-1 w-1 rounded-full bg-apricot" /> : null}
            {tab === id ? null : <span aria-hidden="true" className="absolute bottom-0.5 left-3 h-px w-0 bg-ash transition-[width] duration-200 ease-lux group-hover:w-[calc(100%-24px)]" />}
          </button>
        ))}
      </div>
      <TabKey label="E" title={label(TABS[TABS.length - 1])} onClick={() => setTab(TABS[TABS.length - 1])} />
    </nav>
  );
}

/** Q or E beside the tabs: a LUX/Button key alone, the header's full height to click. */
function TabKey({ label, title, onClick }: { label: string; title: string; onClick: () => void }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} className="btn-key flex h-full items-center px-1.5">
      <Kc label={label} />
    </button>
  );
}
