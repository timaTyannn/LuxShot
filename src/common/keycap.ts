/**
 * LUX/Button keys as HTML (styles: keycap.css). Arrows «← → ↑ ↓» become drawn vectors, 4 px apart.
 */
const ARROW: Record<string, string> = {
  "↑": "M4 8V0M1 3L4 0 7 3",
  "↓": "M4 0V8M1 5L4 8 7 5",
  "←": "M8 4H0M3 1L0 4 3 7",
  "→": "M0 4H8M5 1L8 4 5 7",
};

const esc = (s: string): string => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** One keycap: `label` is its caption («ENTER», «CTRL+ALT+S», «↑», «↑ ↓»). */
export function kc(label: string, variant = ""): string {
  const parts = label.split(" ").filter(Boolean);
  // arrows are drawn, 4 px apart; any other caption stays text as it is
  const inner = parts.some((p) => ARROW[p])
    ? parts.map((p) => (ARROW[p] ? `<svg viewBox="0 0 8 8" aria-hidden="true"><path d="${ARROW[p]}"/></svg>` : `<span>${esc(p)}</span>`)).join("")
    : esc(label);
  const name = label.replace(/↑/g, "up").replace(/↓/g, "down").replace(/←/g, "left").replace(/→/g, "right");
  return `<kbd class="kc${variant ? ` ${variant}` : ""}" aria-label="${esc(name)}">${inner}</kbd>`;
}

/** Keys and a caps label after them (LUX/Button). */
export function keyButton(keys: string[], label: string): string {
  return `<span class="btn-key">${keys.map((k) => kc(k)).join("")}<span>${esc(label)}</span></span>`;
}
