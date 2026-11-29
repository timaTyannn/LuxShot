/**
 * The settings window's two tabs, as LuxMorph's and the Lux hub's header: «Capture» (the ways to take a
 * screenshot and what happens to it) and «Settings» (where the keys work, Windows, the language, text
 * recognition, about).
 */
export type Tab = "capture" | "settings";
export const TABS: Tab[] = ["capture", "settings"];

/**
 * Q and E as in the hub: the first tab and the last, by the key's place (`code`, so Й and У on a Russian
 * layout too). None with a modifier, a held key, or in a field (`inField`: a list, an input, the key
 * being recorded).
 */
export function tabKey(e: { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean; repeat: boolean }, inField: boolean): Tab | null {
  if (inField || e.repeat || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return null;
  if (e.code === "KeyQ") return TABS[0];
  if (e.code === "KeyE") return TABS[TABS.length - 1];
  return null;
}

/** The tab a page opened in a plain browser starts on (`?tab=settings`, to look at it). */
export function startTab(search: string): Tab {
  return new URLSearchParams(search).get("tab") === "settings" ? "settings" : "capture";
}
