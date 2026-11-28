/**
 * A pinned screenshot («Pin over windows»; shell: src-tauri/src/screenshot.rs). The window is
 * transparent with 16 px of room for the shadow; the picture sits in an r10 box with an l2 border. Drag
 * to move, wheel to size (25…400 %), double-click for 100 %, Esc or × to close; right click: «Copy»,
 * «Save», «100 %», «Close». A short note after «Copy» or «Save».
 */
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow, PhysicalSize } from "@tauri-apps/api/window";
import { setLang, t } from "../common/i18n.ts";
import { Icon } from "../common/ui.tsx";

const PAD = 16;
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
const win = getCurrentWindow();
const id = win.label.replace(/^pin-/, "");

export function Pin() {
  const img = useRef<HTMLImageElement>(null);
  const [format, setFormat] = useState("png");
  const [src, setSrc] = useState("");
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [note, setNote] = useState("");
  /** The window while the menu is open is grown to hold it; the picture keeps its size. */
  const grown = useRef<{ w: number; h: number } | null>(null);
  const noteTimer = useRef(0);
  const dpr = devicePixelRatio || 1;

  useEffect(() => {
    invoke<{ format: string; lang: string }>("pin_info")
      .then((i) => {
        setFormat(i.format);
        setLang(i.lang);
      })
      .catch(() => undefined)
      .finally(() => setSrc(`http://luxshot.localhost/pin/${id}`));
  }, []);

  /** The window for the picture at `z`, plus the shadow's room (physical px; the picture is in physical px). */
  const size = useCallback(
    (z: number) => {
      if (!natural.w) return;
      const next = Math.min(4, Math.max(0.25, z));
      setZoom(next);
      const pad = Math.round(PAD * 2 * dpr);
      void win.setSize(new PhysicalSize(Math.max(40, Math.round(natural.w * next)) + pad, Math.max(40, Math.round(natural.h * next)) + pad));
    },
    [natural, dpr],
  );

  const flash = (text: string): void => {
    setNote(text);
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(""), 1400);
  };

  const copy = async (): Promise<void> => {
    try {
      await invoke("pin_action", { action: "copy", data: null });
      flash(t("pinCopied"));
    } catch (e) {
      flash(String(e));
    }
  };

  /** «Save» in the format the settings chose: the picture is drawn again here for JPEG and WebP. */
  const save = async (): Promise<void> => {
    let data: string | null = null;
    if (format !== "png" && img.current && natural.w) {
      const c = document.createElement("canvas");
      c.width = natural.w;
      c.height = natural.h;
      c.getContext("2d")!.drawImage(img.current, 0, 0);
      data = c.toDataURL(MIME[format] ?? "image/png", 0.92);
    }
    try {
      await invoke("pin_action", { action: "save", data });
      flash(t("pinSaved"));
    } catch (e) {
      flash(String(e));
    }
  };

  const close = (): void => void invoke("pin_close");

  const closeMenu = useCallback(() => {
    setMenu(null);
    if (grown.current) {
      void win.setSize(new PhysicalSize(Math.round(grown.current.w * dpr), Math.round(grown.current.h * dpr)));
      grown.current = null;
    }
  }, [dpr]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") return menu ? closeMenu() : close();
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyC") void copy();
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyS") {
        e.preventDefault();
        void save();
      }
    };
    const onWheel = (e: WheelEvent): void => size(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("blur", closeMenu);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("blur", closeMenu);
    };
  });

  const openMenu = (e: MouseEvent): void => {
    e.preventDefault();
    // a small picture: the window grows to hold the 260 menu (the picture stays as it is)
    const needW = e.clientX + 264;
    const needH = e.clientY + 170;
    if (needW > innerWidth || needH > innerHeight) {
      grown.current = { w: innerWidth, h: innerHeight };
      void win.setSize(new PhysicalSize(Math.round(Math.max(innerWidth, needW) * dpr), Math.round(Math.max(innerHeight, needH) * dpr)));
    }
    setMenu({ x: e.clientX, y: e.clientY });
  };

  const w = natural.w ? Math.max(40, Math.round(natural.w * zoom)) / dpr : 0;
  const h = natural.h ? Math.max(40, Math.round(natural.h * zoom)) / dpr : 0;

  return (
    <div className="fixed inset-0" onContextMenu={openMenu} onClick={(e) => menu && !(e.target as HTMLElement).closest("[data-menu]") && closeMenu()}>
      <div className="group fixed overflow-hidden rounded-[10px] border border-l2 bg-ink0 shadow-panel" style={{ left: PAD, top: PAD, width: w || undefined, height: h || undefined }}>
        {src ? (
          <img
            ref={img}
            src={src}
            alt=""
            crossOrigin="anonymous"
            draggable={false}
            onLoad={(e) => {
              setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight });
              void win.show();
            }}
            onMouseDown={(e) => e.button === 0 && e.detail === 1 && void win.startDragging()}
            onDoubleClick={() => size(1)}
            className="block h-full w-full cursor-move object-fill [-webkit-user-drag:none]"
          />
        ) : null}
        <button
          type="button"
          title={`${t("close")} (Esc)`}
          aria-label={t("close")}
          onClick={close}
          className="absolute top-2 right-2 grid h-[22px] w-[22px] place-items-center rounded-full bg-ink0/70 p-0 text-paper opacity-0 transition-opacity duration-150 group-hover:opacity-100"
        >
          <Icon name="x" />
        </button>
      </div>

      {menu ? (
        <div data-menu className="fixed flex w-[260px] flex-col rounded-xl border border-l2 bg-ink1 py-1.5 shadow-panel" style={{ left: menu.x, top: menu.y }}>
          <MenuItem text={t("actCopy")} keys="CTRL+C" run={() => (closeMenu(), void copy())} />
          <MenuItem text={t("actSave")} keys="CTRL+S" run={() => (closeMenu(), void save())} />
          <MenuItem text={t("pinFull")} run={() => (closeMenu(), size(1))} />
          <hr className="my-1.5 h-px w-full border-0 bg-l1" />
          <MenuItem text={t("close")} keys="ESC" run={close} />
        </div>
      ) : null}

      <div className={`pointer-events-none fixed bottom-7 left-1/2 -translate-x-1/2 rounded-lg border border-l1 bg-ink0 px-3 py-1.5 text-[12px] transition-opacity duration-150 ${note ? "opacity-100" : "opacity-0"}`}>{note}</div>
    </div>
  );
}

/** Rows 30, text 14 at x 28; hover ink3 with a 2 px paper bar; keys mono 10 ash on the right. */
function MenuItem({ text, keys = "", run }: { text: string; keys?: string; run: () => void }) {
  return (
    <button
      type="button"
      onClick={run}
      className="group/item relative flex h-[30px] items-center justify-between pr-3 pl-7 text-left text-[14px] text-paper hover:bg-ink3"
    >
      <span className="absolute inset-y-0 left-0 w-0.5 bg-paper opacity-0 group-hover/item:opacity-100" />
      <span>{text}</span>
      {keys ? <kbd className="font-mono text-[10px] tracking-[0.06em] text-ash">{keys}</kbd> : null}
    </button>
  );
}
