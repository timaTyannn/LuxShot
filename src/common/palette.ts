/**
 * The mark-up colours: the six of Figma frame И-05 and six more from Lux's named palette (`rich::COLORS`
 * of the Lux app, plus the apricot of LuxShot's mark), ordered by hue: warm, cool, greys. Ochre is the
 * default. The shell keeps the same list (src-tauri/src/settings.rs `PALETTE`); the test checks they
 * match.
 */
export const PALETTE: ReadonlyArray<{ hex: string; ru: string; en: string }> = [
  { hex: "#D9C26A", ru: "Охра", en: "Ochre" },
  { hex: "#C9B79C", ru: "Песок", en: "Sand" },
  { hex: "#E09D69", ru: "Абрикос", en: "Apricot" },
  { hex: "#E2574C", ru: "Красный", en: "Red" },
  { hex: "#D49A9A", ru: "Роза", en: "Rose" },
  { hex: "#A99BD8", ru: "Лаванда", en: "Lavender" },
  { hex: "#7FA7C9", ru: "Сталь", en: "Steel" },
  { hex: "#6FBFB4", ru: "Бирюза", en: "Teal" },
  { hex: "#9DBF8A", ru: "Мох", en: "Moss" },
  { hex: "#8C867E", ru: "Серый", en: "Grey" },
  { hex: "#EDE8E1", ru: "Белый", en: "White" },
  { hex: "#0B0B0B", ru: "Чёрный", en: "Black" },
];

export const COLORS: string[] = PALETTE.map((c) => c.hex);

/** A colour's name in the interface language. */
export function colorName(hex: string, lang: string): string {
  const c = PALETTE.find((p) => p.hex === hex.toUpperCase());
  return c ? (lang === "ru" ? c.ru : c.en) : hex;
}

/** Ink text reads on light colours, paper on dark ones (a numbered step's digit). */
export function inkOn(hex: string): boolean {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 96;
}
