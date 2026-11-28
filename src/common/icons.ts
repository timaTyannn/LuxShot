/**
 * Line icons, 16 × 16, 1.4 px (1.2 / 2 where noted) in `currentColor`, so CSS colours them. Drawn for
 * Lux's shtorka; LuxShot keeps the ones it uses.
 */
type Icon = { d: string; sw?: number; fill?: boolean };

const I: Record<string, Icon> = {
  arrowUpRight: { d: "M4.5 11.5L11.5 4.5M5.5 4.5H11.5V10.5" },
  frame: { d: "M3 3.5H13C13.3 3.5 13.5 3.7 13.5 4V12C13.5 12.3 13.3 12.5 13 12.5H3C2.7 12.5 2.5 12.3 2.5 12V4C2.5 3.7 2.7 3.5 3 3.5Z" },
  marker: { d: "M9.5 2.5L13.5 6.5 7 13H3V9ZM8 4L12 8M2.5 15H13.5" },
  textT: { d: "M3 3.5H13M8 3.5V13M6 13H10" },
  mosaic: { d: "M2 2H6V6H2ZM10 2H14V6H10ZM6 6H10V10H6ZM2 10H6V14H2ZM10 10H14V14H10Z", fill: true },
  step: { d: "M8 1.5C11.6 1.5 14.5 4.4 14.5 8 14.5 11.6 11.6 14.5 8 14.5 4.4 14.5 1.5 11.6 1.5 8 1.5 4.4 4.4 1.5 8 1.5ZM7 6L8.5 5V11" },
  undo: { d: "M3 7.5A5 5 0 1 1 4.5 11.5M3 3.5V7.5H7" },
  ocr: { d: "M2 5V2.5H4.5M11.5 2.5H14V5M14 11V13.5H11.5M4.5 13.5H2V11M5.5 5.5H10.5M8 5.5V11" },
  pin: { d: "M6 1.5H10L9.5 6 12 8.5V10H4V8.5L6.5 6ZM8 10V14.5", sw: 1.2 },
  download: { d: "M8 2V10.5M4.5 7L8 10.5 11.5 7M2.5 13.5H13.5" },
  copy: { d: "M5.5 5.5H13.5V13.5H5.5ZM10.5 5.5V2.5H2.5V10.5H5.5", sw: 1.2 },
  x: { d: "M4 4L12 12M12 4L4 12" },
  minus: { d: "M3 8H13" },
  area: { d: "M2 5.5V2H5.5M10.5 2H14V5.5M14 10.5V14H10.5M5.5 14H2V10.5" },
  window: { d: "M2 3H14V13H2ZM2 6H14" },
  screen: { d: "M1.5 2.5H14.5V11.5H1.5ZM5.5 14.5H10.5M8 11.5V14.5" },
  folder: { d: "M1.5 3H6L7.5 4.5H14.5V13.5H1.5Z" },
  check: { d: "M3 8.5L6.5 12 13 4.5", sw: 1.6 },
  spark: { d: "M8 1c.5 3.6 3 6.5 7 7-4 .5-6.5 3.4-7 7-.5-3.6-3-6.5-7-7 4-.5 6.5-3.4 7-7Z", fill: true },
};

/** Inline SVG markup of an icon (16 × 16 by default; CSS can scale it). */
export function icon(name: string, cls = ""): string {
  const i = I[name];
  if (!i) return "";
  const paint = i.fill
    ? `fill="currentColor"`
    : `fill="none" stroke="currentColor" stroke-width="${i.sw ?? 1.4}" stroke-linecap="round" stroke-linejoin="round"`;
  return `<svg class="ico ${cls}" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="${i.d}" ${paint}/></svg>`;
}

/** LuxShot's mark: the selection's corners around Lux's spark (as the app icon). */
export function logo(size = 22): string {
  return `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">
<path d="M3 8V3H8M16 3H21V8M21 16V21H16M8 21H3V16" fill="none" stroke="#ede8e1" stroke-width="2.2"/>
<path d="M12 6.5c.3 2.9 2.4 5.1 5.5 5.5-3.1.4-5.2 2.6-5.5 5.5-.3-2.9-2.4-5.1-5.5-5.5 3.1-.4 5.2-2.6 5.5-5.5Z" fill="#e09d69"/></svg>`;
}
