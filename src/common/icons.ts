/**
 * Icons, drawn 1 : 1 as in Lux's design system: the mark-up panel's icons are the vectors of Figma frame
 * И-05 (node 646:12822, «панель разметки»), each at its own size (8…13 px) with a 1.4 px line, round caps
 * and joins (1.6 for «Copy»); the capture modes' glyphs and the arrow keycaps are the hub's («Инструменты →
 * Скриншот»). Drawn by `<Icon>` (ui.tsx) in `currentColor`, never scaled: a 1.4 px line stays crisp.
 */
export type IconData = { w: number; h: number; d: string; sw?: number; fill?: string; dash?: string };

export const ICONS: Record<string, IconData> = {
  // the mark-up tools (И-05)
  arrow: { w: 10, h: 10, d: "M3 0H10V7M0 10L10 0" },
  rect: { w: 11, h: 9, d: "M0 0H11V9H0Z" },
  marker: { w: 11, h: 12.5, d: "M6.5 0L10.5 4L4 10.5H0V6.5L6.5 0ZM0 12.5H11" },
  // the felt-tip pen (2026-11-29, drawn in the И-05 line: not in the Figma frame yet)
  pen: { w: 11, h: 11, d: "M7.5 0L11 3.5L4 10.5L0 11L0.5 7ZM6 1.5L9.5 5" },
  text: { w: 10, h: 10, d: "M3 10H7M0 0H10M5 0V10" },
  // dots that fade from left to right (the owner's pick, 2026-12-20): filled, no line
  blur: { w: 11.7, h: 12.5, d: "", sw: 0, fill: "M0 1.3a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0ZM0 4.6a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0ZM0 7.9a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0ZM0 11.2a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0 -2.6 0ZM3.6 1.3a1 1 0 1 0 2 0a1 1 0 1 0 -2 0ZM3.6 4.6a1 1 0 1 0 2 0a1 1 0 1 0 -2 0ZM3.6 7.9a1 1 0 1 0 2 0a1 1 0 1 0 -2 0ZM3.6 11.2a1 1 0 1 0 2 0a1 1 0 1 0 -2 0ZM7.15 1.3a0.75 0.75 0 1 0 1.5 0a0.75 0.75 0 1 0 -1.5 0ZM7.15 4.6a0.75 0.75 0 1 0 1.5 0a0.75 0.75 0 1 0 -1.5 0ZM7.15 7.9a0.75 0.75 0 1 0 1.5 0a0.75 0.75 0 1 0 -1.5 0ZM7.15 11.2a0.75 0.75 0 1 0 1.5 0a0.75 0.75 0 1 0 -1.5 0ZM10.7 1.3a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0ZM10.7 4.6a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0ZM10.7 7.9a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0ZM10.7 11.2a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0Z" },
  step: { w: 13, h: 13, d: "M6.5 0C10.1 0 13 2.9 13 6.5 13 10.1 10.1 13 6.5 13 2.9 13 0 10.1 0 6.5 0 2.9 2.9 0 6.5 0ZM5.5 4L7 3V10" },
  undo: { w: 11, h: 10, d: "M0.5 3.5C1.6 1.4 3.6 0 6 0 9 0 11 2.2 11 5 11 7.8 8.8 10 6 10 4.2 10 2.6 9.1 1.7 7.7M0 0V4H4" },
  // the actions (И-05)
  ocr: { w: 12, h: 12, d: "M6 4V9M0 3V0H3M9 0H12V3M12 9V12H9M3 12H0V9M3 4H9" },
  pin: { w: 8, h: 12, d: "M2 0H6L5.5 4.5L8 7H0L2.5 4.5L2 0ZM4 7V12" },
  folder: { w: 13, h: 10.5, d: "M0 0H4.5L6 1.5H13V10.5H0Z" },
  save: { w: 12, h: 12, d: "M0 10V12H12V10M6 0V8M6 8L2.5 4.5M6 8L9.5 4.5" },
  copy: { w: 10, h: 12, d: "M2 3H10V12H2ZM0 9V0H7", sw: 1.6 },
  x: { w: 8, h: 8, d: "M8 0L0 8M0 0L8 8" },
  // a table (the toast after a table was read): a frame, a header line, a column line
  table: { w: 12, h: 10, d: "M0 0H12V10H0ZM0 3.5H12M5 3.5V10" },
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

/** The drawn size of an icon: its own size plus its line, so the line is never cut. */
export function iconBox(name: string): { w: number; h: number; pad: number; sw: number } | null {
  const i = ICONS[name];
  if (!i) return null;
  const sw = i.sw ?? 1.4;
  return { w: +(i.w + sw).toFixed(2), h: +(i.h + sw).toFixed(2), pad: sw / 2, sw };
}
