/**
 * The settings tab, with LuxMorph's blocks in the capture tab's frame: on the left where the keys work (everywhere, everywhere but
 * some programs, only in some; apps.rs in the shell lets the keys go while such a program is in front),
 * on the right Windows and the language, text recognition, about.
 */
import { useState } from "react";
import { t } from "../common/i18n.ts";
import { Icon } from "../common/ui.tsx";
import { call, tauri, type OcrLang, type RunningApp, type Settings, type Upd, type View } from "./api.ts";
import { Check, Label, LinkButton, Section, Segments } from "./parts.tsx";

export function SettingsTab(props: {
  view: View;
  ocrLangs: OcrLang[];
  change: (patch: Record<string, unknown>) => Promise<void>;
  setError: (s: string) => void;
  error: string;
  upd: Upd;
  onCheck: () => void;
  onInstall: () => void;
}) {
  const { view, ocrLangs, change, setError, error, upd, onCheck, onInstall } = props;
  const s = view.settings;
  return (
    <main className="flex min-h-0 flex-1 gap-8 pt-6 pr-7 pb-[18px] pl-9">
      <section className="flex min-w-0 flex-1 flex-col overflow-y-auto pr-1">
        <h1 className="m-0 text-[28px] leading-[34px] font-semibold tracking-[-0.01em]">
          LuxShot <span className="font-normal text-ash">{t("setTitle")}</span>
        </h1>
        <p className="mt-1.5 mb-5 max-w-[560px] text-[13px] leading-[19px] text-ash">{t("setLead")}</p>
        <Programs s={s} change={change} setError={setError} />
      </section>

      <aside className="flex w-[380px] flex-none flex-col overflow-y-auto border border-l1 bg-ink0/85 px-[22px] pt-[18px] pb-4">
        <Section first>
          <Label>{t("system")}</Label>
          <Check checked={s.autostart} label={t("autostart")} onChange={(v) => void change({ autostart: v })} />
          <div className="mt-2 flex items-center gap-3">
            <span className="text-[12px] text-ash">{t("language")}</span>
            <Segments
              value={s.lang}
              items={[
                ["auto", t("langAuto")],
                ["ru", "Русский"],
                ["en", "English"],
              ]}
              onPick={(v) => void change({ lang: v })}
            />
          </div>
        </Section>

        <Section>
          <Label>{t("ocrTitle")}</Label>
          <div className="flex items-center gap-3">
            <span className="text-[12px] whitespace-nowrap text-ash">{t("ocrLang")}</span>
            <select
              value={s.ocr_lang}
              onChange={(e) => void change({ ocr_lang: e.target.value })}
              className="h-7 min-w-0 flex-1 cursor-pointer border border-l2 bg-ink1 px-2 text-[12px] text-paper outline-none hover:border-ash focus-visible:border-ash"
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
          </div>
          <p className="mt-2 mb-0 text-[12px] leading-[17px] text-ash">{t("ocrLine")}</p>
        </Section>

        <Section>
          <Label>{t("about")}</Label>
          <p className="mt-0 mb-2 text-[12px] leading-[17px] text-ash">{t("aboutLine")}</p>
          <div className="flex min-h-[26px] items-center justify-between gap-3 text-[12px]">
            <span className="text-paper">{t("source")}</span>
            <LinkButton onClick={() => void call("open_source").catch((x) => setError(String(x)))}>github.com/timaTyannn/LuxShot</LinkButton>
          </div>
          <div className="flex min-h-[26px] items-center justify-between gap-3 text-[12px]">
            <span className="text-paper">{t("version")}</span>
            <span className="font-mono text-[12px] text-ash">{view.version}</span>
          </div>
          <Update upd={upd} justUpdated={view.just_updated ? view.version : ""} onCheck={onCheck} onInstall={onInstall} setError={setError} />
          <div className="mt-2">
            <Check checked={s.update_auto} label={t("updAuto")} onChange={(v) => void change({ update_auto: v })} />
          </div>
        </Section>
        <div className="flex-1" />
        {error ? <p className="mt-2 mb-0 text-[12px] text-signal">{error}</p> : null}
      </aside>
    </main>
  );
}

/**
 * Updates from GitHub (update.rs): «Check for updates», then «Update to X» when there is a newer release; the
 * download's progress, then the app restarts itself on the new version.
 */
function Update(props: { upd: Upd; justUpdated: string; onCheck: () => void; onInstall: () => void; setError: (s: string) => void }) {
  const { upd, justUpdated, onCheck, onInstall, setError } = props;
  const busy = upd.state === "checking" || upd.state === "downloading" || upd.state === "restarting";
  let line = "";
  let tone = "text-ash";
  if (upd.state === "idle" && justUpdated) line = t("updDone", justUpdated);
  if (upd.state === "checking") line = t("updChecking");
  if (upd.state === "latest") line = t("updLatest");
  if (upd.state === "available") [line, tone] = [t("updAvailable", upd.info.latest), "text-paper"];
  if (upd.state === "downloading") line = t("updDownloading", upd.pct);
  if (upd.state === "restarting") line = t("updRestarting");
  if (upd.state === "error") [line, tone] = [upd.error, "text-signal"];
  const btn = "h-8 border px-3 text-[12px] whitespace-nowrap transition-colors disabled:cursor-default";
  return (
    <div className="mt-2.5">
      <div className="flex items-center gap-2">
        {upd.state === "available" ? (
          <button type="button" onClick={onInstall} className={`${btn} border-paper bg-paper font-medium text-ink0 hover:bg-[#f6f2ec]`}>
            {t("updInstall", upd.info.latest)}
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={onCheck} className={`${btn} ${busy ? "border-l1 text-l2" : "border-l2 text-ash hover:border-ash hover:text-paper"}`}>
            {t("updCheck")}
          </button>
        )}
        {upd.state === "available" ? <LinkButton onClick={() => void call("update_page").catch((x) => setError(String(x)))}>{t("updNotes")}</LinkButton> : null}
      </div>
      {line ? <p className={`mt-1.5 mb-0 text-[12px] leading-[17px] ${tone}`}>{line}</p> : <p className="mt-1.5 mb-0 text-[12px] leading-[17px] text-ash">{t("updLine")}</p>}
      {upd.state === "downloading" ? (
        <div className="mt-1.5 h-0.5 w-full bg-l1">
          <div className="h-full bg-paper transition-[width] duration-150" style={{ width: `${upd.pct}%` }} />
        </div>
      ) : null}
    </div>
  );
}

const APP_MODES = [
  ["all", "appsAll"],
  ["except", "appsExcept"],
  ["only", "appsOnly"],
] as const;

/**
 * «Where the keys work», as in LuxMorph: the three modes, the list (exe names, a cross to remove), the
 * programs open now to add from, and an .exe picked on disk.
 */
function Programs(props: { s: Settings; change: (patch: Record<string, unknown>) => Promise<void>; setError: (s: string) => void }) {
  const { s, change, setError } = props;
  const [open, setOpen] = useState<RunningApp[] | null>(null);
  const listed = new Set(s.apps);

  const add = (exe: string): void => {
    if (!listed.has(exe)) void change({ apps: [...s.apps, exe] });
  };
  const remove = (exe: string): void => void change({ apps: s.apps.filter((a) => a !== exe) });
  const browse = (): void => {
    if (open) return setOpen(null);
    void call<RunningApp[]>("apps_running")
      .then((list) => setOpen(list ?? []))
      .catch((x) => setError(String(x)));
  };
  const pick = (): void => {
    void call<string | null>("apps_pick_exe")
      .then((exe) => exe && add(exe))
      .catch((x) => setError(String(x instanceof Error ? x.message : x)));
  };

  return (
    <div>
      <Label className="border-b border-l1 pb-2.5">{t("apps")}</Label>
      <p className="mt-0 mb-3 text-[12px] leading-[17px] text-ash">{t("appsLine")}</p>
      <Segments tall value={s.apps_mode} items={APP_MODES.map(([mode, key]) => [mode, t(key)] as const)} onPick={(mode) => void change({ apps_mode: mode })} />
      {s.apps_mode === "all" ? null : (
        <>
          <p className="mt-2.5 mb-2 text-[12px] leading-[17px] text-ash">{s.apps_mode === "except" ? t("appsExceptLine") : t("appsOnlyLine")}</p>
          {s.apps.length ? (
            <ul className="m-0 max-w-[560px] list-none p-0">
              {s.apps.map((exe) => (
                <li key={exe} className="flex h-9 items-center gap-3 border-b border-l1 pr-1 pl-2">
                  <span className="min-w-0 flex-1 truncate text-[13px] text-paper">{exe}</span>
                  <button type="button" title={t("appsRemove")} aria-label={`${t("appsRemove")} ${exe}`} onClick={() => remove(exe)} className="grid h-7 w-7 place-items-center text-ash hover:text-paper">
                    <Icon name="x" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-0 mb-0 text-[12px] text-paper">{t("appsEmpty")}</p>
          )}
          <div className="mt-2.5 flex items-center gap-4">
            <LinkButton onClick={browse}>{open ? t("appsAddHide") : t("appsAdd")}</LinkButton>
            <LinkButton onClick={pick}>{t("appsPick")}</LinkButton>
          </div>
          {open ? (
            <div className="mt-2 max-h-[220px] max-w-[560px] overflow-y-auto border border-l1 bg-ink0/85">
              {open.length ? (
                open.map((r) => (
                  <button
                    key={r.exe}
                    type="button"
                    disabled={listed.has(r.exe)}
                    onClick={() => add(r.exe)}
                    className="flex h-9 w-full items-center gap-3 border-b border-l1 px-3 text-left last:border-b-0 enabled:hover:bg-ink2 disabled:cursor-default"
                  >
                    <span className={`w-[160px] flex-none truncate text-[13px] ${listed.has(r.exe) ? "text-ash" : "text-paper"}`}>{r.exe}</span>
                    <span className="min-w-0 flex-1 truncate text-[12px] text-ash">{r.title}</span>
                    {listed.has(r.exe) ? <span className="flex-none text-[11px] text-ash">{t("appsListed")}</span> : null}
                  </button>
                ))
              ) : (
                <p className="m-0 px-3 py-2.5 text-[12px] text-ash">{t("appsNoneOpen")}</p>
              )}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
