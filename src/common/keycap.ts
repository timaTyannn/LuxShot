/**
 * LUX/Button keys as HTML (styles: keycap.css). Arrows «← → ↑ ↓» are drawn as the hub draws them: a
 * chevron 6 × 3.5, 1.4 px, on a key of its own.
 */
const ARROW: Record<string, [number, number, string]> = {
  "↑": [6, 3.5, "M0 3.5L3 0L6 3.5"],
  "↓": [6, 3.5, "M0 0L3 3.5L6 0"],
  "←": [3.5, 6, "M3.5 0L0 3L3.5 6"],
  "→": [3.5, 6, "M0 0L3.5 3L0 6"],
};
const chevron = ([w, h, d]: [number, number, string]): string => `<svg width="${w + 1.4}" height="${h + 1.4}" viewBox="-0.7 -0.7 ${w + 1.4} ${h + 1.4}" aria-hidden="true"><path d="${d}"/></svg>`;

const esc = (s: string): string => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** One keycap: `label` is its caption («ENTER», «CTRL+ALT+S», «↑», «↑ ↓»). */
export function kc(label: string, variant = ""): string {
  const parts = label.split(" ").filter(Boolean);
  // arrows are drawn, 4 px apart; any other caption stays text as it is
  const inner = parts.some((p) => ARROW[p])
    ? parts.map((p) => (ARROW[p] ? chevron(ARROW[p]) : `<span>${esc(p)}</span>`)).join("")
    : esc(label);
  const name = label.replace(/↑/g, "up").replace(/↓/g, "down").replace(/←/g, "left").replace(/→/g, "right");
  return `<kbd class="kc${variant ? ` ${variant}` : ""}" aria-label="${esc(name)}">${inner}</kbd>`;
}

/** Keys and a caps label after them (LUX/Button). */
export function keyButton(keys: string[], label: string): string {
  return `<span class="btn-key">${keys.map((k) => kc(k)).join("")}<span>${esc(label)}</span></span>`;
}
