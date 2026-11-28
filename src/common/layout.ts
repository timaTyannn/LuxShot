/**
 * The overlay's geometry without the DOM, so it can be tested: the selection's rectangle and where its
 * two panels stand (Lightshot's layout: the tools in a column right of the area, the actions in a row
 * under it).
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

/** 8 px from the screen's edges, 10 from the area, 14 inside it. */
const EDGE = 8;
const GAP = 10;
const INSIDE = 14;

/**
 * The row: under the area by its right edge; else above it; else inside its bottom. The column: right of
 * the area, its bottom level with the area's; else left of it; else inside. If the two would overlap, the
 * column steps up above the row, and if there is no room above, it stands beside the row.
 */
export function placeBars(sel: Box, row: Size, col: Size, view: Size): { row: { x: number; y: number }; col: { x: number; y: number } } {
  const x = clamp(sel.x + sel.w - row.w, EDGE, view.w - row.w - EDGE);
  let y = sel.y + sel.h + GAP;
  if (y + row.h > view.h - EDGE) y = sel.y - row.h - GAP;
  if (y < EDGE) y = sel.y + sel.h - row.h - INSIDE;
  let cx = sel.x + sel.w + GAP;
  if (cx + col.w > view.w - EDGE) cx = sel.x - col.w - GAP;
  if (cx < EDGE) cx = sel.x + sel.w - col.w - INSIDE;
  let cy = clamp(sel.y + sel.h - col.h, EDGE, view.h - col.h - EDGE);
  const overlaps = (): boolean => cx < x + row.w && cx + col.w > x && cy < y + row.h && cy + col.h > y;
  if (overlaps()) cy = clamp(y - col.h - GAP, EDGE, view.h - col.h - EDGE);
  // no room above the row either (a small area at the top): the column stands beside the row
  if (overlaps()) cx = x + row.w + GAP + col.w <= view.w - EDGE ? x + row.w + GAP : x - col.w - GAP;
  return { row: { x, y }, col: { x: cx, y: cy } };
}
