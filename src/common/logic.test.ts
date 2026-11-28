/**
 * Tests of the pages' plain logic (`npm test`; Node runs TypeScript directly). No framework: a failed
 * check throws and the process exits non-zero.
 */
import { getLang, lines, missing, setLang, t } from "./i18n.ts";
import { chip, keyName, record, type KeyLike } from "./keys.ts";
import { COLORS, colorName, inkOn } from "./palette.ts";
import { norm, placeBars } from "./layout.ts";
import { kc, keyButton } from "./keycap.ts";
import { icon, logo } from "./icons.ts";

let passed = 0;
function eq(actual: unknown, expected: unknown, what: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${what}\n  expected ${e}\n  got      ${a}`);
  passed += 1;
}

const press = (code: string, mods: Partial<KeyLike> = {}): KeyLike => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

// recording a global key
eq(record(press("KeyS", { ctrlKey: true, altKey: true })), { kind: "ok", label: "Ctrl+Alt+S" }, "Ctrl+Alt+S");
eq(record(press("Digit3", { ctrlKey: true, shiftKey: true })), { kind: "ok", label: "Ctrl+Shift+3" }, "digits");
eq(record(press("KeyW", { metaKey: true, shiftKey: true })), { kind: "ok", label: "Shift+Super+W" }, "Win is Super, after Shift");
eq(record(press("ControlLeft", { ctrlKey: true })), { kind: "wait" }, "a modifier alone: keep listening");
eq(record(press("KeyA")), { kind: "needs-modifier" }, "a plain letter would eat typing");
eq(record(press("KeyA", { shiftKey: true })), { kind: "needs-modifier" }, "Shift is not enough");
eq(record(press("PrintScreen")), { kind: "ok", label: "PrintScreen" }, "PrintScreen alone");
eq(record(press("F9")), { kind: "ok", label: "F9" }, "F-keys alone");
eq(record(press("Numpad5", { altKey: true })), { kind: "ok", label: "Alt+Num5" }, "numpad");
eq(record(press("IntlBackslash", { ctrlKey: true })), { kind: "unknown" }, "keys the parser does not know");
eq(keyName("F25"), null, "no F25");
eq(keyName("ArrowLeft"), "Left", "arrows");

// chips
eq(chip("Ctrl+Alt+S"), "CTRL+ALT+S", "chip caps");
eq(chip("Super+PrintScreen"), "WIN+PRTSC", "chip names");

// the palette
eq(COLORS.length, 12, "twelve mark-up colours");
eq(new Set(COLORS).size, 12, "no colour twice");
eq(COLORS[0], "#D9C26A", "ochre first (the default)");
eq([inkOn("#D9C26A"), inkOn("#EDE8E1"), inkOn("#0B0B0B")], [true, true, false], "the step digit: ink on light, paper on dark");
eq([colorName("#a99bd8", "ru"), colorName("#A99BD8", "en"), colorName("#123456", "en")], ["Лаванда", "Lavender", "#123456"], "colour names");

// the overlay's geometry: the row under the area, the column to its right (Lightshot)
const screen = { w: 1920, h: 1080 };
const row = { w: 330, h: 52 };
const col = { w: 52, h: 380 };
eq(norm(500, 400, 100, 50, screen), { x: 100, y: 50, w: 400, h: 350 }, "corners in any order");
eq(norm(-20, -20, 3000, 2000, screen), { x: 0, y: 0, w: 1920, h: 1080 }, "kept inside the screen");
eq(placeBars({ x: 400, y: 300, w: 600, h: 400 }, row, col, screen), { row: { x: 670, y: 710 }, col: { x: 1010, y: 320 } }, "a free area: row under the right edge, column to the right, bottoms level");
eq(placeBars({ x: 400, y: 600, w: 600, h: 440 }, row, col, screen).row, { x: 670, y: 538 }, "no room below: the row goes above");
eq(placeBars({ x: 1500, y: 300, w: 400, h: 400 }, row, col, screen).col.x, 1438, "no room on the right: the column goes left");
const full = placeBars({ x: 0, y: 0, w: 1920, h: 1080 }, row, col, screen);
eq(full.row, { x: 1582, y: 1014 }, "the whole screen: the row inside the bottom");
eq(full.col.x, 1854, "and the column inside the right edge");
eq(full.col.y + col.h <= full.row.y - 10, true, "the column steps up above the row, never over it");
for (const s of [{ x: 0, y: 0, w: 50, h: 50 }, { x: 1870, y: 1030, w: 50, h: 50 }, { x: 900, y: 500, w: 10, h: 10 }, { x: 0, y: 0, w: 1920, h: 1080 }, { x: 0, y: 1000, w: 1920, h: 80 }, { x: 1700, y: 0, w: 220, h: 120 }]) {
  const p = placeBars(s, row, col, screen);
  eq([p.row.x >= 8, p.row.x + row.w <= 1912, p.col.y >= 8, p.col.y + col.h <= 1072], [true, true, true, true], `panels on screen for ${JSON.stringify(s)}`);
  const apart = p.col.x >= p.row.x + row.w || p.col.x + col.w <= p.row.x || p.col.y >= p.row.y + row.h || p.col.y + col.h <= p.row.y;
  eq(apart, true, `the panels never overlap for ${JSON.stringify(s)}`);
}

// keys (LUX/Button) and icons
eq(kc("ENTER"), '<kbd class="kc" aria-label="ENTER">ENTER</kbd>', "a plain key");
eq(kc("CTRL+ALT+S", "danger").includes('class="kc danger"'), true, "a variant");
eq(kc("<b>").includes("&#60;b&#62;"), true, "captions are escaped");
eq(kc("НЕ ЗАДАНА").includes("НЕ ЗАДАНА"), true, "spaces stay in text captions");
eq([kc("↑").includes("<svg"), kc("↑").includes("M0 3.5L3 0L6 3.5"), kc("↑").includes('aria-label="up"')], [true, true, true], "arrows are drawn chevrons");
eq(keyButton(["↑", "↓"], "ВЫБРАТЬ").match(/class="kc"/g)?.length, 2, "one key per arrow");
for (const name of ["arrow", "rect", "marker", "text", "blur", "step", "undo", "ocr", "pin", "save", "copy", "x", "folder", "minus", "close", "modeArea", "modeWindow", "modeScreen", "modeOcr"]) {
  eq(icon(name).startsWith("<svg"), true, `icon ${name}`);
}
eq(icon("arrow").includes('width="11.4" height="11.4"'), true, "И-05 sizes, 1 : 1 (10 px + the line)");
eq(icon("copy").includes('stroke-width="1.6"'), true, "«Copy» is 1.6 px");
eq(icon("modeArea").includes("stroke-dasharray"), true, "the area glyph is dashed");
eq(icon("nope"), "", "an unknown icon draws nothing");
eq([logo(30).includes('width="30"'), logo().includes("#e09d69")], [true, true], "the mark: corners and the apricot spark");

// words
eq(missing(), [], "every word in both languages");
setLang("ru");
eq(t("ocrDone"), "Текст скопирован", "Russian");
eq(t("keyDuplicate", "Область"), "Уже стоит на «Область»", "placeholders");
eq([1, 2, 5, 11, 21, 22, 25].map(lines), ["строка", "строки", "строк", "строк", "строка", "строки", "строк"], "Russian plurals");
setLang("en");
eq(t("ocrDone"), "Text copied", "English");
eq([1, 2].map(lines), ["line", "lines"], "English plurals");
setLang("de");
eq(t("close"), "Close", "anything else is English");
eq(getLang(), "en", "and says so");
setLang("ru");
eq(getLang(), "ru", "Russian when asked");

console.log(`logic: ${passed} checks passed`);
