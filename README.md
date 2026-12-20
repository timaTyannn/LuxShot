# LuxShot

Screenshots for Windows. Press a key, the screen under the cursor freezes, you pick an area or a window,
mark it up and copy it, save it, pin it over your other windows, or copy the text in it. Everything
happens on your computer: LuxShot has no account, no upload and no telemetry. The one request it makes
is the update check to GitHub, and the automatic one can be switched off.

**Version 0.4.2**, 20 December 2026: [download](../../releases/latest)

[Русская версия](README.ru.md)

![Mark-up over a frozen screen: a highlighter, the pen, pixelation, numbered steps, a red arrow and text; the tools on the left, the actions below](docs/screenshots/markup-en.png)

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/select-en.png" alt="Choosing: the window under the cursor is outlined, the magnifier shows the pixel and its colour, the keys are listed below"></td>
    <td width="50%"><img src="docs/screenshots/frame-en.png" alt="A picked frame with eight handles; the wheel over its line has made it 6 px"></td>
  </tr>
  <tr>
    <td>Choosing: click a window or drag an area; the magnifier gives the pixel's colour</td>
    <td>A picked frame resizes by its handles; the wheel over its line sets the width</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/capture-en.png" alt="The settings window, the Capture tab: the four ways to capture with their keys, what happens after a capture, the file format, the colour, the folder"></td>
    <td><img src="docs/screenshots/settings-en.png" alt="The settings window, the Settings tab: where the keys work with a list of programs, the language, text recognition, About and updates"></td>
  </tr>
  <tr>
    <td>The «Capture» tab: a key for each mode (one taken by another program turns red), what happens after a capture, the format, the colour, the folder</td>
    <td>The «Settings» tab: where the keys work, the language, text recognition, updates</td>
  </tr>
</table>

<sub>The pictures come from the demo pages (`bun run dev`): the desktop behind them is drawn.</sub>

## What it does

- **Area, window or the whole monitor, on every monitor.** The key freezes all your monitors at once.
  Drag for an area (it may cross from one monitor to the next), click a highlighted window to take it
  whole, press `F` for the monitor under the cursor or `Shift+F` for all of them in one picture. A magnifier shows the pixel under the cursor, its colour and position;
  `C` copies that colour as HEX. The tools, the actions and the toasts stay whole on the monitor of the
  selection (inside its work area, never over the taskbar, a neighbour or the empty corners between
  monitors).
- **Mark-up.** Arrow, frame, highlighter, a solid pen, text, pixelation (hides text better than blur) and numbered
  steps, in twelve colours. Marks can be moved and deleted, `Ctrl+Z` / `Ctrl+Y` undo and redo. A picked frame resizes by its handles; the wheel over a frame's line makes it thicker or thinner, over a pixelated area it makes the blocks coarser or finer.
- **Copy, save, pin.** The clipboard gets a PNG that keeps every pixel. Files are saved as PNG, JPEG or
  WebP without a dialog (`Ctrl+Shift+S` asks where). A pinned picture floats over all windows: drag it,
  scroll to zoom, double-click for 100 %.
- **Text and tables from the screen.** Windows' own offline OCR reads the selected area and copies the
  text. When the words stand in columns, it is copied as a table: pasted into Excel, Google Sheets or
  Word it lands cell by cell («As text» in the toast gives plain lines instead).
- **At once on a busy machine.** While the overlay is open, LuxShot raises its priority on the processor
  and the video card (and puts it back after), so a game or a render in the background does not hold up
  the selection or the marks.
- **The overlay and pinned pictures never get into a capture**, and «Take» in the settings hides the
  settings window first.
- **Tray and global keys.** LuxShot lives in the tray. Every capture mode can have its own key.
- **Keys by program.** The keys can work everywhere, everywhere but the programs you list, or only in
  them: in Photoshop `Ctrl+Shift+S` can stay its own «Save as».
- **Updates from GitHub.** «Check for updates» in the settings downloads a newer release, checks its
  SHA-256 and puts it in place of the running copy.
- **Russian and English** interface, following Windows by default.

## Install

The [Releases](../../releases) page has two files, pick one:

- `LuxShot_<version>_x64-setup.exe`, the installer: no administrator rights, a Start menu shortcut,
  removal from *Settings → Apps*. Removing it also drops «Start with Windows», and with «Delete the
  application data» ticked, the settings and logs.
- `LuxShot-<version>-windows-x64.exe`, one portable file: put it anywhere and run it.

On start the settings window opens and LuxShot appears in the tray. Close the window: LuxShot keeps
running in the tray. Windows SmartScreen may warn about an unknown publisher, because the files are not
code-signed: choose «More info», then «Run anyway».

Requirements: Windows 10 version 2004 or later, or Windows 11, with the WebView2 runtime (built into
Windows 11, and installed on almost every Windows 10 with Edge).

## Keys

| Where | Key | What |
|---|---|---|
| anywhere | `Ctrl+Shift+S` | capture an area (changeable in the settings; while LuxShot runs, other programs lose it as «Save as») |
| anywhere | `Ctrl+Alt+T` | read the text of an area into the clipboard |
| anywhere | not set | capture a window, the full screen: set them in the settings |
| choosing | drag / click | an area / the window under the cursor |
| choosing | `F` / `Shift+F` | the monitor under the cursor / all monitors |
| choosing | `C` / `Esc` | copy the pixel's colour / cancel |
| marking up | `1` … `7` | arrow, frame, marker, pen, text, blur, numbered step |
| marking up | `Enter`, `Ctrl+C` | copy and close |
| marking up | `Ctrl+S`, `Ctrl+Shift+S` | save, save as |
| marking up | `T`, `P` | copy the text, pin over windows |
| marking up | `Del`, `Ctrl+Z`, `Ctrl+Y` | delete the picked mark, undo, redo |
| marking up | the wheel over a frame's line | its thickness, 1 to 24 px (the next frame takes it too) |
| marking up | the wheel over a pixelated area | its strength, blocks of 4 to 48 px (the next one takes it too; small blocks can leave the text readable) |
| marking up | right click | choose another area |
| pinned | drag, wheel, double click | move, zoom 25…400 %, 100 % |
| pinned | right click, `Ctrl+C`, `Ctrl+S`, `Esc` | menu, copy, save, close |

The left click on the tray icon captures an area; its menu has every mode, the screenshots folder and
the settings.

## Settings

The settings window has two tabs (`Q` and `E` switch them, as in LuxMorph). **Capture**: a key for each
mode, what happens after a capture (mark-up panel, straight to the clipboard, straight to a file), the
file format, the mark-up colour, the folder (by default `Pictures\LuxShot`). **Settings**: where the keys
work, starting with Windows, the interface language, the OCR language, the source code and updates.

**Where the keys work**: everywhere, everywhere but the listed programs, or only in them. Programs are
added from the ones open now or as an `.exe` from disk. While a program the keys must not work in is in
front, LuxShot lets its keys go, so the press reaches that program (`Ctrl+Shift+S` stays its «Save as»),
and takes them back when it leaves. «Only in» with an empty list means nowhere. The same setting, with
the same `apps_mode` and `apps` in `settings.json`, is in LuxMorph.

They are kept in `%APPDATA%\LuxShot\settings.json`, the log in `%APPDATA%\LuxShot\logs`. «Start with
Windows» is the usual `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` entry.

## Updates

Settings → About → «Check for updates» asks GitHub for the latest release (`api.github.com/repos/timaTyannn/LuxShot/releases/latest`, nothing sent but the request). When it is newer, «Update to X» downloads its portable exe, checks it against the SHA-256 GitHub gives, puts it in place of the running exe (an installed copy keeps its folder, shortcuts and «Apps» entry) and restarts. By default the check also runs quietly when the settings window opens; switch it off with «Check when the settings open». If the folder cannot be written, download the release by hand. An apricot dot on the «Settings» tab says a new version is waiting. Copies from 0.4.0 on update themselves; 0.3.x and older need one download by hand.

## Text recognition languages

LuxShot uses the OCR that comes with Windows language packs. If the settings show no OCR languages, or
a language is missing, add it in Windows: *Settings → Time & language → Language & region → Add a
language*, or in PowerShell as administrator, for example for Russian:

```powershell
Add-WindowsCapability -Online -Name "Language.OCR~~~ru-RU~0.0.1.0"
```

## Build from source

You need [Rust](https://rustup.rs) 1.90 or later with the MSVC toolchain (Visual Studio Build Tools,
«Desktop development with C++») and [Bun](https://bun.sh) 1.2 or later. The pages are React with
Tailwind CSS, built by Vite; the shell is Tauri 2 in Rust.

```powershell
bun install
bun run tauri dev
```

`bun run tauri dev` starts LuxShot with the pages served live. The pages alone run in a browser too:
`bun run dev`, then open `http://127.0.0.1:1430/settings.html` or `/shot.html` (a drawn demo desktop,
nothing is captured).

The release exe:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-release.ps1
```

It lands in `release\` (GitHub shows each release file's SHA-256). The script rewrites the build machine's paths out of the
binary and checks that none are left. Add `-Installer` for an NSIS installer as well (Tauri downloads
the NSIS tools on first use).

Checks:

```powershell
bun test
bun test --coverage
bun run typecheck
cd src-tauri
cargo test
cargo clippy --all-targets -- -D warnings
```

`bun test` checks the pages' logic without a browser: the words in both languages, key recording, the
panels' layout around the area, the keycaps, icons and colours (React components rendered to markup;
`bun test --coverage` shows it covers those modules fully). `cargo test` drives the shell on tauri's mock runtime, with no window and no
screen capture: saving in each format, refusals, text recognition on a blank area, tables from word
boxes and the clipboard's HTML, how monitors are grouped, the frame protocol, pins, the settings file,
the «where the keys work» rule, updates (comparing versions, the file to take, the notes in your
language, swapping the exe), the overlay's priority and its undo, and the global keys (on
Ctrl+Alt+Shift+F24, so nothing of yours is taken).
What needs a real screen (freezing the monitor, the clipboard, the dialogs) is checked by hand.

## How it is put together

| Path | What |
|---|---|
| `src-tauri/src/main.rs` | the app: tray, settings window, commands |
| `src-tauri/src/screenshot.rs` | freezing the monitors, the overlay windows, saving, pins, OCR |
| `src-tauri/src/table.rs` | tables in recognised text: rows, columns, TSV and HTML |
| `src-tauri/src/settings.rs`, `hotkeys.rs` | the settings file and the global keys |
| `src-tauri/src/update.rs` | updates from GitHub: check, download, SHA-256, swap |
| `src-tauri/src/boost.rs` | the overlay's priority on the processor and the video card |
| `src-tauri/src/apps.rs` | where the keys work: the program in front, the programs open now |
| `src-tauri/src/clipboard.rs`, `win.rs` | the clipboard, dialogs, autostart, one running copy |
| `src/shot/` | the overlay: `engine.ts` draws the frozen frame, the darkening and the mark-up without React (the frame is a picture shown once, the marks a canvas the size of the area), `Overlay.tsx` is the panels and toasts |
| `src/pin/` | a pinned picture |
| `src/settings/` | the settings window: `App.tsx` the window and the capture tab, `SettingsTab.tsx` the settings tab, `parts.tsx` and `tabs.ts` the controls and the tabs |
| `src/common/` | words in both languages, key recording, the Tailwind theme, icons, keys, colours, the panels' layout |
| `scripts/` | the release build, the icon drawing |
| `docs/screenshots/` | the pictures in this README, taken from the demo pages |

The frozen frames go from Rust to the overlays as plain BMPs over LuxShot's own `luxshot://` protocol,
never as base64 through IPC, so even a 4K monitor appears at once. Monitors with the same scale share one
overlay over their common rectangle (an area can cross between them); a monitor with another scale gets
an overlay of its own, so nothing is drawn at the wrong scale.

## Credits

- The behaviour of the overlay follows [Snow Shot](https://github.com/mg-chao/snow-shot). Snow Shot is
  GPL-3.0; no code was taken from it, LuxShot is written from scratch.
- The tool column beside the area and the action row under it follow the layout of Lightshot.
- LuxShot grew out of Lux, a personal assistant, and keeps its look.
- Fonts: [Geologica](https://github.com/googlefonts/geologica) and [IBM Plex Mono](https://github.com/IBM/plex),
  both under the SIL Open Font License 1.1 (`src/assets/fonts`).

## License

[MIT](LICENSE). The fonts keep their own licence (OFL 1.1).
