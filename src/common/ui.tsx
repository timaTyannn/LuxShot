/**
 * Shared pieces of LuxShot's interface: icons, the mark, and Lux's LUX/Button keys (styles: theme.css).
 */
import { ICONS, iconBox } from "./icons.ts";

export function Icon({ name, className = "" }: { name: string; className?: string }) {
  const i = ICONS[name];
  const box = iconBox(name);
  if (!i || !box) return null;
  return (
    <svg className={`ico ${className}`} width={box.w} height={box.h} viewBox={`${-box.pad} ${-box.pad} ${box.w} ${box.h}`} aria-hidden="true">
      <path
        d={i.d}
        fill="none"
        stroke="currentColor"
        strokeWidth={box.sw}
        strokeLinecap={i.dash ? "butt" : "round"}
        strokeLinejoin="round"
        strokeDasharray={i.dash}
      />
      {i.fill ? <path d={i.fill} fill="currentColor" /> : null}
    </svg>
  );
}

/** LuxShot's mark: the selection's corners around Lux's spark (as the app icon). */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 8V3H8M16 3H21V8M21 16V21H16M8 21H3V16" fill="none" stroke="#ede8e1" strokeWidth={2.2} />
      <path d="M12 6.5c.3 2.9 2.4 5.1 5.5 5.5-3.1.4-5.2 2.6-5.5 5.5-.3-2.9-2.4-5.1-5.5-5.5 3.1-.4 5.2-2.6 5.5-5.5Z" fill="#e09d69" />
    </svg>
  );
}

/**
 * The mouse (Lux design system NX/Glyph/Mouse, 20 × 24, as the hub draws it): the body's bottom in
 * paper, the two buttons and the wheel; the part to press is paper, the rest ash. The wheel also gets
 * its up and down arrows.
 */
export function Mouse({ part = "left" }: { part?: "left" | "right" | "wheel" }) {
  const paper = "var(--color-paper)";
  const ash = "var(--color-ash)";
  // one button: the right half is the left one mirrored around x = 10
  const button = "M9.5 4V6C8.5 6 8 7 8 8V10C8 11 8.5 12 9.5 12V15C8.05 15 6.87 14.48 5.94 13.81 5.3 13.34 5 12.55 5 11.76V7C5 5.5 7 4 9.5 4Z";
  return (
    <svg className="ico" width={20} height={24} viewBox="0 0 20 24" aria-hidden="true">
      <path d="M5 14C6 15 7.5 16 10 16 12.5 16 14 15 15 14V16C15 18 13 20 10 20 7 20 5 18 5 16Z" fill={paper} />
      <path d={button} fill={part === "left" ? paper : ash} />
      <path d={button} fill={part === "right" ? paper : ash} transform="matrix(-1 0 0 1 20 0)" />
      <rect x={9} y={7} width={2} height={4} rx={1} fill={part === "wheel" ? paper : ash} />
      {part === "wheel" ? <path d="M8 6H12L10 4ZM8 12H12L10 14Z" fill={paper} /> : null}
    </svg>
  );
}

/** A mouse and a caps label after it (the hub's mouse hint). */
export function MouseHint({ part = "left", label }: { part?: "left" | "right" | "wheel"; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.08em] whitespace-nowrap text-ash uppercase">
      <Mouse part={part} />
      {label}
    </span>
  );
}

/** Arrows as the hub draws them: a chevron 6 × 3.5, 1.4 px, on a key of its own. */
const ARROW: Record<string, [number, number, string, string]> = {
  "↑": [6, 3.5, "M0 3.5L3 0L6 3.5", "up"],
  "↓": [6, 3.5, "M0 0L3 3.5L6 0", "down"],
  "←": [3.5, 6, "M3.5 0L0 3L3.5 6", "left"],
  "→": [3.5, 6, "M0 0L3.5 3L0 6", "right"],
};

/** One LUX/Button key: `label` is its caption («ENTER», «CTRL+ALT+S», «↑»). */
export function Kc({ label, variant = "" }: { label: string; variant?: "" | "ink" | "danger" | "ghost" | "listen" }) {
  const arrow = ARROW[label];
  return (
    <kbd className={`kc${variant ? ` ${variant}` : ""}`} aria-label={arrow ? arrow[3] : label}>
      {arrow ? (
        <svg width={arrow[0] + 1.4} height={arrow[1] + 1.4} viewBox={`-0.7 -0.7 ${arrow[0] + 1.4} ${arrow[1] + 1.4}`} aria-hidden="true">
          <path d={arrow[2]} />
        </svg>
      ) : (
        label
      )}
    </kbd>
  );
}

/** Keys and a caps label after them, 8 px away (LUX/Button). */
export function KeyButton({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className="btn-key inline-flex items-center gap-2 text-[11px] tracking-[0.08em] uppercase text-paper">
      {keys.map((k) => (
        <Kc key={k} label={k} />
      ))}
      <span>{label}</span>
    </span>
  );
}
