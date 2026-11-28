/**
 * Tests of the pages' plain logic (`npm test`; Node runs TypeScript directly). No framework: a failed
 * check throws and the process exits non-zero.
 */
import { lines, missing, setLang, t } from "./i18n.ts";
import { chip, keyName, record, type KeyLike } from "./keys.ts";
import { COLORS, colorName, inkOn } from "./palette.ts";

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

console.log(`logic: ${passed} checks passed`);
