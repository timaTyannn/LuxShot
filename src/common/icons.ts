/**
 * Icons, drawn 1 : 1 as in Lux's design system: the mark-up panel's icons are the vectors of Figma frame
 * И-05 (node 646:12822, «панель разметки»), each at its own size (8…13 px) with a 1.4 px line, round caps
 * and joins (1.6 for «Copy»); the capture modes' glyphs and the arrow keycaps are the hub's («Инструменты →
 * Скриншот»). `currentColor`, so CSS colours them. Never scaled: a 1.4 px line stays crisp.
 */
type Icon = { w: number; h: number; d: string; sw?: number; fill?: string; dash?: string };

const I: Record<string, Icon> = {
  // the mark-up tools (И-05)
  arrow: { w: 10, h: 10, d: "M3 0H10V7M0 10L10 0" },
  rect: { w: 11, h: 9, d: "M0 0H11V9H0Z" },
  marker: { w: 11, h: 12.5, d: "M6.5 0L10.5 4L4 10.5H0V6.5L6.5 0ZM0 12.5H11" },
  text: { w: 10, h: 10, d: "M3 10H7M0 0H10M5 0V10" },
  blur: { w: 12, h: 12, d: "M0 0H4V4H0ZM8 0H12V4H8ZM4 4H8V8H4ZM0 8H4V12H0ZM8 8H12V12H8Z" },
  step: { w: 13, h: 13, d: "M6.5 0C10.1 0 13 2.9 13 6.5 13 10.1 10.1 13 6.5 13 2.9 13 0 10.1 0 6.5 0 2.9 2.9 0 6.5 0ZM5.5 4L7 3V10" },
  undo: { w: 11, h: 10, d: "M0.5 3.5C1.6 1.4 3.6 0 6 0 9 0 11 2.2 11 5 11 7.8 8.8 10 6 10 4.2 10 2.6 9.1 1.7 7.7M0 0V4H4" },
  // the actions (И-05)
  ocr: { w: 12, h: 12, d: "M6 4V9M0 3V0H3M9 0H12V3M12 9V12H9M3 12H0V9M3 4H9" },
  pin: { w: 8, h: 12, d: "M2 0H6L5.5 4.5L8 7H0L2.5 4.5L2 0ZM4 7V12" },
  folder: { w: 13, h: 10.5, d: "M0 0H4.5L6 1.5H13V10.5H0Z" },
  save: { w: 12, h: 12, d: "M0 10V12H12V10M6 0V8M6 8L2.5 4.5M6 8L9.5 4.5" },
  copy: { w: 10, h: 12, d: "M2 3H10V12H2ZM0 9V0H7", sw: 1.6 },
  x: { w: 8, h: 8, d: "M8 0L0 8M0 0L8 8" },
  // the window's own buttons (as the hub's header: thin, 10 px)
  minus: { w: 10, h: 1, d: "M0 0.5H10", sw: 1.2 },
  close: { w: 10, h: 10, d: "M0 0L10 10M10 0L0 10", sw: 1.2 },
  // the capture modes, 24 across (the hub's «Скриншот» screen): a dashed area, a window, the whole
  // screen, «T» in corner brackets
  modeArea: { w: 26, h: 22, d: "M2 2H24V18H2Z", dash: "3 2.5" },
  modeWindow: { w: 26, h: 22, d: "M2 2H24V18H2Z", fill: "M2 2H24V6H2Z" },
  modeScreen: { w: 26, h: 22, d: "M1 1H25V16H1ZM8 20H18M13 16V20" },
  modeOcr: { w: 26, h: 22, d: "M10 1H2V9M16 1H24V9M10 19H2V11M16 19H24V11M8 6H18M13 6V15", sw: 1.5 },
};

/** Inline SVG of an icon at its own size (the line's half-width of room around it). */
export function icon(name: string, cls = ""): string {
  const i = I[name];
  if (!i) return "";
  const sw = i.sw ?? 1.4;
  const pad = sw / 2;
  const w = +(i.w + sw).toFixed(2);
  const h = +(i.h + sw).toFixed(2);
  const dash = i.dash ? ` stroke-dasharray="${i.dash}" stroke-linecap="butt"` : ` stroke-linecap="round"`;
  const fill = i.fill ? `<path d="${i.fill}" fill="currentColor"/>` : "";
  return `<svg class="ico ${cls}" width="${w}" height="${h}" viewBox="${-pad} ${-pad} ${w} ${h}" aria-hidden="true"><path d="${i.d}" fill="none" stroke="currentColor" stroke-width="${sw}"${dash} stroke-linejoin="round"/>${fill}</svg>`;
}

/** LuxShot's mark: the selection's corners around Lux's spark (as the app icon). */
export function logo(size = 22): string {
  return `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">
<path d="M3 8V3H8M16 3H21V8M21 16V21H16M8 21H3V16" fill="none" stroke="#ede8e1" stroke-width="2.2"/>
<path d="M12 6.5c.3 2.9 2.4 5.1 5.5 5.5-3.1.4-5.2 2.6-5.5 5.5-.3-2.9-2.4-5.1-5.5-5.5 3.1-.4 5.2-2.6 5.5-5.5Z" fill="#e09d69"/></svg>`;
}
