/**
 * The settings window (React + Tailwind). Left: the four ways to take a screenshot, each with its global
 * key, and «System». Right: what happens after a capture, the file format, the mark-up colour, the
 * folder, and the main button. The look follows Lux's hub: square corners, ink and paper, LUX/Button
 * keys, the light from above.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { setLang, t, type Key } from "../common/i18n.ts";
import { chip, record } from "../common/keys.ts";
import { COLORS, colorName } from "../common/palette.ts";
import { mountGlow } from "../common/glow.ts";
import { Icon, Kc, KeyButton, Logo } from "../common/ui.tsx";
import { call, tauri, type OcrLang, type Role, type View } from "./api.ts";

const MODES: Array<{ role: Role; icon: string; title: Key; line: Key; take: Key }> = [
  { role: "area", icon: "modeArea", title: "modeArea", line: "modeAreaLine", take: "takeArea" },
  { role: "window", icon: "modeWindow", title: "modeWindow", line: "modeWindowLine", take: "takeWindow" },
  { role: "screen", icon: "modeScreen", title: "modeScreen", line: "modeScreenLine", take: "takeScreen" },
  { role: "ocr", icon: "modeOcr", title: "modeOcr", line: "modeOcrLine", take: "takeOcr" },
];

/** The role whose key is being recorded, what to say under it, and the modifiers held so far. */
type Listening = { role: Role; note: string; live: string } | null;

export function App() {
  const [view, setView] = useState<View | null>(null);
  const [ocrLangs, setOcrLangs] = useState<OcrLang[]>([]);
  const [selected, setSelected] = useState<Role>("area");
  const [listening, setListening] = useState<Listening>(null);
  const [error, setError] = useState("");
  // the key handlers are registered once and read the latest state from here
  const live = useRef({ view, selected, listening });
  live.current = { view, selected, listening };

  const show = useCallback((v: View | null) => {
    if (!v) return;
    setLang(v.lang);
    setView(v);
  }, []);

  const change = useCallback(
    async (patch: Record<string, unknown>) => {
      try {
        show(await call<View>("settings_set", { patch }));
        setError("");
      } catch (e) {
        setError(String(e instanceof Error ? e.message : e));
      }
    },
    [show],
  );

  // first load: the settings, the OCR languages, then the window may show itself
  useEffect(() => {
    void call<View>("settings_get").then((v) => {
      show(v);
      if (tauri) {
        void getCurrentWindow().show();
        void getCurrentWindow().setFocus();
      }
    });
    void call<OcrLang[]>("ocr_languages").then(setOcrLangs, () => setOcrLangs([]));
    if (!tauri) return;
    const off = listen("luxshot://settings", () => void call<View>("settings_get").then(show));
    return () => void off.then((f) => f());
  }, [show]);

  // the light from above, behind everything
  useEffect(() => mountGlow(document.body), []);

  const takeNow = useCallback(() => void call("settings_take", { mode: live.current.selected }), []);

  const startListening = useCallback(async (role: Role) => {
    setSelected(role);
    setListening({ role, note: "", live: "" });
    const status = await call<View["keys_ok"]>("settings_keys_pause", { paused: true }).catch(() => null);
    if (status) setView((v) => (v ? { ...v, keys_ok: status } : v));
  }, []);

  const stopListening = useCallback(async () => {
    setListening(null);
    const status = await call<View["keys_ok"]>("settings_keys_pause", { paused: false }).catch(() => null);
    if (status) setView((v) => (v ? { ...v, keys_ok: status } : v));
  }, []);

  const setKey = useCallback(
    async (role: Role, label: string) => {
      await change({ keys: { [role]: label } });
      await stopListening();
    },
    [change, stopListening],
  );

  // the keyboard: recording a key, or ↑ ↓ 1–4 to choose, Enter to take, Esc to hide
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const { view: v, selected: sel, listening: rec } = live.current;
      if (rec) {
        e.preventDefault();
        e.stopPropagation();
        const plain = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;
        if (e.key === "Escape" && plain) return void stopListening();
        if ((e.key === "Backspace" || e.key === "Delete") && plain) return void setKey(rec.role, "");
        const r = record(e);
        if (r.kind === "wait") {
          const held = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean).join("+");
          setListening({ ...rec, live: `${held}+…`, note: "" });
        } else if (r.kind === "needs-modifier") {
          setListening({ ...rec, live: "", note: t("keyNeedsModifier") });
        } else if (r.kind === "ok" && v) {
          const other = MODES.find((m) => m.role !== rec.role && v.settings.keys[m.role].toLowerCase() === r.label.toLowerCase());
          if (other) setListening({ ...rec, live: "", note: t("keyDuplicate", t(other.title)) });
          else void setKey(rec.role, r.label);
        }
        return;
      }
      if ((e.target as HTMLElement)?.tagName === "SELECT") return;
      const i = MODES.findIndex((m) => m.role === sel);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setSelected(MODES[(i + (e.key === "ArrowDown" ? 1 : MODES.length - 1)) % MODES.length].role);
      } else if (/^[1-4]$/.test(e.key) && !e.ctrlKey && !e.altKey) {
        setSelected(MODES[Number(e.key) - 1].role);
      } else if (e.key === "Enter" && !(e.target as HTMLElement)?.closest("button, select, input")) {
        e.preventDefault();
        takeNow();
      } else if (e.key === "Escape" && tauri) {
        e.preventDefault();
        void getCurrentWindow().close();
      }
    };
    // Windows hands PrintScreen to pages only on release
    const onKeyUp = (e: KeyboardEvent): void => {
      const rec = live.current.listening;
      if (rec && e.code === "PrintScreen") {
        e.preventDefault();
        const r = record(e);
        if (r.kind === "ok") void setKey(rec.role, r.label);
      }
    };
    const onBlur = (): void => void (live.current.listening && stopListening());
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [setKey, stopListening, takeNow]);

  if (!view) return null;
  const s = view.settings;
  const take = MODES.find((m) => m.role === selected) ?? MODES[0];

  const pickFolder = async (): Promise<void> => {
    try {
      const v = await call<View | null>("settings_pick_folder");
      if (v) show(v);
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="relative z-[2] flex h-full flex-col border border-l1">
      <header data-tauri-drag-region className="flex h-12 flex-none items-center justify-between border-b border-l1 pr-1 pl-5">
        <div data-tauri-drag-region className="flex items-center gap-3 font-mono text-[14px] font-semibold tracking-[0.16em]">
          <Logo />
          <span data-tauri-drag-region>LUXSHOT</span>
        </div>
        <div className="flex">
          <WinButton title={t("minimize")} icon="minus" onClick={() => tauri && void getCurrentWindow().minimize()} />
          <WinButton title={t("hideToTray")} icon="close" onClick={() => tauri && void getCurrentWindow().close()} />
        </div>
      </header>

      <main className="flex min-h-0 flex-1 gap-8 pt-6 pr-7 pb-[18px] pl-9">
        <section className="flex min-w-0 flex-1 flex-col">
          <h1 className="m-0 text-[28px] leading-[34px] font-semibold tracking-[-0.01em]">
            LuxShot <span className="font-normal text-ash">{t("subtitle")}</span>
          </h1>
          <p className="mt-1.5 mb-5 max-w-[520px] text-[13px] leading-[19px] text-ash">{t("lead")}</p>
          <Label className="border-b border-l1 pb-2.5">{t("howTo")}</Label>
          <div>
            {MODES.map((m, i) => (
              <ModeRow
                key={m.role}
                index={i}
                mode={m}
                view={view}
                selected={selected === m.role}
                listening={listening?.role === m.role ? listening : null}
                onSelect={() => setSelected(m.role)}
                onTake={takeNow}
                onEditKey={() => void startListening(m.role)}
              />
            ))}
          </div>

          <div className="mt-[22px]">
            <Label>{t("system")}</Label>
            <div className="flex min-h-[34px] items-center gap-5">
              <Check checked={s.autostart} label={t("autostart")} onChange={(v) => void change({ autostart: v })} />
            </div>
            <div className="flex min-h-[34px] items-center gap-5">
              <Field label={t("language")}>
                <div className="flex border border-l2">
                  {[
                    ["auto", t("langAuto")],
                    ["ru", "Русский"],
                    ["en", "English"],
                  ].map(([value, text], i) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => void change({ lang: value })}
                      className={`h-[26px] px-2.5 text-[12px] whitespace-nowrap ${i ? "border-l border-l2" : ""} ${s.lang === value ? "bg-paper text-ink0" : "text-ash hover:text-paper"}`}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label={t("ocrLang")}>
                <select
                  value={s.ocr_lang}
                  onChange={(e) => void change({ ocr_lang: e.target.value })}
                  className="h-7 max-w-[160px] cursor-pointer border border-l2 bg-ink1 px-2 text-[12px] text-paper outline-none hover:border-ash focus-visible:border-ash"
                >
                  <option value="">{t("ocrAuto")}</option>
                  {ocrLangs.map((l) => (
                    <option key={l.tag} value={l.tag}>
                      {l.name}
                    </option>
                  ))}
                  {s.ocr_lang && !ocrLangs.some((l) => l.tag === s.ocr_lang) ? <option value={s.ocr_lang}>{s.ocr_lang}</option> : null}
                  {!ocrLangs.length && tauri ? (
                    <option value="" disabled>
                      {t("ocrNoPacks")}
                    </option>
                  ) : null}
                </select>
              </Field>
            </div>
          </div>
        </section>

        <aside className="flex w-[380px] flex-none flex-col border border-l1 bg-ink0/85 px-[22px] pt-[18px] pb-4">
          <Section first>
            <Label>{t("after")}</Label>
            {(
              [
                ["panel", t("afterPanel")],
                ["copy", t("afterCopy")],
                ["save", t("afterSave")],
              ] as const
            ).map(([value, text]) => (
              <Check key={value} checked={s.after === value} label={text} onChange={() => void change({ after: value })} />
            ))}
          </Section>

          <Section>
            <Label>{t("format")}</Label>
            <div className="flex items-center gap-2">
              {["png", "jpg", "webp"].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => void change({ format: f })}
                  className={`h-8 w-16 border font-mono text-[11px] font-semibold tracking-[0.08em] transition-colors ${s.format === f ? "border-paper bg-paper text-ink0" : "border-l2 text-ash hover:border-ash hover:text-paper"}`}
                >
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
            <div className="mt-2 text-[12px] text-ash">{t("formatLine")}</div>
          </Section>

          <Section>
            <Label>{t("color")}</Label>
            <div className="flex items-center gap-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  title={colorName(c, view.lang)}
                  aria-label={colorName(c, view.lang)}
                  onClick={() => void change({ color: c })}
                  className={`h-5 w-5 p-0 ${s.color === c ? "outline-[1.5px] outline-offset-2 outline-paper outline-solid" : ""}`}
                  style={{ background: c, boxShadow: c === "#0B0B0B" ? "inset 0 0 0 1px var(--color-l2)" : "inset 0 0 0 1px rgba(237, 232, 225, 0.15)" }}
                />
              ))}
            </div>
            <div className="mt-2 text-[12px] text-ash">{t("colorLine")}</div>
          </Section>

          <Section>
            <Label>{t("folder")}</Label>
            <div className="flex min-h-[30px] items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-[13px]" title={view.dir_path}>
                <Icon name="folder" className="text-ash" />
                <span className="truncate">{view.dir_label}</span>
              </span>
              <span className="flex flex-none gap-3.5">
                {s.dir ? <LinkButton onClick={() => void change({ dir: "" })}>{t("folderReset")}</LinkButton> : null}
                <LinkButton onClick={() => void call("settings_open_folder").catch((e) => setError(String(e)))}>{t("folderOpen")}</LinkButton>
                <LinkButton onClick={() => void pickFolder()}>{t("folderChange")}</LinkButton>
              </span>
            </div>
            <div className="mt-1 truncate text-[12px] text-ash" title={t("fileName", view.file_example)}>
              {t("fileName", view.file_example)}
            </div>
          </Section>

          <div className="flex-1" />
          <button
            type="button"
            onClick={takeNow}
            className="flex h-12 flex-none items-center justify-center gap-3 bg-paper text-[15px] font-medium text-ink0 transition-[background,transform] duration-150 hover:bg-[#f6f2ec] active:scale-[0.99]"
          >
            <Kc label="ENTER" variant="ink" />
            <span>{t(take.take)}</span>
          </button>
          <p className={`mt-2.5 mb-0 text-[12px] ${error ? "text-signal" : "text-ash"}`}>{error || t("takeLine")}</p>
        </aside>
      </main>

      <footer className="flex h-10 flex-none items-center gap-[22px] border-t border-l1 pr-7 pl-9">
        <KeyButton keys={["↑", "↓"]} label={t("footSelect")} />
        <KeyButton keys={["ENTER"]} label={t("footTake")} />
        <KeyButton keys={["ESC"]} label={t("footHide")} />
        <span className="flex-1" />
        <span className="font-mono text-[11px] text-l2">v{view.version}</span>
        <LinkButton onClick={() => void call("settings_quit")}>{t("quit")}</LinkButton>
      </footer>
    </div>
  );
}

function ModeRow(props: {
  index: number;
  mode: (typeof MODES)[number];
  view: View;
  selected: boolean;
  listening: Listening;
  onSelect: () => void;
  onTake: () => void;
  onEditKey: () => void;
}) {
  const { index, mode, view, selected, listening, onSelect, onTake, onEditKey } = props;
  const key = view.settings.keys[mode.role];
  const taken = Boolean(key) && view.keys_ok[mode.role] === false;
  let chipEl: ReactNode;
  if (listening) chipEl = <Kc label={listening.live ? chip(listening.live) : t("keyListen").toUpperCase()} variant="listen" />;
  else if (key) chipEl = <Kc label={chip(key)} variant={taken ? "danger" : ""} />;
  else chipEl = <Kc label={t("keyNone")} variant="ghost" />;
  return (
    <div
      onClick={onSelect}
      onDoubleClick={onTake}
      className={`relative flex h-16 cursor-pointer items-center gap-4 border-b border-l1 pr-3 pl-2 transition-colors ${selected ? "bg-ink2" : "hover:bg-ink2/60"}`}
    >
      {selected ? <span className="absolute inset-y-0 left-0 w-0.5 bg-paper" /> : null}
      <span className={`grid h-11 w-11 flex-none place-items-center ${selected ? "bg-ink3 text-paper" : "bg-ink2 text-ash"}`}>
        <Icon name={mode.icon} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <b className="text-[15px] font-medium">{t(mode.title)}</b>
        <i className="truncate text-[12px] text-ash not-italic">{t(mode.line)}</i>
        {listening ? <em className="text-[11px] text-paper not-italic">{listening.note || t("keyListenHint")}</em> : null}
        {!listening && taken ? <em className="text-[11px] text-signal not-italic">{t("keyTaken")}</em> : null}
      </span>
      <span className="flex flex-none items-center gap-3" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        <button type="button" className="flex p-0" onClick={onEditKey}>
          {chipEl}
        </button>
        <LinkButton onClick={onEditKey}>{key ? t("keyChange") : t("keySet")}</LinkButton>
      </span>
      <span className="grid w-6 flex-none place-items-center">
        <Kc label={String(index + 1)} />
      </span>
    </div>
  );
}

function Label({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mb-2.5 text-[10px] font-medium tracking-[0.14em] text-ash ${className}`}>{children}</div>;
}

function Section({ children, first = false }: { children: ReactNode; first?: boolean }) {
  return <div className={first ? "pb-3.5" : "border-t border-l1 py-3.5"}>{children}</div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-3">
      <span className="text-[12px] whitespace-nowrap text-ash">{label}</span>
      {children}
    </span>
  );
}

/** A square box: a radio or a checkbox, as the hub's (14, with a 6 square inside when on). */
function Check({ checked, label, onChange }: { checked: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <label className="group flex h-[26px] cursor-pointer items-center gap-2.5 text-[13px]">
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span
        className={`relative h-3.5 w-3.5 flex-none border peer-focus-visible:outline peer-focus-visible:outline-1 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-paper ${checked ? "border-paper" : "border-l2 group-hover:border-ash"}`}
      >
        {checked ? <span className="absolute inset-[3px] bg-paper" /> : null}
      </span>
      {label}
    </label>
  );
}

function LinkButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="p-0 text-[12px] whitespace-nowrap text-ash transition-colors hover:text-paper">
      {children}
    </button>
  );
}

function WinButton({ title, icon, onClick }: { title: string; icon: string; onClick: () => void }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} className="grid h-10 w-11 place-items-center text-ash transition-colors hover:bg-ink2 hover:text-paper">
      <Icon name={icon} />
    </button>
  );
}
