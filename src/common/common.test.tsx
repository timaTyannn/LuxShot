/**
 * Tests of the pages' logic and shared components (`bun test`; `bun test --coverage` for coverage).
 * No browser: React components are rendered to markup on the server side.
 */
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { getLang, lines, missing, setLang, t, words } from "./i18n.ts";
import { chip, keyName, record, type KeyLike } from "./keys.ts";
import { COLORS, colorName, inkOn } from "./palette.ts";
import { norm, placeBars } from "./layout.ts";
import { ICONS, iconBox } from "./icons.ts";
import { Icon, Kc, KeyButton, Logo, Mouse, MouseHint } from "./ui.tsx";

const press = (code: string, mods: Partial<KeyLike> = {}): KeyLike => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

describe("recording a global key", () => {
  test("combinations", () => {
    expect(record(press("KeyS", { ctrlKey: true, altKey: true }))).toEqual({ kind: "ok", label: "Ctrl+Alt+S" });
    expect(record(press("Digit3", { ctrlKey: true, shiftKey: true }))).toEqual({ kind: "ok", label: "Ctrl+Shift+3" });
    expect(record(press("KeyW", { metaKey: true, shiftKey: true }))).toEqual({ kind: "ok", label: "Shift+Super+W" });
    expect(record(press("Numpad5", { altKey: true }))).toEqual({ kind: "ok", label: "Alt+Num5" });
  });
  test("keys that work alone, and ones that would eat typing", () => {
    expect(record(press("PrintScreen"))).toEqual({ kind: "ok", label: "PrintScreen" });
    expect(record(press("F9"))).toEqual({ kind: "ok", label: "F9" });
    expect(record(press("KeyA"))).toEqual({ kind: "needs-modifier" });
    expect(record(press("KeyA", { shiftKey: true }))).toEqual({ kind: "needs-modifier" });
  });
  test("modifiers alone and unknown keys", () => {
    expect(record(press("ControlLeft", { ctrlKey: true }))).toEqual({ kind: "wait" });
    expect(record(press("IntlBackslash", { ctrlKey: true }))).toEqual({ kind: "unknown" });
    expect(keyName("F25")).toBeNull();
    expect(keyName("ArrowLeft")).toBe("Left");
  });
  test("chips", () => {
    expect(chip("Ctrl+Alt+S")).toBe("CTRL+ALT+S");
    expect(chip("Super+PrintScreen")).toBe("WIN+PRTSC");
  });
});

describe("the palette", () => {
  test("twelve colours, ochre first", () => {
    expect(COLORS.length).toBe(12);
    expect(new Set(COLORS).size).toBe(12);
    expect(COLORS[0]).toBe("#D9C26A");
  });
  test("the step digit: ink on light, paper on dark", () => {
    expect([inkOn("#D9C26A"), inkOn("#EDE8E1"), inkOn("#0B0B0B")]).toEqual([true, true, false]);
  });
  test("names", () => {
    expect([colorName("#a99bd8", "ru"), colorName("#A99BD8", "en"), colorName("#123456", "en")]).toEqual(["Лаванда", "Lavender", "#123456"]);
  });
});

describe("the overlay's geometry (Lightshot's layout)", () => {
  const screen = { w: 1920, h: 1080 };
  const row = { w: 330, h: 52 };
  const col = { w: 52, h: 380 };
  test("an area from two corners, inside the screen", () => {
    expect(norm(500, 400, 100, 50, screen)).toEqual({ x: 100, y: 50, w: 400, h: 350 });
    expect(norm(-20, -20, 3000, 2000, screen)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
  });
  test("a free area: the row under its right edge, the column right of it, bottoms level", () => {
    expect(placeBars({ x: 400, y: 300, w: 600, h: 400 }, row, col, screen)).toEqual({ row: { x: 670, y: 710 }, col: { x: 1010, y: 320 } });
  });
  test("no room: above, to the left, inside", () => {
    expect(placeBars({ x: 400, y: 600, w: 600, h: 440 }, row, col, screen).row).toEqual({ x: 670, y: 538 });
    expect(placeBars({ x: 1500, y: 300, w: 400, h: 400 }, row, col, screen).col.x).toBe(1438);
    const full = placeBars({ x: 0, y: 0, w: 1920, h: 1080 }, row, col, screen);
    expect(full.row).toEqual({ x: 1582, y: 1014 });
    expect(full.col.x).toBe(1854);
    expect(full.col.y + col.h).toBeLessThanOrEqual(full.row.y - 10);
  });
  test.each([
    { x: 0, y: 0, w: 50, h: 50 },
    { x: 1870, y: 1030, w: 50, h: 50 },
    { x: 900, y: 500, w: 10, h: 10 },
    { x: 0, y: 0, w: 1920, h: 1080 },
    { x: 0, y: 1000, w: 1920, h: 80 },
    { x: 1700, y: 0, w: 220, h: 120 },
  ])("the panels stay on screen and apart for %o", (s) => {
    const p = placeBars(s, row, col, screen);
    expect([p.row.x >= 8, p.row.x + row.w <= 1912, p.col.y >= 8, p.col.y + col.h <= 1072]).toEqual([true, true, true, true]);
    const apart = p.col.x >= p.row.x + row.w || p.col.x + col.w <= p.row.x || p.col.y >= p.row.y + row.h || p.col.y + col.h <= p.row.y;
    expect(apart).toBe(true);
  });
});

describe("keys and icons", () => {
  test("a LUX/Button key", () => {
    expect(renderToStaticMarkup(<Kc label="ENTER" />)).toBe('<kbd class="kc" aria-label="ENTER">ENTER</kbd>');
    expect(renderToStaticMarkup(<Kc label="CTRL+ALT+S" variant="danger" />)).toContain('class="kc danger"');
    expect(renderToStaticMarkup(<Kc label="<b>" />)).toContain("&lt;b&gt;");
    expect(renderToStaticMarkup(<Kc label="НЕ ЗАДАНА" variant="ghost" />)).toContain("НЕ ЗАДАНА");
  });
  test("arrows are drawn chevrons, one key each", () => {
    const up = renderToStaticMarkup(<Kc label="↑" />);
    expect(up).toContain("<svg");
    expect(up).toContain("M0 3.5L3 0L6 3.5");
    expect(up).toContain('aria-label="up"');
    for (const a of ["↓", "←", "→"]) expect(renderToStaticMarkup(<Kc label={a} />)).toContain("<svg");
    expect(renderToStaticMarkup(<KeyButton keys={["↑", "↓"]} label="ВЫБРАТЬ" />).match(/class="kc"/g)?.length).toBe(2);
  });
  test("every icon draws 1 : 1 at its own size plus its line", () => {
    for (const name of Object.keys(ICONS)) expect(renderToStaticMarkup(<Icon name={name} />).startsWith("<svg")).toBe(true);
    expect(iconBox("arrow")).toEqual({ w: 11.4, h: 11.4, pad: 0.7, sw: 1.4 });
    expect(iconBox("copy")?.sw).toBe(1.6);
    expect(renderToStaticMarkup(<Icon name="modeArea" />)).toContain("stroke-dasharray");
    expect(renderToStaticMarkup(<Icon name="modeWindow" />)).toContain('fill="currentColor"');
    expect(renderToStaticMarkup(<Icon name="nope" />)).toBe("");
    expect(iconBox("nope")).toBeNull();
  });
  test("the mouse (NX/Glyph/Mouse): the part to press is paper, the rest ash", () => {
    const fills = (part: "left" | "right" | "wheel") => [...renderToStaticMarkup(<Mouse part={part} />).matchAll(/fill="([^"]+)"/g)].map((m) => m[1]);
    const [P, A] = ["var(--color-paper)", "var(--color-ash)"];
    // the body's bottom, the left button, the right button, the wheel
    expect(fills("left")).toEqual([P, P, A, A]);
    expect(fills("right")).toEqual([P, A, P, A]);
    expect(fills("wheel")).toEqual([P, A, A, P, P]);
    expect(renderToStaticMarkup(<Mouse part="wheel" />)).toContain("M8 6H12L10 4Z");
    expect(renderToStaticMarkup(<Mouse />)).toContain('width="20" height="24"');
    const hint = renderToStaticMarkup(<MouseHint label="тяни — область" />);
    expect(hint).toContain("<svg");
    expect(hint).toContain("тяни — область");
  });
  test("the mark", () => {
    const m = renderToStaticMarkup(<Logo size={30} />);
    expect(m).toContain('width="30"');
    expect(m).toContain("#e09d69");
  });
});

describe("words", () => {
  test("both languages everywhere", () => {
    expect(missing()).toEqual([]);
  });
  test("Russian", () => {
    setLang("ru");
    expect(getLang()).toBe("ru");
    expect(t("ocrDone")).toBe("Текст скопирован");
    expect(t("keyDuplicate", "Область")).toBe("Уже стоит на «Область»");
    expect([1, 2, 5, 11, 21, 22, 25].map(lines)).toEqual(["строка", "строки", "строк", "строк", "строка", "строки", "строк"]);
    expect([1, 3, 5].map((n) => words(n, "column"))).toEqual(["столбец", "столбца", "столбцов"]);
    expect([1, 12, 24].map((n) => words(n, "row"))).toEqual(["строка", "строк", "строки"]);
  });
  test("English, and anything else is English", () => {
    setLang("en");
    expect(t("ocrDone")).toBe("Text copied");
    expect([1, 2].map(lines)).toEqual(["line", "lines"]);
    expect([words(1, "row"), words(4, "column")]).toEqual(["row", "columns"]);
    setLang("de");
    expect(getLang()).toBe("en");
    expect(t("close")).toBe("Close");
  });
});
