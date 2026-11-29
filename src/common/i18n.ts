/**
 * The interface's words in Russian and English. The shell resolves «auto» and tells each page its
 * language (`ShotInfo.lang`, `settings_get().lang`, `pin_info().lang`); a page opened in a plain
 * browser (`npm run dev`) follows the browser.
 */
export type Lang = "ru" | "en";

const D = {
  // the overlay: choosing
  hintDrag: ["тяни — область", "drag for an area"],
  hintClick: ["щелчок — окно", "click for a window"],
  hintScreen: ["весь экран", "full screen"],
  hintColor: ["цвет пикселя", "pixel colour"],
  hintCancel: ["отмена", "cancel"],
  hintAll: ["все экраны", "all screens"],
  // the overlay: the panel
  toolArrow: ["Стрелка", "Arrow"],
  toolRect: ["Рамка", "Frame"],
  toolMarker: ["Маркер", "Marker"],
  toolPen: ["Фломастер", "Pen"],
  toolText: ["Текст", "Text"],
  toolBlur: ["Размытие", "Blur"],
  toolStep: ["Шаг с номером", "Numbered step"],
  undo: ["Отменить", "Undo"],
  actOcr: ["Текст с картинки", "Text from picture"],
  actPin: ["Прикрепить поверх окон", "Pin over windows"],
  actSave: ["Сохранить", "Save"],
  actSaveKeys: ["CTRL+S, как: CTRL+SHIFT+S", "CTRL+S, as: CTRL+SHIFT+S"],
  actCopy: ["Копировать", "Copy"],
  close: ["Закрыть", "Close"],
  // the overlay: toasts
  ocrDone: ["Текст скопирован", "Text copied"],
  tableDone: ["Таблица скопирована", "Table copied"],
  asText: ["Текстом", "As text"],
  asTextDone: ["Строками, без таблицы", "As lines, no table"],
  ocrNone: ["Текст не найден", "No text found"],
  ocrNoneLine: ["Выдели крупнее или ближе к тексту", "Select a bigger area, closer to the text"],
  show: ["Показать", "Show"],
  retry: ["Повторить", "Retry"],
  failCopy: ["Не скопировалось", "Not copied"],
  failSave: ["Не сохранилось", "Not saved"],
  failPin: ["Не прикрепилось", "Not pinned"],
  failOcr: ["Не прочиталось", "Not read"],
  failOther: ["Не вышло", "Did not work"],
  // the pin
  pinSaved: ["Сохранено", "Saved"],
  pinCopied: ["Скопировано", "Copied"],
  pinFull: ["100 %", "100 %"],
  // the settings
  subtitle: ["скриншоты", "screenshots"],
  lead: [
    "Живёт в трее. Клавиша замораживает все мониторы, дальше выделяешь и размечаешь.",
    "Lives in the tray. A key freezes every monitor, then you select and mark up.",
  ],
  howTo: ["КАК СНЯТЬ", "CAPTURE"],
  modeArea: ["Область", "Area"],
  modeAreaLine: ["Выдели часть экрана, потом разметка.", "Drag over the screen, then mark it up."],
  modeWindow: ["Окно", "Window"],
  modeWindowLine: ["Щёлкни по окну, оно снимется целиком.", "Click a window to take it whole."],
  modeScreen: ["Весь экран", "Full screen"],
  modeScreenLine: ["Монитор, на котором сейчас мышь.", "The monitor the mouse is on."],
  modeOcr: ["Текст с экрана", "Text from screen"],
  modeOcrLine: ["Выдели область, её текст уйдёт в буфер.", "Select an area, its text is copied."],
  keyNone: ["НЕ ЗАДАНА", "NOT SET"],
  keyChange: ["Изменить", "Change"],
  keySet: ["Задать", "Set"],
  keyListen: ["Нажми сочетание", "Press the keys"],
  keyListenHint: ["ESC отмена, BACKSPACE убрать", "ESC cancel, BACKSPACE clear"],
  keyTaken: ["Занята другой программой", "Taken by another program"],
  keyNeedsModifier: ["Нужен Ctrl, Alt или Win", "Needs Ctrl, Alt or Win"],
  keyDuplicate: ["Уже стоит на «{0}»", "Already used for «{0}»"],
  take: ["Снять", "Take"],
  takeArea: ["Снять область", "Capture area"],
  takeWindow: ["Снять окно", "Capture window"],
  takeScreen: ["Снять экран", "Capture screen"],
  takeOcr: ["Снять текст", "Capture text"],
  takeLine: ["Окно настроек спрячется, чтобы не попасть в снимок.", "The settings hide so they stay out of the picture."],
  after: ["ПОСЛЕ СНИМКА", "AFTER CAPTURE"],
  afterPanel: ["Панель разметки", "Mark-up panel"],
  afterCopy: ["Сразу в буфер", "Straight to the clipboard"],
  afterSave: ["Сразу в файл", "Straight to a file"],
  format: ["ФОРМАТ ФАЙЛА", "FILE FORMAT"],
  formatLine: ["В буфер всегда идёт PNG.", "The clipboard always gets a PNG."],
  color: ["ЦВЕТ РАЗМЕТКИ", "MARK-UP COLOUR"],
  colorLine: ["Запоминается последний", "The last one is kept"],
  folder: ["КУДА СОХРАНЯТЬ", "SAVE TO"],
  folderChange: ["Изменить", "Change"],
  folderOpen: ["Открыть", "Open"],
  folderReset: ["По умолчанию", "Default"],
  fileName: ["Сохраняется сразу, без окна: «{0}»", "Saved at once, no dialog: “{0}”"],
  system: ["СИСТЕМА", "SYSTEM"],
  apps: ["ГДЕ РАБОТАЮТ КЛАВИШИ", "WHERE THE KEYS WORK"],
  appsLine: ["Клавиши снимков: во всех программах или только в части из них.", "The capture keys: in every program, or only in some."],
  appsAll: ["Везде", "Everywhere"],
  appsExcept: ["Везде, кроме", "Everywhere but"],
  appsOnly: ["Только в", "Only in"],
  appsExceptLine: ["В этих программах клавиша достанется самой программе: Ctrl+Shift+S там останется «Сохранить как».", "In these programs the key goes to the program itself: Ctrl+Shift+S stays its «Save as»."],
  appsOnlyLine: ["Клавиши снимков работают только в этих программах, в остальных достаются им самим.", "The capture keys work only in these programs; in the rest the keys go to the program itself."],
  appsEmpty: ["Список пуст: добавь программу.", "The list is empty: add a program."],
  appsAdd: ["Добавить из открытых", "Add from the open ones"],
  appsAddHide: ["Скрыть открытые", "Hide the open ones"],
  appsPick: ["Выбрать .exe", "Choose an .exe"],
  appsNoneOpen: ["Открытых программ не видно.", "No open programs to show."],
  appsRemove: ["Убрать", "Remove"],
  appsListed: ["в списке", "listed"],
  // the tabs and the settings tab
  tabCapture: ["СНИМОК", "CAPTURE"],
  tabSettings: ["НАСТРОЙКИ", "SETTINGS"],
  setTitle: ["настройки", "settings"],
  setLead: ["Живёт в трее: снимок по клавише, из меню значка или из этого окна.", "Lives in the tray: capture with a key, from the icon's menu or from this window."],
  ocrTitle: ["РАСПОЗНАВАНИЕ ТЕКСТА", "TEXT RECOGNITION"],
  ocrLine: ["Языки берутся из языковых пакетов Windows: Параметры → Время и язык → Язык и регион.", "The languages come from Windows language packs: Settings → Time & language → Language & region."],
  about: ["О ПРОГРАММЕ", "ABOUT"],
  aboutLine: ["Открытый код, лицензия MIT. Шрифты Geologica и IBM Plex Mono (OFL 1.1).", "Open source, MIT licence. The Geologica and IBM Plex Mono fonts (OFL 1.1)."],
  source: ["Исходный код", "Source code"],
  version: ["Версия", "Version"],
  updCheck: ["Проверить обновления", "Check for updates"],
  updChecking: ["Проверяю…", "Checking…"],
  updLatest: ["У тебя последняя версия", "You have the latest version"],
  updAvailable: ["Доступна версия {0}", "Version {0} is available"],
  updInstall: ["Обновить до {0}", "Update to {0}"],
  updNotes: ["Что нового", "What's new"],
  updDownloading: ["Скачиваю: {0} %", "Downloading: {0} %"],
  updRestarting: ["Перезапускаю…", "Restarting…"],
  updDone: ["Обновлено до {0}", "Updated to {0}"],
  updAuto: ["Проверять при открытии настроек", "Check when the settings open"],
  updLine: ["Новые версии берутся из релизов на GitHub и сверяются по SHA-256.", "New versions come from the GitHub releases and are checked by SHA-256."],
  footBack: ["НАЗАД", "BACK"],
  autostart: ["Запускать вместе с Windows", "Start with Windows"],
  language: ["Язык", "Language"],
  langAuto: ["Как в Windows", "System"],
  ocrLang: ["Язык текста", "Text language"],
  ocrAuto: ["Языки Windows", "Windows languages"],
  ocrNoPacks: ["Нет языков OCR в Windows", "Windows has no OCR languages"],
  footSelect: ["ВЫБРАТЬ", "SELECT"],
  footTake: ["СНЯТЬ", "TAKE"],
  footHide: ["СВЕРНУТЬ В ТРЕЙ", "TO THE TRAY"],
  quit: ["Выйти из LuxShot", "Quit LuxShot"],
  minimize: ["Свернуть", "Minimise"],
  hideToTray: ["Свернуть в трей", "Hide to the tray"],
  errorTitle: ["Не получилось", "Something went wrong"],
} as const;

export type Key = keyof typeof D;

let lang: Lang = typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("ru") ? "ru" : "en";

export function setLang(code: string | undefined): void {
  lang = code === "ru" ? "ru" : "en";
  if (typeof document !== "undefined") document.documentElement.lang = lang;
}

export function getLang(): Lang {
  return lang;
}

/** The word for `key`; `{0}`, `{1}` are filled from `args`. */
export function t(key: Key, ...args: Array<string | number>): string {
  const pair = D[key];
  const text: string = lang === "ru" ? pair[0] : pair[1];
  return args.reduce<string>((s, a, i) => s.replace(`{${i}}`, String(a)), text);
}

/** «1 строка, 2 строки, 5 строк» / «1 line, 2 lines». */
export function lines(n: number): string {
  if (lang === "en") return `${n === 1 ? "line" : "lines"}`;
  const a = n % 10;
  const b = n % 100;
  return a === 1 && b !== 11 ? "строка" : a >= 2 && a <= 4 && (b < 12 || b > 14) ? "строки" : "строк";
}

/** «5 строк», «3 столбца» / «5 rows», «1 column»: the word after a number. */
export function words(n: number, kind: "row" | "column"): string {
  if (lang === "en") return n === 1 ? kind : `${kind}s`;
  const forms = kind === "row" ? ["строка", "строки", "строк"] : ["столбец", "столбца", "столбцов"];
  const a = n % 10;
  const b = n % 100;
  return a === 1 && b !== 11 ? forms[0] : a >= 2 && a <= 4 && (b < 12 || b > 14) ? forms[1] : forms[2];
}

/** Every key has both languages (the test checks it). */
export function missing(): string[] {
  return Object.entries(D)
    .filter(([, v]) => !v[0] || !v[1])
    .map(([k]) => k);
}
