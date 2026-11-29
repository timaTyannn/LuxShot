/**
 * The overlay's geometry without the DOM, so it can be tested: the selection's rectangle, which monitor
 * a thing belongs to, and where the two panels stand (Lightshot's layout: the tools in a column right of
 * the area, the actions in a row under it).
 */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Size {
  w: number;
  h: number;
}

export const clamp = (v: number, a: number, b: number): number => Math.min(Math.max(v, a), b);

/** Two corners in any order → a box inside the screen. */
export function norm(x0: number, y0: number, x1: number, y1: number, view: Size): Box {
  const l = clamp(Math.min(x0, x1), 0, view.w);
  const t = clamp(Math.min(y0, y1), 0, view.h);
  const r = clamp(Math.max(x0, x1), 0, view.w);
  const b = clamp(Math.max(y0, y1), 0, view.h);
  return { x: l, y: t, w: r - l, h: b - t };
}

/** A monitor in the overlay's CSS px: all of it, and its work area (without the taskbar). */
export interface Screen {
  mon: Box;
  work: Box;
}

const overlap = (a: Box, b: Box): number => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** How far a point is from a box (0 inside it). */
const away = (b: Box, x: number, y: number): number => Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h));

/** The monitor under a point; off every monitor (a dead corner of the frame), the nearest one. */
export function screenAt(x: number, y: number, screens: Screen[], view: Size): Screen {
  let best: Screen | null = null;
  for (const s of screens) if (!best || away(s.mon, x, y) < away(best.mon, x, y)) best = s;
  return best ?? whole(view);
}

/** The monitor that holds most of `box`: an area across the seam belongs to the side with more of it. */
export function screenOf(box: Box, screens: Screen[], view: Size): Screen {
  let best: Screen | null = null;
  let most = 0;
  for (const s of screens) {
    const a = overlap(box, s.mon);
    if (a > most) [best, most] = [s, a];
  }
  return best ?? screenAt(box.x + box.w / 2, box.y + box.h / 2, screens, view);
}

const whole = (view: Size): Screen => ({ mon: { x: 0, y: 0, w: view.w, h: view.h }, work: { x: 0, y: 0, w: view.w, h: view.h } });

/** A `w × h` box at `x, y` moved inside `area`, `edge` px from its sides. */
export function fit(x: number, y: number, w: number, h: number, area: Box, edge = 8): { x: number; y: number } {
  return { x: clamp(x, area.x + edge, area.x + area.w - w - edge), y: clamp(y, area.y + edge, area.y + area.h - h - edge) };
}

/** 8 px from the screen's edges, 10 from the area, 14 inside it. */
const EDGE = 8;
const GAP = 10;
const INSIDE = 14;

/**
 * The two panels, always whole on one screen (`area`: the work area of the selection's monitor, never a
 * neighbour and never the empty corners between monitors). The row: under the area by its right edge;
 * else above it; else inside its bottom. The column: right of the area, its bottom level with the area's;
 * else left of it; else inside. If the two would overlap, the column steps up above the row, and if there
 * is no room above, it stands beside the row. An area that crosses onto another monitor is measured by
 * its part on this one.
 */
export function placeBars(sel: Box, row: Size, col: Size, area: Box): { row: { x: number; y: number }; col: { x: number; y: number } } {
  const [L, T, R, B] = [area.x + EDGE, area.y + EDGE, area.x + area.w - EDGE, area.y + area.h - EDGE];
  const l = clamp(sel.x, area.x, area.x + area.w);
  const t = clamp(sel.y, area.y, area.y + area.h);
  const s = { x: l, y: t, w: clamp(sel.x + sel.w, area.x, area.x + area.w) - l, h: clamp(sel.y + sel.h, area.y, area.y + area.h) - t };
  const x = clamp(s.x + s.w - row.w, L, R - row.w);
  let y = s.y + s.h + GAP;
  if (y + row.h > B) y = s.y - row.h - GAP;
  if (y < T) y = s.y + s.h - row.h - INSIDE;
  y = clamp(y, T, B - row.h);
  let cx = s.x + s.w + GAP;
  if (cx + col.w > R) cx = s.x - col.w - GAP;
  if (cx < L) cx = s.x + s.w - col.w - INSIDE;
  cx = clamp(cx, L, R - col.w);
  let cy = clamp(s.y + s.h - col.h, T, B - col.h);
  const overlaps = (): boolean => cx < x + row.w && cx + col.w > x && cy < y + row.h && cy + col.h > y;
  if (overlaps()) cy = clamp(y - col.h - GAP, T, B - col.h);
  // no room above the row either (a small area at the top): the column stands beside the row
  if (overlaps()) cx = clamp(x + row.w + GAP + col.w <= R ? x + row.w + GAP : x - col.w - GAP, L, R - col.w);
  return { row: { x, y }, col: { x: cx, y: cy } };
}
