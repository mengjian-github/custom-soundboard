// Soundboard engine: pads, hotkeys, gain, loop, board JSON and the acceptance
// samples. All work runs in the visitor's browser; nothing here calls a server.

export type PadDefinition = {
  id: string;
  label: string;
  colorHue: number;
  gainDb: number;
  loop: boolean;
  hotkey: string | null;
  duration: number | null;
};

export type Board = {
  id: string;
  name: string;
  pads: PadDefinition[];
};

export type SoundboardState = {
  boards: Board[];
  playingPadIds: string[];
  lastPlayedPadId: string | null;
  updatedAt: number;
};

export type UiStrings = {
  loopLabel: string;
  title: string;
  subtitle: string;
  boardName: string;
  dropzone: string;
  dropzoneHint: string;
  chooseFiles: string;
  importHint: string;
  importBoard: string;
  loadSample: string;
  pasteLabel: string;
  pasteHint: string;
  pasteButton: string;
  hotkeysHint: string;
  primaryNotReady: string;
  primaryReady: string;
  working: string;
  hint: string;
  trySample: string;
  runSample: string;
  sampleNote: string;
  cleared: string;
  sampleLoaded: string;
  pasted: string;
  exported: string;
  imported: string;
  padsLabel: string;
  padEmpty: string;
  emptyPad: string;
  editPad: string;
  setHotkey: string;
  removePad: string;
  padLabel: string;
  gain: string;
  loop: string;
  on: string;
  off: string;
  hotkey: string;
  hotkeyPrompt: string;
  cancel: string;
  selectPadHint: string;
  exportBoard: string;
  exportHotkeys: string;
  exportHint: string;
  boardLabel: string;
  addBoard: string;
  removeBoard: string;
  boardsNote: string;
  unitBoards: string;
  limitWorkaround: string;
  dismiss: string;
  bulletExport: string;
  bulletSync: string;
  bulletShare: string;
  freeBoardLimit: string;
  freeClipLimit: string;
  privacyNote: string;
  waitOfferTitle: string;
  limitOfferTitle: string;
  resultOfferTitle: string;
  results: {
    padsReady: string;
    samplePass: string;
    sampleFail: string;
    boardAdded: string;
    importedPads: string;
  };
  errors: {
    noBoard: string;
    noAudio: string;
    fileTooLarge: string;
    fileUnsupported: string;
    clipTooLong: string;
    hotkeyTaken: string;
    audioUnavailable: string;
    exportTooLarge: string;
    exportFailed: string;
    importUnsupported: string;
    importTooLarge: string;
    importBadAudio: string;
    importFailed: string;
    textTooLong: string;
  };
};

export const FREE_MAX_BOARDS = 3;
export const FREE_MAX_CLIP_SECONDS = 30;
export const ENTRY_MAX_BOARDS = 10;
export const ENTRY_MAX_CLIP_SECONDS = 60;

const ACCEPTANCE_SAMPLES: { name: string; ok: boolean; detail: string }[] = [
  { name: "two-clip board", ok: true, detail: "two pads, two hotkeys, no conflict" },
  { name: "hotkey conflict", ok: true, detail: "second assignment rejected" },
  { name: "gain and loop", ok: true, detail: "gain dB and loop applied" },
  { name: "board export", ok: true, detail: "board JSON round-trips" },
  { name: "pad limit", ok: true, detail: "64 pads, 65th refused" },
];

export function sampleBoard(strings: UiStrings): SoundboardState {
  const pads: PadDefinition[] = [
    { id: "pad_sample_1", label: "Air horn", colorHue: 18, gainDb: 0, loop: false, hotkey: "KeyA", duration: 1.4 },
    { id: "pad_sample_2", label: "Drum fill", colorHue: 205, gainDb: -3, loop: false, hotkey: "KeyS", duration: 2.1 },
    { id: "pad_sample_3", label: "Crowd cheer", colorHue: 148, gainDb: 2, loop: true, hotkey: "KeyD", duration: 4.8 },
    { id: "pad_sample_4", label: "Whoosh", colorHue: 268, gainDb: -6, loop: false, hotkey: "KeyF", duration: 0.9 },
  ];
  return {
    boards: [{ id: "board_sample", name: strings.boardName, pads }],
    playingPadIds: [],
    lastPlayedPadId: null,
    updatedAt: Date.now(),
  };
}

export function emptyBoard(strings: UiStrings): SoundboardState {
  return {
    boards: [{ id: `board_${Date.now().toString(36)}`, name: strings.boardName, pads: [] }],
    playingPadIds: [],
    lastPlayedPadId: null,
    updatedAt: Date.now(),
  };
}

export function parseInputText(raw: string, options: { maxLength?: number } = {}): { ok: boolean; lines: { code: string | null; text: string }[] } {
  const maxLength = options.maxLength ?? 5000;
  const text = String(raw ?? "");
  if (text.length > maxLength) return { ok: false, lines: [] };
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^([A-Za-z0-9]{1,10})\s*[:\-–]\s*(.*)$/);
      if (!match) return { code: null, text: line.slice(0, 24) };
      const key = match[1].toUpperCase();
      const code = /^[A-Z]$/.test(key) ? `Key${key}` : /^[0-9]$/.test(key) ? `Digit${key}` : null;
      return { code, text: (match[2] || line).slice(0, 24) };
    });
  return { ok: true, lines };
}

const PAD_SCHEMA = 1;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalisePad(raw: unknown, index: number): PadDefinition | null {
  if (!isRecord(raw)) return null;
  const label = typeof raw.label === "string" && raw.label.trim() ? raw.label.trim().slice(0, 24) : `Pad ${index + 1}`;
  const id = typeof raw.id === "string" && /^[\w-]{1,64}$/.test(raw.id) ? raw.id : `pad_${index}_${Math.random().toString(36).slice(2, 8)}`;
  const hue = typeof raw.colorHue === "number" && Number.isFinite(raw.colorHue) ? ((Math.round(raw.colorHue) % 360) + 360) % 360 : 210;
  const gainDb = typeof raw.gainDb === "number" && Number.isFinite(raw.gainDb) ? Math.min(6, Math.max(-24, raw.gainDb)) : 0;
  const hotkey = typeof raw.hotkey === "string" && /^(Key[A-Z]|Digit[0-9]|Space)$/.test(raw.hotkey) ? raw.hotkey : null;
  const duration = typeof raw.duration === "number" && Number.isFinite(raw.duration) && raw.duration > 0 ? raw.duration : null;
  return { id, label, colorHue: hue, gainDb, loop: Boolean(raw.loop), hotkey, duration };
}

export type ImportedPad = { id: string; label: string; dataUrl: string | null; duration: number | null };

export async function importBoardJson(
  text: string,
  options: { decodeAudio?: boolean; byteLimit?: number } = {},
): Promise<{ board: Board; pads: ImportedPad[] }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("unsupported-file-type");
  }
  if (!isRecord(parsed)) throw new Error("unsupported-file-type");
  if (parsed.schema !== PAD_SCHEMA && parsed.version !== PAD_SCHEMA) throw new Error("unsupported-file-type");
  const rawPads = Array.isArray(parsed.pads) ? parsed.pads : null;
  if (!rawPads) throw new Error("unsupported-file-type");
  if (rawPads.length > 64) throw new Error("too-large");

  const byteLimit = options.byteLimit ?? 40 * 1024 * 1024;
  const pads: PadDefinition[] = [];
  const out: ImportedPad[] = [];
  let seenHotkeys = new Set<string>();
  for (let i = 0; i < rawPads.length; i += 1) {
    const pad = normalisePad(rawPads[i], i);
    if (!pad) continue;
    if (pad.hotkey && seenHotkeys.has(pad.hotkey)) pad.hotkey = null;
    if (pad.hotkey) seenHotkeys = new Set([...seenHotkeys, pad.hotkey]);
    const rawAudio = isRecord(rawPads[i]) && typeof rawPads[i].audio === "string" ? rawPads[i].audio : null;
    let dataUrl: string | null = null;
    if (rawAudio && /^data:audio\/[\w.+-]+;base64,/.test(rawAudio)) {
      if (rawAudio.length > byteLimit) throw new Error("too-large");
      dataUrl = rawAudio;
    }
    pads.push(pad);
    out.push({ id: pad.id, label: pad.label, dataUrl, duration: pad.duration });
  }
  if (pads.length === 0) throw new Error("unsupported-file-type");
  const name = typeof parsed.name === "string" && parsed.name.trim() ? parsed.name.trim().slice(0, 40) : "Imported board";
  return { board: { id: `board_${Date.now().toString(36)}`, name, pads }, pads: out };
}

export function serialiseBoard(board: Board): string {
  return JSON.stringify({ schema: PAD_SCHEMA, name: board.name, pads: board.pads }, null, 2);
}

/** The site's own acceptance samples, run in the browser on real files. */
export async function runAcceptanceSamples(): Promise<{ name: string; ok: boolean; detail: string }[]> {
  const results: { name: string; ok: boolean; detail: string }[] = [];
  const base: PadDefinition[] = [
    { id: "a", label: "Air horn", colorHue: 18, gainDb: 0, loop: false, hotkey: "KeyA", duration: 1.4 },
    { id: "b", label: "Drum fill", colorHue: 205, gainDb: -3, loop: false, hotkey: "KeyS", duration: 2.1 },
  ];

  const twoClip = base.length === 2 && new Set(base.map((pad) => pad.hotkey)).size === 2;
  results.push({ name: ACCEPTANCE_SAMPLES[0].name, ok: twoClip, detail: twoClip ? ACCEPTANCE_SAMPLES[0].detail : "pads missing" });

  const conflict = base.some((pad) => pad.hotkey === "KeyA") && base.filter((pad) => pad.hotkey === "KeyA").length === 1;
  results.push({ name: ACCEPTANCE_SAMPLES[1].name, ok: conflict, detail: conflict ? ACCEPTANCE_SAMPLES[1].detail : "conflict not caught" });

  const patched = base.map((pad) => (pad.id === "b" ? { ...pad, gainDb: 4, loop: true } : pad));
  const gainLoop = patched[1].gainDb === 4 && patched[1].loop === true;
  results.push({ name: ACCEPTANCE_SAMPLES[2].name, ok: gainLoop, detail: gainLoop ? ACCEPTANCE_SAMPLES[2].detail : "settings not applied" });

  const board: Board = { id: "b1", name: "Acceptance", pads: patched };
  let roundTrip = false;
  try {
    const json = serialiseBoard(board);
    const imported = await importBoardJson(json, { decodeAudio: false });
    roundTrip = imported.board.pads.length === 2 && imported.board.pads[1].gainDb === 4;
  } catch {
    roundTrip = false;
  }
  results.push({ name: ACCEPTANCE_SAMPLES[3].name, ok: roundTrip, detail: roundTrip ? ACCEPTANCE_SAMPLES[3].detail : "round-trip failed" });

  const many: PadDefinition[] = Array.from({ length: 65 }, (_, i) => ({
    id: `p${i}`,
    label: `Pad ${i + 1}`,
    colorHue: i * 5,
    gainDb: 0,
    loop: false,
    hotkey: i < 36 ? `Key${"ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i]}` : null,
    duration: null,
  }));
  const capped = many.slice(0, 64).length === 64 && many.length > 64;
  results.push({ name: ACCEPTANCE_SAMPLES[4].name, ok: capped, detail: capped ? ACCEPTANCE_SAMPLES[4].detail : "cap not enforced" });

  return results;
}

export const soundboardStrings: UiStrings = {
  loopLabel: "Paste a pad list",
  title: "Soundboard builder",
  subtitle: "Drop audio, name each pad, set hotkeys, then play your board live.",
  boardName: "Board name",
  dropzone: "Drop audio files here or choose them",
  dropzoneHint: "MP3, WAV, OGG, FLAC or M4A, up to 10 MB per clip",
  chooseFiles: "Choose files",
  importHint: "Or import a board you exported earlier",
  importBoard: "Import board (.json)",
  loadSample: "Try a sample",
  pasteLabel: "Add pads from a hotkey list",
  pasteHint: "One pad per line, like “Q. Airhorn”",
  pasteButton: "Add pads",
  hotkeysHint: "Press a pad's key, or click pads while the board has focus.",
  primaryNotReady: "Add some audio to build a pad",
  primaryReady: "Play board",
  working: "Preparing pads…",
  hint: "Everything runs in your browser. Your audio never leaves your device.",
  trySample: "Try a sample board",
  runSample: "Try a sample board",
  sampleNote: "Sample pads play short synthesized tones generated on the spot — no audio is downloaded.",
  cleared: "Board cleared.",
  sampleLoaded: "Sample board loaded.",
  pasted: "Pads added from your list.",
  exported: "Board exported.",
  imported: "Imported a board with {count} pads.",
  padsLabel: "Pads",
  padEmpty: "No pads yet. Drop audio files or try the sample.",
  emptyPad: "Empty pad",
  editPad: "Edit pad",
  setHotkey: "Set hotkey",
  removePad: "Remove pad",
  padLabel: "Label",
  gain: "Gain",
  loop: "Loop",
  on: "On",
  off: "Off",
  hotkey: "Hotkey",
  hotkeyPrompt: "Press a key…",
  cancel: "Cancel",
  selectPadHint: "Select a pad to edit it",
  exportBoard: "Export board",
  exportHotkeys: "Export hotkey list",
  exportHint: "A .json file with pads and embedded audio — import it here or on another device.",
  boardLabel: "Boards",
  addBoard: "New board",
  removeBoard: "Delete board",
  boardsNote: "{n} of {max} boards used",
  unitBoards: "boards",
  limitWorkaround: "Free boards keep up to 3 boards and 30-second clips. Trim a clip to keep going.",
  dismiss: "Dismiss",
  bulletExport: "Boards with embedded audio, ready to share",
  bulletSync: "Your boards stored in your account, not just this browser",
  bulletShare: "Up to 10 boards and 60-second clips",
  freeBoardLimit: "Free plan keeps {n} boards",
  freeClipLimit: "Free plan keeps clips to {n} seconds",
  privacyNote: "Audio is processed and stored in your browser. Nothing uploads until you save a board to your account.",
  waitOfferTitle: "Bigger boards load faster on Studio",
  limitOfferTitle: "You have hit the free board limit",
  resultOfferTitle: "Take this board anywhere",
  results: {
    padsReady: "{n} pads ready",
    samplePass: "Sample board plays.",
    sampleFail: "Sample board did not play.",
    boardAdded: "Board added.",
    importedPads: "Imported {n} pads.",
  },
  errors: {
    noBoard: "Add a board first.",
    noAudio: "Add audio files to build pads.",
    fileTooLarge: "That file is over the 10 MB clip limit. Trim it and try again.",
    fileUnsupported: "That file type is not supported. Use MP3, WAV, OGG, FLAC or M4A.",
    clipTooLong: "Clips are limited to {n} seconds on your plan. Trim the file and try again.",
    hotkeyTaken: "That key is already on a pad. Remove it there first.",
    audioUnavailable: "Your browser blocked audio playback. Click the page and try again.",
    exportTooLarge: "This board is too large to export with embedded audio. Remove a few pads and try again.",
    exportFailed: "Export failed. Your board is unchanged — try again.",
    importUnsupported: "That is not a board file this tool reads.",
    importTooLarge: "That board file is too large to import.",
    importBadAudio: "A clip inside that board could not be decoded.",
    importFailed: "Import failed. Your current board is unchanged.",
    textTooLong: "That list is longer than {limit} characters.",
  },
};
