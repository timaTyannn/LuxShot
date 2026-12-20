/**
 * Tests of the pages' logic and shared components (`bun test`; `bun test --coverage` for coverage).
 * No browser: React components are rendered to markup on the server side.
 */
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { getLang, lines, missing, setLang, t, words } from "./i18n.ts";
import { chip, keyName, record, type KeyLike } from "./keys.ts";
import { COLORS, colorName, inkOn } from "./palette.ts";
import { norm, placeBars, screenAt, screenOf, type Box } from "./layout.ts";
import { ICONS, iconBox } from "./icons.ts";
import { Icon, Kc, KeyButton, Logo, Mouse, MouseHint } from "./ui.tsx";
import type { Upd, View } from "../settings/api.ts";
import { Tabs } from "../settings/parts.tsx";
import { SettingsTab } from "../settings/SettingsTab.tsx";
import { startTab, tabKey } from "../settings/tabs.ts";
import { BLOCK, FRAME_W, frameBox, frameHandleAt, resizeFrame, toFrame, TOOL_KEYS, toPolyline, wheelBlock, wheelWidth } from "../shot/engine.ts";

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
  const one = { x: 0, y: 0, ...screen };
  const row = { w: 330, h: 52 };
  const col = { w: 52, h: 380 };
  test("an area from two corners, inside the screen", () => {
    expect(norm(500, 400, 100, 50, screen)).toEqual({ x: 100, y: 50, w: 400, h: 350 });
    expect(norm(-20, -20, 3000, 2000, screen)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
  });
  test("a free area: the row under its right edge, the column right of it, bottoms level", () => {
    expect(placeBars({ x: 400, y: 300, w: 600, h: 400 }, row, col, one)).toEqual({ row: { x: 670, y: 710 }, col: { x: 1010, y: 320 } });
  });
  test("no room: above, to the left, inside", () => {
    expect(placeBars({ x: 400, y: 600, w: 600, h: 440 }, row, col, one).row).toEqual({ x: 670, y: 538 });
    expect(placeBars({ x: 1500, y: 300, w: 400, h: 400 }, row, col, one).col.x).toBe(1438);
    const full = placeBars({ x: 0, y: 0, w: 1920, h: 1080 }, row, col, one);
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
    const p = placeBars(s, row, col, one);
    expect([p.row.x >= 8, p.row.x + row.w <= 1912, p.col.y >= 8, p.col.y + col.h <= 1072]).toEqual([true, true, true, true]);
    const apart = p.col.x >= p.row.x + row.w || p.col.x + col.w <= p.row.x || p.col.y >= p.row.y + row.h || p.col.y + col.h <= p.row.y;
    expect(apart).toBe(true);
  });
});

describe("two monitors, one above the other (the owner's desk)", () => {
  // one overlay over both: a 2560 × 1440 on top, a 1920 × 1080 under it 313 px in, its taskbar 48 high;
  // the frame's corners right and left of the lower monitor are empty
  const view = { w: 2560, h: 2520 };
  const top = { mon: { x: 0, y: 0, w: 2560, h: 1440 }, work: { x: 0, y: 0, w: 2560, h: 1440 } };
  const low = { mon: { x: 313, y: 1440, w: 1920, h: 1080 }, work: { x: 313, y: 1440, w: 1920, h: 1032 } };
  const screens = [top, low];
  const row = { w: 330, h: 52 };
  const col = { w: 52, h: 380 };
  const inside = (p: { x: number; y: number }, s: { w: number; h: number }, a: Box): boolean => p.x >= a.x + 8 && p.y >= a.y + 8 && p.x + s.w <= a.x + a.w - 8 && p.y + s.h <= a.y + a.h - 8;

  test("an area along the lower monitor's top edge keeps the tools on that monitor", () => {
    const sel = { x: 700, y: 1450, w: 900, h: 120 };
    const area = screenOf(sel, screens, view).work;
    expect(area).toEqual(low.work);
    const p = placeBars(sel, row, col, area);
    expect([inside(p.row, row, low.work), inside(p.col, col, low.work)]).toEqual([true, true]);
    expect(p.col.y).toBeGreaterThanOrEqual(1448);
  });
  test("by the lower monitor's right edge the column goes left, never into the empty corner", () => {
    const sel = { x: 1900, y: 1600, w: 333, h: 300 };
    const p = placeBars(sel, row, col, screenOf(sel, screens, view).work);
    expect(p.col.x).toBe(1900 - 52 - 10);
    expect([inside(p.row, row, low.work), inside(p.col, col, low.work)]).toEqual([true, true]);
  });
  test("an area across the seam belongs to the monitor with more of it", () => {
    expect(screenOf({ x: 800, y: 1200, w: 600, h: 400 }, screens, view)).toBe(top);
    expect(screenOf({ x: 800, y: 1350, w: 600, h: 400 }, screens, view)).toBe(low);
    // the part on the lower monitor is what the panels go by
    const p = placeBars({ x: 800, y: 1350, w: 600, h: 400 }, row, col, low.work);
    expect(p.row).toEqual({ x: 1070, y: 1760 });
  });
  test("over the taskbar and in the empty corners: the nearest monitor", () => {
    expect(screenOf({ x: 600, y: 2480, w: 200, h: 30 }, screens, view)).toBe(low);
    expect(screenAt(2400, 2000, screens, view)).toBe(low);
    expect(screenAt(100, 2400, screens, view)).toBe(low);
    expect(screenAt(1000, 300, screens, view)).toBe(top);
    expect(screenOf({ x: 2250, y: 2000, w: 100, h: 100 }, screens, view)).toBe(low);
    expect(screenOf({ x: 2300, y: 1450, w: 200, h: 100 }, screens, view)).toBe(top);
    expect(screenAt(5, 5, [], view).work).toEqual({ x: 0, y: 0, w: 2560, h: 2520 });
  });
  test("any area on either monitor: both panels whole on it and apart", () => {
    for (const s of screens) {
      const a = s.mon;
      for (const fx of [0, 0.3, 0.7, 0.97])
        for (const fy of [0, 0.3, 0.7, 0.97])
          for (const [w, h] of [[20, 20], [400, 60], [a.w * 0.9, a.h * 0.9], [a.w, a.h]]) {
            const sel = { x: a.x + fx * (a.w - w), y: a.y + fy * (a.h - h), w, h };
            const work = screenOf(sel, screens, view).work;
            expect(work).toBe(s.work);
            const p = placeBars(sel, row, col, work);
            expect([inside(p.row, row, work), inside(p.col, col, work)]).toEqual([true, true]);
            const apart = p.col.x >= p.row.x + row.w || p.col.x + col.w <= p.row.x || p.col.y >= p.row.y + row.h || p.col.y + col.h <= p.row.y;
            expect(apart).toBe(true);
          }
    }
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

describe("the settings window's tabs (as LuxMorph's)", () => {
  const view = (patch: Partial<View["settings"]> = {}): View => ({
    settings: { lang: "auto", keys: { area: "Ctrl+Shift+S", window: "", screen: "", ocr: "Ctrl+Alt+T" }, after: "panel", format: "png", color: "#D9C26A", dir: "", autostart: false, ocr_lang: "", apps_mode: "all", apps: [], update_auto: true, ...patch },
    lang: "ru",
    version: "0.0.0",
    dir_label: "",
    dir_path: "",
    file_example: "",
    keys_ok: {},
    just_updated: false,
  });
  const tab = (v: View, upd: Upd = { state: "idle" }): string =>
    renderToStaticMarkup(<SettingsTab view={v} ocrLangs={[{ tag: "ru", name: "Русский" }]} change={async () => undefined} setError={() => undefined} error="" upd={upd} onCheck={() => undefined} onInstall={() => undefined} />);

  test("Q and E: the first tab and the last, by the key's place", () => {
    const k = (code: string, mods: Partial<KeyLike & { repeat: boolean }> = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false, ...mods });
    expect(tabKey(k("KeyQ"), false)).toBe("capture");
    expect(tabKey(k("KeyE"), false)).toBe("settings");
    expect(tabKey(k("KeyW"), false)).toBeNull();
    expect([tabKey(k("KeyE", { ctrlKey: true }), false), tabKey(k("KeyE", { shiftKey: true }), false), tabKey(k("KeyE", { repeat: true }), false), tabKey(k("KeyE"), true)]).toEqual([null, null, null, null]);
    expect([startTab("?tab=settings"), startTab(""), startTab("?tab=nope")]).toEqual(["settings", "capture", "capture"]);
  });
  test("the header: Q, both tabs, the current one marked, E", () => {
    setLang("ru");
    const html = renderToStaticMarkup(<Tabs tab="settings" setTab={() => undefined} lang="ru" />);
    expect(html.indexOf("СНИМОК")).toBeLessThan(html.indexOf("НАСТРОЙКИ"));
    expect(html).toMatch(/aria-current="page"[^>]*>НАСТРОЙКИ/);
    expect(html.match(/class="kc"/g)?.length).toBe(2);
  });
  test("where the keys work: the list only when there is a rule", () => {
    setLang("ru");
    const all = tab(view());
    expect(all).toContain("ГДЕ РАБОТАЮТ КЛАВИШИ");
    expect(all).not.toContain("Добавить из открытых");
    const except = tab(view({ apps_mode: "except", apps: ["photoshop.exe", "figma.exe"] }));
    expect(except).toContain("photoshop.exe");
    expect(except).toContain("«Сохранить как»");
    expect(except.match(/aria-label="Убрать /g)?.length).toBe(2);
    const empty = tab(view({ apps_mode: "only" }));
    expect(empty).toContain("Список пуст");
    expect(empty).toContain("Выбрать .exe");
  });
  test("Windows, text recognition, about, in English too", () => {
    setLang("en");
    const html = tab(view({ autostart: true, ocr_lang: "de-DE" }));
    for (const w of ["SYSTEM", "TEXT RECOGNITION", "ABOUT", "github.com/timaTyannn/LuxShot", "WHERE THE KEYS WORK"]) expect(html).toContain(w);
    expect(html).toContain('value="de-DE"');
    setLang("ru");
  });
});

describe("the pen (felt-tip) and picking hand-drawn marks", () => {
  test("keys 1–7, the pen right after the marker", () => {
    expect(Object.values(TOOL_KEYS)).toEqual(["arrow", "rect", "marker", "pen", "text", "blur", "step"]);
    expect(TOOL_KEYS["4"]).toBe("pen");
  });
  test("a stroke is picked on its line, not anywhere in its box", () => {
    // an L: along the top, then down the right side
    const pts: Array<[number, number]> = [[0, 0], [100, 0], [100, 100]];
    expect(toPolyline(pts, 50, 0)).toBe(0);
    expect(toPolyline(pts, 50, 3)).toBe(3);
    expect(toPolyline(pts, 103, 60)).toBe(3);
    expect(toPolyline(pts, 20, 80)).toBeGreaterThan(50);
    expect(toPolyline([[10, 10]], 13, 14)).toBe(5);
  });
  test("its icon and name", () => {
    expect(renderToStaticMarkup(<Icon name="pen" />).startsWith("<svg")).toBe(true);
    setLang("ru");
    expect(t("toolPen")).toBe("Фломастер");
    setLang("en");
    expect(t("toolPen")).toBe("Pen");
    setLang("ru");
  });
});

describe("updates from GitHub, in «About»", () => {
  const v: View = {
    settings: { lang: "auto", keys: { area: "", window: "", screen: "", ocr: "" }, after: "panel", format: "png", color: "#D9C26A", dir: "", autostart: false, ocr_lang: "", apps_mode: "all", apps: [], update_auto: true },
    lang: "ru",
    version: "0.4.0",
    dir_label: "",
    dir_path: "",
    file_example: "",
    keys_ok: {},
    just_updated: false,
  };
  const info = { current: "0.4.0", latest: "0.4.1", newer: true, notes: "", size: 1 };
  const html = (upd: Upd, view: View = v): string =>
    renderToStaticMarkup(<SettingsTab view={view} ocrLangs={[]} change={async () => undefined} setError={() => undefined} error="" upd={upd} onCheck={() => undefined} onInstall={() => undefined} />);
  test("the version, the button and the switch", () => {
    setLang("ru");
    const h = html({ state: "idle" });
    for (const w of ["Версия", "0.4.0", "Проверить обновления", "Проверять при открытии настроек", "сверяются по SHA-256"]) expect(h).toContain(w);
  });
  test("each state says where it stands", () => {
    setLang("ru");
    expect(html({ state: "checking" })).toContain("Проверяю…");
    expect(html({ state: "latest", info: { ...info, newer: false, latest: "0.4.0" } })).toContain("У тебя последняя версия");
    const avail = html({ state: "available", info });
    expect(avail).toContain("Доступна версия 0.4.1");
    expect(avail).toContain("Обновить до 0.4.1");
    expect(avail).toContain("Что нового");
    expect(avail).not.toContain("Проверить обновления");
    expect(html({ state: "downloading", info, pct: 42 })).toContain("Скачиваю: 42 %");
    expect(html({ state: "restarting", info })).toContain("Перезапускаю…");
    expect(html({ state: "error", error: "GitHub не ответил: HTTP 403" })).toContain("HTTP 403");
    expect(html({ state: "idle" }, { ...v, just_updated: true })).toContain("Обновлено до 0.4.0");
  });
  test("in English, and the dot on «Settings» when a version waits", () => {
    setLang("en");
    expect(html({ state: "available", info })).toContain("Update to 0.4.1");
    const tabs = renderToStaticMarkup(<Tabs tab="capture" setTab={() => undefined} lang="en" dot="settings" />);
    expect(tabs).toContain("bg-apricot");
    expect(renderToStaticMarkup(<Tabs tab="capture" setTab={() => undefined} lang="en" />)).not.toContain("bg-apricot");
    setLang("ru");
  });
});

describe("a frame mark: its handles and its line (owner 2026-12-02)", () => {
  // drawn from bottom-right to top-left
  const pts: Array<[number, number]> = [[300, 200], [100, 50]];
  test("its box, whichever way it was drawn", () => {
    expect(frameBox(pts)).toEqual([100, 50, 300, 200]);
  });
  test("near its line, not inside it", () => {
    expect(toFrame(pts, 100, 120)).toBe(0);
    expect(toFrame(pts, 104, 120)).toBe(4);
    expect(toFrame(pts, 96, 120)).toBe(4);
    expect(toFrame(pts, 200, 125)).toBe(75);
    expect(toFrame(pts, 303, 204)).toBe(5);
  });
  test("eight handles, 6 px around each", () => {
    expect(frameHandleAt(pts, 100, 50)).toBe("nw");
    expect(frameHandleAt(pts, 204, 47)).toBe("n");
    expect(frameHandleAt(pts, 300, 125)).toBe("e");
    expect(frameHandleAt(pts, 305, 205)).toBe("se");
    expect(frameHandleAt(pts, 200, 125)).toBeNull();
    expect(frameHandleAt(pts, 150, 50)).toBeNull();
  });
  test("a handle resizes only its sides", () => {
    expect(resizeFrame(pts, "se", 40, 30)).toEqual([[100, 50], [340, 230]]);
    expect(resizeFrame(pts, "w", -20, 99)).toEqual([[80, 50], [300, 200]]);
    expect(resizeFrame(pts, "n", 99, 10)).toEqual([[100, 60], [300, 200]]);
  });
  test("the wheel: up thicker, down thinner, 1…24 px", () => {
    expect(FRAME_W).toBe(3);
    expect([wheelWidth(3, -100), wheelWidth(3, 100), wheelWidth(1, 100), wheelWidth(24, -100), wheelWidth(2.6, -1)]).toEqual([4, 2, 1, 24, 4]);
  });
  test("over a blur the wheel sets its block: up coarser, down finer, 4…48 px by 2 (owner 2026-12-20)", () => {
    expect(BLOCK).toBe(12);
    expect([wheelBlock(12, -100), wheelBlock(12, 100), wheelBlock(4, 100), wheelBlock(48, -100)]).toEqual([14, 10, 4, 48]);
  });
});
