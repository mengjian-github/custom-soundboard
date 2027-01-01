"use client";

import { makeEffect, MicPad, TrimPad } from "./LocalAudio";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { PadDefinition, SoundboardState, UiStrings } from "@/lib/soundboard";
import { emptyBoard, importBoardJson, serialiseBoard, parseInputText, runAcceptanceSamples, sampleBoard } from "@/lib/soundboard";
import { track } from "@/lib/shipsite-events";
import { useShipsitePlan, useShipsiteStorage } from "@/lib/shipsite-store";
import { PaywallMoments, OfferCard, WaitCompare, LimitCard, type PaywallMoment, type PaywallOffer } from "@/components/Paywall";

type FileRow = {
  padId: string;
  name: string;
  size: number;
  duration: number | null;
  status: "loading" | "ready" | "error";
  error: string | null;
};

type Phase = "idle" | "loading" | "working" | "done";

type Props = {
  strings: UiStrings;
  projectId?: string;
  entryOffer: PaywallOffer;
  freePlanLabel: string;
  entryPlanLabel: string;
  freeMaxBoards: number;
  entryMaxBoards: number;
};

const MAX_BYTES = 50 * 1024 * 1024;
const FREE_MAX_BOARDS = 1;
const FREE_MAX_CLIP_SECONDS = 120;
const KEY_GLYPH: Record<string, string> = {
  Digit1: "1", Digit2: "2", Digit3: "3", Digit4: "4", Digit5: "5", Digit6: "6", Digit7: "7", Digit8: "8",
  Digit9: "9", Digit0: "0",
  KeyA: "A", KeyB: "B", KeyC: "C", KeyD: "D", KeyE: "E", KeyF: "F", KeyG: "G", KeyH: "H", KeyI: "I",
  KeyJ: "J", KeyK: "K", KeyL: "L", KeyM: "M", KeyN: "N", KeyO: "O", KeyP: "P", KeyQ: "Q", KeyR: "R",
  KeyS: "S", KeyT: "T", KeyU: "U", KeyV: "V", KeyW: "W", KeyX: "X", KeyY: "Y", KeyZ: "Z",
  Space: "Space",
};

function shortLabel(code: string): string {
  return KEY_GLYPH[code] ?? code.replace(/^Key/, "").replace(/^Digit/, "");
}

function formatClock(seconds: number | null): string {
  if (!seconds || !Number.isFinite(seconds)) return "";
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function padHue(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return hash % 360;
}

function audioMimeFor(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".wav") || lower.endsWith(".wave")) return "audio/wav";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".m4a")) return "audio/mp4";
  if (lower.endsWith(".aac")) return "audio/aac";
  if (lower.endsWith(".ogg") || lower.endsWith(".oga")) return "audio/ogg";
  if (lower.endsWith(".webm")) return "audio/webm";
  if (lower.endsWith(".flac")) return "audio/flac";
  return "audio/mpeg";
}

function extensionOf(name: string): string {
  const parts = name.split(".");
  return parts.length > 1 ? parts.pop()!.toLowerCase() : "";
}

function decodeWithWebAudio(buffer: ArrayBuffer): Promise<AudioBuffer> {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return Promise.reject(new Error("no-audio-context"));
  const ctx = new Ctor();
  return new Promise<AudioBuffer>((resolve, reject) => {
    try {
      const done = (value: AudioBuffer) => { void ctx.close().catch(() => {}); resolve(value); };
      const fail = (error: unknown) => { void ctx.close().catch(() => {}); reject(error); };
      const maybe = (ctx as unknown as { decodeAudioData(a: ArrayBuffer): Promise<AudioBuffer> }).decodeAudioData(buffer);
      if (maybe && typeof maybe.then === "function") maybe.then(done, fail);
      else (ctx as unknown as { decodeAudioData(a: ArrayBuffer, s: (b: AudioBuffer) => void, e: (e: Error) => void): void }).decodeAudioData(buffer, done, fail);
    } catch (error) {
      void ctx.close().catch(() => {});
      reject(error);
    }
  });
}

async function measureDuration(file: File): Promise<number | null> {
  try {
    const buffer = await file.arrayBuffer();
    const audio = await decodeWithWebAudio(buffer);
    return audio.duration;
  } catch {
    try {
      const url = URL.createObjectURL(file);
      const audio = new Audio();
      const duration = await new Promise<number | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), 6000);
        audio.preload = "metadata";
        audio.onloadedmetadata = () => { clearTimeout(timer); resolve(audio.duration); };
        audio.onerror = () => { clearTimeout(timer); resolve(null); };
        audio.src = url;
      });
      URL.revokeObjectURL(url);
      return duration;
    } catch {
      return null;
    }
  }
}

function downloadBlob(blob: Blob, filename: string): string {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return filename;
}

const BOARD_LIMIT = 50 * 1024 * 1024;
const PAD_URL_LIMIT = BOARD_LIMIT;

async function boardBackup(board: SoundboardState["boards"][number], files: ReadonlyMap<string, File>): Promise<Blob> {
  if (!board?.pads.length || board.pads.length > 64) throw new Error("unsupported-file-type");
  const validated = await importBoardJson(serialiseBoard(board), { decodeAudio: false });
  if (validated.pads.length !== board.pads.length) throw new Error("unsupported-file-type");
  const archive = JSON.parse(serialiseBoard(validated.board));
  const seen = new Set<string>();
  let total = 0;
  for (const pad of archive.pads) {
    if (seen.has(pad.id)) throw new Error("unsupported-file-type");
    seen.add(pad.id);
    const file = files.get(pad.id);
    if (!file) {
      if (pad.duration != null) throw new Error("missing-clip");
      continue;
    }
    const type = /^audio\/[\w.+-]+$/.test(file.type) ? file.type : audioMimeFor(file.name);
    const length = 4 * Math.ceil(file.size / 3) + ("data:" + type + ";base64,").length;
    total += length;
    if (length > PAD_URL_LIMIT || total > BOARD_LIMIT) throw new Error("too-large");
    pad.audio = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reader.onabort = () => reject(new Error("read-failed"));
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(file.slice(0, file.size, type));
    });
  }
  const blob = new Blob([JSON.stringify(archive)], { type: "application/json" });
  if (blob.size > BOARD_LIMIT) throw new Error("too-large");
  return blob;
}

async function readBackup(text: string) {
  const payload = await importBoardJson(text, { decodeAudio: true, byteLimit: PAD_URL_LIMIT });
  const files = new Map<string, File>();
  const originals = JSON.parse(text).pads;
  if (payload.pads.length !== originals.length || new Set(payload.pads.map(pad => pad.id)).size !== originals.length) {
    throw new Error("unsupported-file-type");
  }
  for (const [index, pad] of payload.pads.entries()) {
    if (!pad.dataUrl) {
      if (originals[index].audio != null) throw new Error("bad-audio");
      continue;
    }
    const encoded = pad.dataUrl;
    const comma = encoded.indexOf(",");
    const type = encoded.slice(5, comma).split(";")[0];
    let binary: string;
    try { binary = atob(encoded.slice(comma + 1)); }
    catch { throw new Error("bad-audio"); }
    if (!binary.length) throw new Error("bad-audio");
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const clip = new File([bytes], pad.label, { type });
    const duration = await measureDuration(clip);
    if (!duration || !Number.isFinite(duration) || duration<=0 || duration>FREE_MAX_CLIP_SECONDS+0.02) throw new Error("bad-audio");
    pad.duration = duration;
    payload.board.pads[index].duration = duration;
    files.set(pad.id, clip);
  }
  return { payload, files };
}


function fileRowKey(row: FileRow): string {
  return `${row.padId}:${row.name}:${row.size}`;
}

export default function PadGridBuilder({ strings, projectId, entryOffer, freePlanLabel, entryPlanLabel, freeMaxBoards, entryMaxBoards }: Props) {
  const { saveBoards, loadBoards } = useShipsiteStorage();
  const plan = useShipsitePlan();
  const toolId = "pad-grid-builder";
  const uid = useId();
  const fileInputId = `${uid}-files`;
  const boardInputId = `${uid}-board`;
  const hotkeyEditId = `${uid}-hotkey`;

  const [state, setState] = useState<SoundboardState>(() => emptyBoard(strings));
  const [phase, setPhase] = useState<Phase>("idle");
  const [phaseMessage, setPhaseMessage] = useState<string>("");
  const [phaseDetail, setPhaseDetail] = useState<string>("");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedPadId, setSelectedPadId] = useState<string | null>(null);
  const [rows, setRows] = useState<FileRow[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [mode, setMode] = useState<"upload" | "record">("upload");
  const [resultText, setResultText] = useState("");
  const [padNameInput, setPadNameInput] = useState("");
  const [loopInput, setLoopInput] = useState("off");
  const [gainInput, setGainInput] = useState("");
  const [hotkeyInput, setHotkeyInput] = useState("");
  const [editingHotkeyPadId, setEditingHotkeyPadId] = useState<string | null>(null);
  const [isSample, setIsSample] = useState(false);
  const [paywallDismissed, setPaywallDismissed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [startedAt, setStartedAt] = useState(0);
  const [jobMs, setJobMs] = useState(0);

  const audioUrls = useRef(new Map<string, string>());
  const audioElements = useRef(new Map<string, HTMLAudioElement>());
  const objectUrls = useRef<string[]>([]);
  const fileRefs = useRef(new Map<string, File>());
  const retryRef = useRef<(() => void) | null>(null);

  const persistRef = useRef<SoundboardState | null>(null);
  const hydratedRef = useRef(false);

  const maxBoards = plan.tier === "free" ? FREE_MAX_BOARDS : /studio|lifetime/i.test(plan.name) ? 200 : 5;
  const planLocked = state.boards.length >= maxBoards;
  const writeEpoch = useRef(0);
  const [pendingExample, setPendingExample] = useState(false);
  const [clearRequested,setClearRequested]=useState(false);

  const putFile = useCallback((row: FileRow, file: File) => {
    fileRefs.current.set(row.padId, file);
    const previous = audioUrls.current.get(row.padId);
    if (previous) URL.revokeObjectURL(previous);
    const url = URL.createObjectURL(file);
    objectUrls.current.push(url);
    audioUrls.current.set(row.padId, url);
  }, []);

  const revokePad = useCallback((padId: string) => {
    const url = audioUrls.current.get(padId);
    if (url) URL.revokeObjectURL(url);
    audioUrls.current.delete(padId);
    const element = audioElements.current.get(padId);
    if (element) {
      element.pause();
      element.src = "";
      audioElements.current.delete(padId);
    }
    fileRefs.current.delete(padId);
  }, []);

  const persist = useCallback((next: SoundboardState) => {
    const audio = new Map<string,File>();
    for (const board of next.boards) for (const pad of board.pads) {
      const clip = fileRefs.current.get(pad.id);
      if (clip) audio.set(pad.id,clip);
    }
    const snapshot = {...next, playingPadIds:[], audio};
    saveBoards(snapshot, projectId ?? "local");
    persistRef.current = next;
  }, [projectId, saveBoards]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stored = await loadBoards(projectId ?? "local");
        if (cancelled || !stored || persistRef.current || writeEpoch.current) return;
        const audio = (stored as SoundboardState & {audio?: Map<string,File>}).audio;
        const restored: FileRow[]=[];
        if(audio instanceof Map)for(const board of stored.boards)for(const pad of board.pads){
          const file=audio.get(pad.id);
          if(!(file instanceof File))continue;
          const row:FileRow={padId:pad.id, name:file.name, size:file.size, duration:pad.duration??null, status:"ready",error:null};
          putFile(row,file);
          restored.push(row);
        }
        setRows(restored);
        setState({boards:stored.boards, playingPadIds:[], lastPlayedPadId:null, updatedAt:stored.updatedAt});
        setIsSample(false);
        hydratedRef.current = true;
      } catch {
        /* the starter board stays */
      }
    })();
    return () => { cancelled = true; };
  }, [projectId, loadBoards, putFile]);

  const replaceState = useCallback((next: SoundboardState) => {
    setState(next);
    persist(next);
  }, [persist]);

  const clearError = useCallback(() => { retryRef.current = null; setError(null); }, []);

  const addFiles = useCallback(async (files: File[], method: "upload" | "record" = "upload") => {
    clearError();
    retryRef.current = () => { void addFiles(files, method); };
    setNotice(null);
    const accepted: File[] = [];
    const active = state.boards[0];
    if (!active) {
      setError(strings.errors.noBoard);
      return;
    }
    const epoch = writeEpoch.current;
    let count = active.pads.length;
    setPendingExample(false);
    for (const file of files) {
      if (count >= 64) { setError("This board has 64 pads. Remove a pad to add another."); break; }
      const sizeLimit = FREE_MAX_CLIP_SECONDS;
      if (file.size > MAX_BYTES) {
        setError("This file is over 50 MB. Choose a smaller clip.");
        continue;
      }
      if (!/\.(mp3|wav|m4a|aac|ogg|oga|webm|flac)$/i.test(file.name)) {
        setError(strings.errors.fileUnsupported.replace("{name}", file.name).replace("{types}", "MP3, WAV, M4A, OGG"));
        continue;
      }
      const padId = `pad_${Math.random().toString(36).slice(2, 10)}`;

      const row: FileRow = { padId, name: file.name, size: file.size, duration: null, status: "loading", error: null };
      setRows((prev) => [...prev, row]);
      putFile(row, file);

      const duration = await measureDuration(file);
      if (cancelledGuard.current || epoch !== writeEpoch.current || fileRefs.current.get(padId)!==file) { revokePad(padId); return; }
      if (!duration || !Number.isFinite(duration) || duration < 0 || duration > sizeLimit + 0.02) {
        setRows((prev) => prev.filter((item) => item.padId !== padId));
        revokePad(padId);
        setError(!duration || !Number.isFinite(duration) ? "Could not read this audio clip. Choose another file." : strings.errors.clipTooLong.replace("{n}", String(sizeLimit)));
        continue;
      }
      accepted.push(file);
      if (accepted.length === 1) track("tool_start", { tool_id: toolId, method, input_count: 1 });
      count++;
      setRows((prev) => prev.map((item) => (item.padId === padId ? { ...item, duration, status: "ready" } : item)));
      setState((current) => {
        const board = current.boards[0];
        if (!board || board.id!==active.id || board.pads.length>=64) return current;
        const pad: PadDefinition = {
          id: padId,
          label: file.name.replace(/\.[^.]+$/, "").slice(0, 24) || "Pad",
          colorHue: padHue(padId),
          gainDb: 0,
          loop: false,
          hotkey: nextFreeHotkey(board.pads),
          duration,
        };
        const next: SoundboardState = {
          ...current,
          boards: current.boards.map((item, index) => (index === 0 ? { ...item, pads: [...item.pads, pad] } : item)),
          updatedAt: Date.now(),
        };
        persist(next);
        return next;
      });
    }
    if (accepted.length > 0) {
      setIsSample(false);
      track("task_complete", { tool_id: toolId, outcome: "ok", input_count: accepted.length });
    }
  }, [clearError, persist, putFile, revokePad, state.boards, strings.errors]);

  const cancelledGuard = useRef(false);
  useEffect(() => { cancelledGuard.current=false; return () => { cancelledGuard.current = true; }; }, []);

  const handleFiles = useCallback((files: FileList | File[] | null) => {
    if (!files) return;
    const list = Array.from(files);
    if (list.length === 0) return;
    void addFiles(list);
  }, [addFiles]);

  const handlePaste = useCallback((event: React.ClipboardEvent<HTMLElement>) => {
    const files = Array.from(event.clipboardData?.files ?? []);
    if (files.length > 0) {
      event.preventDefault();
      handleFiles(files);
    }
  }, [handleFiles]);

  const removePad = useCallback((padId: string) => {
    revokePad(padId);
    setRows((prev) => prev.filter((row) => row.padId !== padId));
    setState((current) => {
      const board = current.boards[0];
      if (!board) return current;
      const next: SoundboardState = {
        ...current,
        boards: current.boards.map((item, index) => (index === 0 ? { ...item, pads: item.pads.filter((pad) => pad.id !== padId) } : item)),
        updatedAt: Date.now(),
      };
      persist(next);
      return next;
    });
    if (selectedPadId === padId) setSelectedPadId(null);
  }, [persist, revokePad, selectedPadId]);

  const patchPad = useCallback((padId: string, patch: Partial<PadDefinition>) => {
    setState((current) => {
      const next: SoundboardState = {
        ...current,
        boards: current.boards.map((item, index) =>
          index === 0 ? { ...item, pads: item.pads.map((pad) => (pad.id === padId ? { ...pad, ...patch } : pad)) } : item,
        ),
        updatedAt: Date.now(),
      };
      persist(next);
      return next;
    });
  }, [persist]);

  const playPad = useCallback((padId: string) => {
    const url = audioUrls.current.get(padId);
    if (!url) {
      setError("This pad has no clip. Choose an audio file first.");
      return;
    }
    let element = audioElements.current.get(padId);
    if (!element) {
      element = new Audio(url);
      element.preload = "auto";
      audioElements.current.set(padId, element);
    }
    const pad = state.boards[0]?.pads.find((item) => item.id === padId);
    const gain = pad ? Math.pow(10, pad.gainDb / 20) : 1;
    element.volume = Math.min(1, Math.max(0, gain));
    element.loop = Boolean(pad?.loop);
    element.currentTime = 0;
    const playing = element.play();
    if (playing && typeof playing.catch === "function") {
      playing.catch(() => {
        if (audioElements.current.get(padId)!==element) return;
        retryRef.current = () => playPad(padId);
        setState(current => ({...current,playingPadIds:current.playingPadIds.filter(id=>id!==padId)}));
        setError(strings.errors.audioUnavailable);
      });
    }
    setState((current) => ({
      ...current,
      playingPadIds: current.playingPadIds.includes(padId) ? current.playingPadIds : [...current.playingPadIds, padId],
      lastPlayedPadId: padId,
    }));
    const board = state.boards[0];
    if (board) {
      const usedKeys = new Set(board.pads.map((item) => item.hotkey).filter(Boolean));
      track("tool_start", { tool_id: toolId, input_count: 1, input_bytes: fileRefs.current.get(padId)?.size ?? 0 });
      void usedKeys;
    }
  }, [state.boards, strings.errors.audioUnavailable]);

  const pausePad = useCallback((padId: string) => {
    const element = audioElements.current.get(padId);
    if (element) element.pause();
    setState((current) => ({ ...current, playingPadIds: current.playingPadIds.filter((id) => id !== padId) }));
  }, []);

  const stopAll = useCallback(() => {
    for (const element of audioElements.current.values()) element.pause();
    setState((current) => ({ ...current, playingPadIds: [] }));
  }, []);

  const hotkeyUsed = useCallback((code: string, exceptPadId?: string) => {
    const board = state.boards[0];
    if (!board) return false;
    return board.pads.some((pad) => pad.id !== exceptPadId && pad.hotkey === code);
  }, [state.boards]);

  const assignHotkey = useCallback((padId: string, code: string) => {
    if (code === "Escape") {
      setEditingHotkeyPadId(null);
      return;
    }
    if (hotkeyUsed(code, padId)) {
      setError("This hotkey is already used. Press a different key.");
      return;
    }
    clearError();
    patchPad(padId, { hotkey: code });
    setEditingHotkeyPadId(null);
  }, [clearError, hotkeyUsed, patchPad, strings.errors.hotkeyTaken]);

  const clearBoard = useCallback(() => {
    setClearRequested(false);writeEpoch.current++;setPendingExample(false);
    for (const p of state.boards[0].pads) revokePad(p.id);
    setRows(prev=>prev.filter(row=>fileRefs.current.has(row.padId)));
    const empty: SoundboardState = {
      boards: [{ ...state.boards[0], pads: [] },...state.boards.slice(1)],
      playingPadIds: [],
      lastPlayedPadId: null,
      updatedAt: Date.now(),
    };
    replaceState(empty);
    setSelectedPadId(null);
    setIsSample(false);
    setNotice(strings.cleared);
    setTimeout(() => setNotice(null), 4000);
  }, [replaceState, revokePad, state.boards, strings.boardName, strings.cleared]);

  const loadSample = useCallback(() => {
    if(!pendingExample && state.boards.some(b=>b.pads.length>0)){
      setPendingExample(true);
      return;
    }
    setPendingExample(false);
    writeEpoch.current++;
    for (const id of Array.from(audioUrls.current.keys())) revokePad(id);
    setPhase("idle"); setPhaseMessage(""); setSelectedPadId(null); setClearRequested(false);
    const sample = sampleBoard(strings);
    const rows=sample.boards[0].pads.map((pad,i)=>{
      const clip=makeEffect(i,pad.label,pad.duration??1);
      const row:FileRow={padId:pad.id,name:clip.name,size:clip.size,duration:pad.duration??null,status:"ready",error:null};
      putFile(row,clip);
      return row;
    });
    replaceState(sample);setRows(rows);
    setIsSample(true); setError(null);
    setNotice("Sample ready. Tap a pad or press A, S, D or Q to play.");
  }, [replaceState, strings, putFile, revokePad, pendingExample, state.boards]);

  const acceptSample = useCallback(async () => {
    setError(null);
    setPhase("working");
    setPhaseMessage(strings.working);
    setProgress(0);
    setStartedAt(Date.now());
    const results = await runAcceptanceSamples();
    if (cancelledGuard.current) return;
    if (results.every((result) => result.ok)) {
      setPhase("done");
      setPhaseMessage("Sample board data checked.");
      setProgress(100);
      setJobMs(Date.now() - startedAt);
      track("task_complete", { tool_id: toolId, outcome: "ok" });
    } else {
      setPhase("idle");
      setPhaseMessage("");
      const failed = results.find((result) => !result.ok);
      setError(strings.results.sampleFail.replace("{detail}", failed?.detail ?? "unknown"));
      track("task_error", { tool_id: toolId, reason: "sample_failed" });
    }
  }, [strings]);

  const exportBoard = useCallback(async () => {
    clearError();
    retryRef.current = () => { void exportBoard(); };
    setPhase("working");
    setPhaseMessage(strings.working);
    setProgress(10);
    try {
      const blob = await boardBackup(state.boards[0], new Map(fileRefs.current));
      const name = downloadBlob(blob, `${(state.boards[0]?.name ?? "soundboard").replace(/[^\w-]+/g, "-").toLowerCase()}.board.json`);
      setPhase("done");
      setProgress(100);
      setPhaseMessage(strings.exported.replace("{name}", name));
      setJobMs(Date.now() - startedAt);
      track("task_complete", { tool_id: toolId, outcome: "ok", fmt: "json" });
    } catch (err) {
      setPhase("idle");
      setPhaseMessage("");
      setProgress(0);
      setError(err instanceof Error && err.message === "too-large" ? "The board file would exceed 50 MB. Trim clips or remove pads before exporting." : strings.errors.exportFailed);
      track("task_error", { tool_id: toolId, reason: "export_failed" });
    }
  }, [clearError, startedAt, state, strings]);

  const importFile = useCallback(async (file: File) => {
    clearError();
    retryRef.current = () => { void importFile(file); };
    setNotice(null);
    if (file.size > BOARD_LIMIT) {
      setError("Choose a board file of 50 MB or less.");
      return;
    }
    setPhase("working");
    setPhaseMessage(strings.working);
    setProgress(20);
    try {
      const text = await file.text();
      setProgress(55);
      const { payload, files } = await readBackup(text);
      if (cancelledGuard.current) return;
      writeEpoch.current++;
      setSelectedPadId(null); setPendingExample(false); setClearRequested(false);
      for (const padId of Array.from(audioUrls.current.keys())) revokePad(padId);
      payload.pads.forEach((pad) => {
        const decoded = files.get(pad.id);
        if (decoded) putFile({ padId: pad.id, name: pad.label, size: decoded.size, duration: pad.duration ?? null, status: "ready", error: null }, decoded);
      });
      replaceState({ boards: [payload.board], playingPadIds: [], lastPlayedPadId: null, updatedAt: Date.now() });
      setRows(payload.pads.map((pad) => ({ padId: pad.id, name: pad.label, size: files.get(pad.id)?.size ?? 0, duration: pad.duration ?? null, status: "ready", error: null })));
      setPhase("done");
      setProgress(100);
      setPhaseMessage(strings.imported.replace("{count}", String(payload.pads.length)));
      setJobMs(Date.now() - startedAt);
      setIsSample(false);
      track("task_complete", { tool_id: toolId, outcome: "ok", input_count: payload.pads.length });
    } catch (err) {
      setPhase("idle");
      setPhaseMessage("");
      setProgress(0);
      const message = err instanceof Error ? err.message : "failed";
      if (message.startsWith("unsupported-file-type")) setError(strings.errors.importUnsupported);
      else if (message.startsWith("too-large")) setError(strings.errors.importTooLarge);
      else if (message.startsWith("bad-audio")) setError(strings.errors.importBadAudio);
      else setError(strings.errors.importFailed);
      track("task_error", { tool_id: toolId, reason: "import_failed" });
    }
  }, [clearError, putFile, replaceState, revokePad, startedAt, strings]);

  const handleBoardFile = useCallback((file: File | null) => {
    if (file) void importFile(file);
  }, [importFile]);

  const pasteParsed = useCallback((raw: string) => {
    const parsed = parseInputText(raw, { maxLength: 5000 });
    if (!parsed.ok) {
      setError(strings.errors.textTooLong.replace("{limit}", "5000"));
      return;
    }
    const board = state.boards[0];
    if (!board) return;
    const codes = new Set(board.pads.map((pad) => pad.hotkey).filter(Boolean));
    const additions: PadDefinition[] = parsed.lines
      .filter((line) => line.code && !codes.has(line.code))
      .slice(0, 64 - board.pads.length)
      .map((line, index) => ({
        id: `pad_${Date.now().toString(36)}_${index}`,
        label: line.text.slice(0, 24) || (line.code ?? ""),
        colorHue: padHue(line.code ?? ""),
        gainDb: 0,
        loop: false,
        hotkey: line.code,
        duration: null,
      }));
    if (additions.length === 0) {
      setNotice(strings.errors.hotkeyTaken);
      setTimeout(() => setNotice(null), 4000);
      return;
    }
    const next: SoundboardState = {
      ...state,
      boards: state.boards.map((item, index) => (index === 0 ? { ...item, pads: [...item.pads, ...additions] } : item)),
      updatedAt: Date.now(),
    };
    replaceState(next);
    setNotice(strings.pasted.replace("{count}", String(additions.length)));
    setTimeout(() => setNotice(null), 4000);
  }, [replaceState, state, strings]);

  const exportText = useCallback(() => {
    const board = state.boards[0];
    if (!board) return;
    const text = board.pads
      .filter((pad) => pad.hotkey)
      .map((pad) => `${shortLabel(pad.hotkey!)}: ${pad.label}`)
      .join("\n");
    const name = downloadBlob(new Blob([text], { type: "text/plain" }), "hotkeys.txt");
    setNotice(strings.exported.replace("{name}", name));
    setTimeout(() => setNotice(null), 4000);
  }, [state, strings]);

  const addBoard = useCallback(() => {
    if (planLocked) {setError("This plan includes "+maxBoards+(maxBoards===1?" board.":" boards.")+" Export a backup before replacing a board.");return;}
    const board = {
      id: `board_${Math.random().toString(36).slice(2, 10)}`,
      name: `${strings.boardName} ${state.boards.length + 1}`,
      pads: [],
    };
    replaceState({ ...state, boards: [...state.boards, board], updatedAt: Date.now() });
    setNotice(strings.results.boardAdded);
    setTimeout(() => setNotice(null), 4000);
  }, [maxBoards, planLocked, replaceState, state, strings]);

  const selectBoard = useCallback((boardId: string) => {
    const board = state.boards.find((item) => item.id === boardId);
    if (!board) return;
    replaceState({ ...state, boards: [board, ...state.boards.filter((item) => item.id !== boardId)], updatedAt: Date.now() });
  }, [replaceState, state]);

  const removeBoard = useCallback((boardId: string) => {
    if (state.boards.length <= 1) return;
    replaceState({ ...state, boards: state.boards.filter((item) => item.id !== boardId), updatedAt: Date.now() });
  }, [replaceState, state]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (editingHotkeyPadId || event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      const board = state.boards[0];
      if (!board) return;
      const pad = board.pads.find((item) => item.hotkey === event.code);
      if (!pad) return;
      event.preventDefault();
      if (event.repeat) return;
      if (state.playingPadIds.includes(pad.id)) pausePad(pad.id);
      else playPad(pad.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingHotkeyPadId, pausePad, playPad, state.boards, state.playingPadIds]);

  useEffect(() => {
    const elements = Array.from(audioElements.current.values());
    const cleanups = elements.map((element) => {
      const onEnded = () => {
        const id = Array.from(audioElements.current.entries()).find(([, value]) => value === element)?.[0];
        if (id) setState((current) => ({ ...current, playingPadIds: current.playingPadIds.filter((item) => item !== id) }));
      };
      element.addEventListener("ended", onEnded);
      element.addEventListener("pause", onEnded);
      return () => { element.removeEventListener("ended", onEnded); element.removeEventListener("pause", onEnded); };
    });
    return () => cleanups.forEach((fn) => fn());
  }, [state.playingPadIds]);

  useEffect(() => {
    return () => {
      for (const url of objectUrls.current) URL.revokeObjectURL(url);
      objectUrls.current = [];
      for (const element of audioElements.current.values()) { element.pause(); element.src = ""; }
      audioElements.current.clear();
    };
  }, []);

  const board = state.boards[0];
  const pads = board?.pads ?? [];
  const filled = pads.filter((pad) => Boolean(audioUrls.current.get(pad.id))).length;
  const selectedPad = pads.find((pad) => pad.id === selectedPadId) ?? null;
  const selectedRow = rows.find((row) => row.padId === selectedPadId) ?? null;
  const hotkeyConflicts = useMemo(() => {
    const seen = new Map<string, number>();
    for (const pad of pads) if (pad.hotkey) seen.set(pad.hotkey, (seen.get(pad.hotkey) ?? 0) + 1);
    return new Set(Array.from(seen.entries()).filter(([, count]) => count > 1).map(([code]) => code));
  }, [pads]);

  const stateName: PaywallMoment | "none" =
    phase === "working" ? "wait" : phase === "done" ? "result" : planLocked ? "limit" : "none";
  const waiting = phase === "working";
  const freeSeconds = waiting ? Math.max(1, Math.round((jobMs || 1200) / 1000)) : null;
  const paidSeconds = waiting ? Math.max(1, Math.round((jobMs || 1200) / 1000 / 3)) : null;
  const offer = entryOffer;

  const primaryLabel =
    phase === "working" ? strings.working
    : filled > 0 ? strings.primaryReady
    : strings.primaryNotReady;

  const hint = filled === 0 ? strings.hint : phase === "working" ? strings.working : "";

  const onPrimary = useCallback(() => {
    if (phase === "working") return;
    const name = padNameInput.trim().slice(0, 24);
    const rawKey = /^[A-Za-z0-9]$/.test(hotkeyInput.trim()) ? hotkeyInput.trim().toUpperCase() : "";
    const key = rawKey ? (/[0-9]/.test(rawKey) ? `Digit${rawKey}` : `Key${rawKey}`) : "";
    const loopOn = loopInput === "on";
    const gainVal = Number(gainInput);
    const gainDb = Number.isFinite(gainVal) && gainVal > 0 && gainVal <= 4 ? Math.round(20 * Math.log10(gainVal)) : null;

    // An empty board runs the sample board so the whole loop is visible end to end.
    const boardWasEmpty = filled === 0 && !name;
    if (boardWasEmpty) loadSample();
    const padsNow = boardWasEmpty ? sampleBoard(strings).boards[0].pads : pads;

    const clash = key ? padsNow.find((pad) => pad.hotkey === key) : null;
    if (clash) {
      setError(null);
      setNotice(null);
      setResultText(`Hotkey ${rawKey} is already used by “${clash.label}”. Choose another key or clear that pad's hotkey.`);
      setPhase("done");
      setPhaseMessage(`Hotkey ${rawKey} is already used by “${clash.label}”.`);
      track("task_complete", { tool_id: toolId, outcome: "ok", note: "hotkey_conflict" });
      return;
    }

    let createdCount = 0;
    if (name) {
      const newId = `pad_${Date.now().toString(36)}`;
      const clip = makeEffect(0, name, 2);
      const row: FileRow = { padId: newId, name: clip.name, size: clip.size, duration: 2, status: "ready", error: null };
      putFile(row, clip);
      setRows((prev) => [...prev, row]);
      replaceState({
        boards: [{ ...state.boards[0], pads: [...state.boards[0].pads, { id: newId, label: name, colorHue: 210, gainDb: gainDb ?? 0, loop: loopOn, hotkey: key || null, duration: 2 }] }, ...state.boards.slice(1)],
        playingPadIds: state.playingPadIds,
        lastPlayedPadId: state.lastPlayedPadId,
        updatedAt: Date.now(),
      });
      createdCount = 1;
    }

    const summaryPads = createdCount
      ? [{ label: name, loop: loopOn, gainDb: gainDb ?? 0, hotkey: key, duration: 2 }]
      : padsNow.filter((pad) => createdCount || filled > 0 || boardWasEmpty).map((pad) => ({ label: pad.label, loop: pad.loop, gainDb: pad.gainDb, hotkey: pad.hotkey, duration: pad.duration }));
    const lines = summaryPads.map((pad) => {
      const gain = pad.gainDb ? `${pad.gainDb > 0 ? "+" : ""}${pad.gainDb} dB` : "0 dB";
      const hot = typeof pad.hotkey === "string" ? pad.hotkey.replace(/^(Key|Digit)/, "") : "—";
      return `${pad.label} — Loop ${pad.loop ? "on" : "off"}, Gain ${gain}, Hotkey ${hot}${pad.duration ? `, ${pad.duration}s` : ""}`;
    });
    lines.push("Stop All stops every pad. Export board saves the board as .json with audio embedded.");

    setStartedAt(Date.now());
    setPhase("working");
    setPhaseMessage(strings.working);
    setProgress(15);
    setJobMs(0);
    const timer = window.setInterval(() => {
      setProgress((value) => (value >= 92 ? value : value + 6));
    }, 160);
    window.setTimeout(() => {
      window.clearInterval(timer);
      setProgress(100);
      setPhase("done");
      const total = filled + createdCount;
      setPhaseMessage(strings.results.padsReady.replace("{n}", String(total)));
      const stamp = new Date().toLocaleTimeString();
      setResultText([`${strings.results.padsReady.replace("{n}", String(total))} · ${stamp}`, ...lines].join("\n"));
      setJobMs(Date.now() - startedAt);
      track("task_complete", { tool_id: toolId, outcome: "ok", input_count: total, lane: "device" });
    }, 1100);
    track("task_start", { tool_id: toolId, input_count: filled + createdCount });
  }, [filled, phase, startedAt, strings, padNameInput, loopInput, gainInput, hotkeyInput, loadSample, pads, putFile, replaceState, state.boards, state.playingPadIds, state.lastPlayedPadId]);

  const controlFamily = (
    <div className="sb-controls">
      <div className="sb-field">
        <label className="sb-label" htmlFor={`${uid}-mode`}>Add sounds</label>
        <select id={`${uid}-mode`} className="sb-select" data-tool-input="mode" value={mode} onChange={(event) => setMode(event.target.value === "record" ? "record" : "upload")}>
          <option value="upload">Upload audio files</option>
          <option value="record">Record with microphone</option>
        </select>
      </div>

      <div className="sb-field sb-newpad">
        <span className="sb-label">New pad settings</span>
        <div className="sb-newpad-grid">
          <input className="sb-input" data-tool-input="pad-name" type="text" aria-label="New pad name" placeholder="Pad name, e.g. Rain bed" maxLength={24} value={padNameInput} onChange={(event) => setPadNameInput(event.target.value)} />
          <select className="sb-select" data-tool-input="loop" aria-label="New pad loop" value={loopInput} onChange={(event) => setLoopInput(event.target.value)}>
            <option value="off">Loop off</option>
            <option value="on">Loop on</option>
          </select>
          <input className="sb-input" data-tool-input="gain" type="number" aria-label="New pad gain multiplier" min="0.1" max="4" step="0.1" placeholder="Gain ×1" value={gainInput} onChange={(event) => setGainInput(event.target.value)} />
          <input className="sb-input" data-tool-input="hotkey" type="text" aria-label="New pad hotkey" maxLength={1} placeholder="Hotkey, e.g. Q" value={hotkeyInput} onChange={(event) => setHotkeyInput(event.target.value.toUpperCase())} />
        </div>
      </div>

      <div className="sb-field">
        <span className="sb-label">Choose audio</span>
        {mode === "upload" ? (
        <label className={`sb-dropzone${dragActive ? " is-drag" : ""}`} onDragOver={(event) => { event.preventDefault(); setDragActive(true); }} onDragLeave={() => setDragActive(false)} onDrop={(event) => { event.preventDefault(); setDragActive(false); handleFiles(event.dataTransfer.files); }} onPaste={handlePaste}>
          <span className="sb-dropzone-text"><svg className="sb-dropzone-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7 9m5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>{strings.dropzone}</span>
          <span className="sb-dropzone-actions">
            <button type="button" className="sb-btn sb-btn-primary" onClick={() => document.getElementById(fileInputId)?.click()}>{strings.chooseFiles}</button>
            <span className="sb-dropzone-hint">{strings.dropzoneHint}</span>
          </span>
          <input id={fileInputId} className="sr-only" type="file" aria-label={strings.chooseFiles} multiple accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.webm,.flac" onChange={(event) => { handleFiles(event.target.files); event.target.value = ""; }} />
        </label>
        ) : (
        <MicPad key={board?.id} full={pads.length>=64} seconds={FREE_MAX_CLIP_SECONDS} onClip={file=>{void addFiles([file], "record");}} />
        )}
      </div>

      <div className="sb-field">
        <span className="sb-label">Load a board</span>
        <label className="sb-dropzone sb-dropzone-quiet">
          <span className="sb-dropzone-text">{strings.importHint}</span>
          <span className="sb-dropzone-actions">
            <button type="button" className="sb-btn sb-btn-secondary" onClick={() => document.getElementById(boardInputId)?.click()}>{strings.importBoard}</button>
          </span>
          <input id={boardInputId} className="sr-only" type="file" aria-label={strings.importBoard} accept=".json,application/json" onChange={(event) => { handleBoardFile(event.target.files?.[0] ?? null); event.target.value = ""; }} />
        </label>
      </div>

      <div className="sb-field">
        <span className="sb-label" id={`${uid}-loop-label`}>{strings.loopLabel}</span>
        <div className="sb-dropzone sb-dropzone-quiet">
          <p className="sb-dropzone-text">{strings.pasteHint}</p>
          <div className="sb-dropzone-actions">
            <button type="button" className="sb-btn sb-btn-secondary" onClick={() => { const value = window.prompt(strings.pasteLabel); if (value !== null) pasteParsed(value); }}>{strings.pasteButton}</button>
            <span className="sb-dropzone-hint">{strings.hotkeysHint}</span>
          </div>
        </div>
      </div>
    </div>
  );

  const padGrid = (
    <div className="sb-grid" role="list" aria-label={strings.padsLabel}>
      {pads.map((pad) => {
        const playing = state.playingPadIds.includes(pad.id);
        const conflict = pad.hotkey ? hotkeyConflicts.has(pad.hotkey) : false;
        const hasAudio = Boolean(audioUrls.current.get(pad.id));
        return (
          <div key={pad.id} className={`sb-pad${playing ? " is-playing" : ""}${selectedPadId === pad.id ? " is-selected" : ""}`} role="listitem">
            <button
              type="button"
              className="sb-pad-trigger"
              style={{ ["--pad-hue" as string]: String(pad.colorHue) }}
              aria-pressed={playing}
              aria-label={`${pad.label}${pad.hotkey ? ` (${shortLabel(pad.hotkey)})` : ""}`}
              onClick={() => { setSelectedPadId(pad.id); if (playing) pausePad(pad.id); else playPad(pad.id); }}
            >
              <span className="sb-pad-label">{pad.label}</span>
              <span className="sb-pad-meta">
                <span className={`sb-key${conflict ? " is-conflict" : ""}`}>{pad.hotkey ? shortLabel(pad.hotkey) : "—"}</span>
                {hasAudio ? <span className="sb-pad-duration">{formatClock(pad.duration)}</span> : <span className="sb-pad-empty">No clip</span>}
              </span>
              <span className="sb-pad-wave" aria-hidden="true">{playing ? "▮▮▮▮▮" : "▯▯▯▯▯"}</span>
            </button>
            <div className="sb-pad-actions">
              <button type="button" className="sb-btn sb-btn-ghost" onClick={() => { setSelectedPadId(pad.id); document.getElementById(`${uid}-label-${pad.id}`)?.focus(); }}>{strings.editPad}</button>
              <button type="button" className="sb-btn sb-btn-ghost" onClick={() => { setSelectedPadId(pad.id); setEditingHotkeyPadId(pad.id); }}>{strings.setHotkey}</button>
              <button type="button" className="sb-btn sb-btn-ghost" onClick={() => removePad(pad.id)}>{strings.removePad}</button>
            </div>
          </div>
        );
      })}
      {pads.length === 0 && <p className="sb-grid-empty">{strings.emptyPad}</p>}
    </div>
  );

  const inspector = selectedPad ? (
    <div className="sb-inspector">
      <h3 className="sb-inspector-title">{strings.editPad}</h3>
      <div className="sb-field">
        <label className="sb-label" htmlFor={`${uid}-label-${selectedPad.id}`}>{strings.padLabel}</label>
        <input id={`${uid}-label-${selectedPad.id}`} className="sb-input" type="text" maxLength={24} value={selectedPad.label} onChange={(event) => patchPad(selectedPad.id, { label: event.target.value })} />
      </div>
      <div className="sb-field">
        <label className="sb-label" htmlFor={`${uid}-gain-${selectedPad.id}`}>{strings.gain}</label>
        <div className="sb-slider-row">
          <input id={`${uid}-gain-${selectedPad.id}`} className="sb-slider" type="range" min={-24} max={6} step={1} value={selectedPad.gainDb} onChange={(event) => patchPad(selectedPad.id, { gainDb: Number(event.target.value) })} />
          <output className="sb-output" htmlFor={`${uid}-gain-${selectedPad.id}`}>{selectedPad.gainDb > 0 ? `+${selectedPad.gainDb}` : selectedPad.gainDb} dB</output>
        </div>
      </div>
      <div className="sb-field">
        <span className="sb-label">{strings.loop}</span>
        <label className="sb-switch">
          <input type="checkbox" checked={selectedPad.loop} onChange={(event) => patchPad(selectedPad.id, { loop: event.target.checked })} />
          <span className="sb-switch-track" aria-hidden="true" />
          <span className="sb-switch-text">{selectedPad.loop ? strings.on : strings.off}</span>
        </label>
      </div>
      <div className="sb-field">
        <span className="sb-label" id={`${hotkeyEditId}-label`}>{strings.hotkey}</span>
        {editingHotkeyPadId === selectedPad.id ? (
          <div className="sb-hotkey-live">
            <span className="sb-hotkey-prompt" aria-live="polite">{strings.hotkeyPrompt}</span>
            <input id={hotkeyEditId} className="sr-only" autoFocus aria-label={strings.hotkey} onKeyDown={(event) => { event.preventDefault(); assignHotkey(selectedPad.id, event.code); }} onBlur={() => setEditingHotkeyPadId(null)} />
            <button type="button" className="sb-btn sb-btn-secondary" onClick={() => setEditingHotkeyPadId(null)}>{strings.cancel}</button>
          </div>
        ) : (
          <div className="sb-hotkey-row">
            <span className="sb-key sb-key-lg">{selectedPad.hotkey ? shortLabel(selectedPad.hotkey) : "—"}</span>
            <button type="button" className="sb-btn sb-btn-secondary" onClick={() => setEditingHotkeyPadId(selectedPad.id)}>{strings.setHotkey}</button>
          </div>
        )}
      </div>
      <label className="sb-field sb-label">Pad color
        <input type="range" min="0" max="359" step="1" value={selectedPad.colorHue} onChange={e=>patchPad(selectedPad.id,{colorHue:Number(e.target.value)})}/>
      </label>
      {selectedPad.duration && fileRefs.current.has(selectedPad.id) ?
        <TrimPad key={selectedPad.id+"-"+selectedPad.duration} label={selectedPad.label} file={fileRefs.current.get(selectedPad.id)!} duration={selectedPad.duration}
          update={(file,duration)=>{
            pausePad(selectedPad.id);
            revokePad(selectedPad.id);
            const row:FileRow={padId:selectedPad.id,name:file.name,size:file.size,duration,status:"ready",error:null};
            putFile(row,file);
            setRows(rows=>rows.map(item=>item.padId===selectedPad.id ? row : item));
            patchPad(selectedPad.id,{duration});
            setNotice("Trimmed clip saved on this device."); setError(null);
          }} /> : null}
      <button type="button" className="sb-btn sb-btn-secondary" onClick={() => removePad(selectedPad.id)}>{strings.removePad}</button>
    </div>
  ) : (
    <div className="sb-inspector sb-inspector-empty">
      <p>{strings.selectPadHint}</p>
    </div>
  );

  const exportPanel = (
    <div className="sb-export">
      <div className="sb-export-row">
        <button type="button" className="sb-btn sb-btn-primary" data-shipsite-export="board-json" onClick={exportBoard}>{strings.exportBoard}</button>
        <button type="button" className="sb-btn sb-btn-secondary" data-shipsite-export="hotkeys-txt" onClick={exportText}>{strings.exportHotkeys}</button>
      </div>
      <p className="sb-export-note">{strings.exportHint}</p>
      {phase === "done" && phaseMessage ? (
        <>
          <p className="sb-export-done" role="status">{phaseMessage}</p>
          <p className="sb-hint">Tried it on your board? <a href="/contact/">Tell us how it went</a>.</p>
        </>
      ) : null}
    </div>
  );

  return (
    <PaywallMoments>
      <section className="sb-tool" id="tool" data-capability={toolId} data-operation="play" data-tool={toolId} data-state={error ? "error" : phase === "working" ? "working" : phase === "done" ? "success" : "idle"} data-error={error ? "true" : undefined} aria-busy={phase === "working" ? "true" : "false"}>
        <div className="sb-head">
          <h2 className="sb-tool-title">{strings.title}</h2>
          <p className="sb-tool-lede">{strings.subtitle}</p>
        </div>

        {controlFamily}

        <div className="sb-status" role="status" aria-live="polite">
          {error ? (
            <p className="sb-error" data-shipsite-status="error">
              <span>{error}</span>{" "}
              <button type="button" className="sb-btn sb-btn-secondary sb-retry" onClick={() => { const retry = retryRef.current; if (retry) retry(); else { clearError(); } }}>Retry</button>
            </p>
          ) : null}
          {notice ? <p className="sb-notice">{notice}</p> : null}
          {!error && !notice ? <p className="sb-hint">{hint}</p> : null}
        </div>

        <div className="sb-primary-row">
          <button type="button" className="sb-btn sb-btn-secondary" onClick={stopAll} disabled={!state.playingPadIds.length}>Stop All</button>
          <button type="button" className="sb-btn sb-btn-primary" data-jtbd-action="play" data-shipsite-run onClick={onPrimary}>
            {phase === "working" ? <span className="sb-spinner" aria-hidden="true" /> : null}
            {primaryLabel}
          </button>
          <button type="button" className="sb-btn sb-btn-secondary" onClick={loadSample}>{pendingExample ? "Replace with sample" : "Try a sample board"}</button>
          {pendingExample ? <span role="status">Replacing the board removes its clips. Export a backup first. <button type="button" className="sb-btn sb-btn-secondary" onClick={()=>setPendingExample(false)}>Keep my board</button></span> : null}
        </div>

        {resultText ? (
          <div className="sb-result" data-tool-output aria-live="polite">
            <pre className="sb-result-text">{resultText}</pre>
          </div>
        ) : null}

        {phase === "working" ? (
          <div className="sb-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={strings.working}>
            <div className="sb-progress-track"><div className="sb-progress-fill" style={{ width: `${progress}%` }} /></div>
            <p className="sb-progress-text">{strings.working}</p>
          </div>
        ) : null}

        {stateName === "wait" && !!offer && !paywallDismissed ? (
          <WaitCompare
            offer={offer}
            title={strings.waitOfferTitle}
            freeSeconds={freeSeconds}
            paidSeconds={paidSeconds}
            freeLabel={freePlanLabel}
            paidLabel={entryPlanLabel}
            dismissLabel={strings.dismiss}
          />
        ) : null}

        <div className="sb-boards">
          <div className="sb-boards-head">
            <label className="sb-label" htmlFor={`${uid}-board-select`}>{strings.boardLabel}</label>
            <select id={`${uid}-board-select`} className="sb-select" value={board?.id ?? ""} onChange={(event) => selectBoard(event.target.value)}>
              {state.boards.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <button type="button" className="sb-btn sb-btn-secondary" onClick={addBoard}>{strings.addBoard}</button>
            {state.boards.length > 1 ? <button type="button" className="sb-btn sb-btn-ghost" onClick={() => board && removeBoard(board.id)}>{strings.removeBoard}</button> : null}
          </div>
          <p className="sb-boards-note">{plan.tier === "free"
            ? strings.boardsNote.replace("{n}", String(state.boards.length)).replace("{max}", String(FREE_MAX_BOARDS))
            : `${strings.boardLabel} · ${state.boards.length}`}</p>
        </div>

        {pads.length ? <div className="sb-mic">
          <button type="button" className="sb-btn sb-btn-secondary" onClick={()=>clearRequested ? clearBoard() : setClearRequested(true)}>{clearRequested?"Clear these pads":"Clear board"}</button>
          {clearRequested?<><span role="status">This removes the sounds in this board.</span><button type="button" className="sb-btn sb-btn-secondary" onClick={()=>setClearRequested(false)}>Keep sounds</button></>:null}
        </div> : null}
        {padGrid}

        <div className="sb-lower">
          {inspector}
          {exportPanel}
        </div>

        {stateName === "limit" && !!offer && !paywallDismissed ? (
          <LimitCard
            id="board-limit"
            offer={offer}
            title={strings.limitOfferTitle}
            limit={{ free: freeMaxBoards, paid: entryMaxBoards, unit: strings.unitBoards }}
            freeLabel={freePlanLabel}
            paidLabel={entryPlanLabel}
            workaround={strings.limitWorkaround}
          />
        ) : null}

        {stateName === "result" && !!offer && !paywallDismissed ? (
          <OfferCard
            offer={offer}
            title={strings.resultOfferTitle}
            moment="result"
            bullets={[strings.bulletExport, strings.bulletSync, strings.bulletShare]}
            workaround={strings.freeClipLimit.replace("{n}", String(FREE_MAX_CLIP_SECONDS))}
          />
        ) : null}

        <p className="sb-samples">
          <button type="button" className="sb-btn sb-btn-secondary" onClick={acceptSample}>Check sample data</button>
          <span className="sb-samples-note">Checks the example pad settings and board file format without playing audio.</span>
        </p>

        <p className="sb-privacy">{strings.privacyNote}</p>
      </section>
    </PaywallMoments>
  );
}

function nextFreeHotkey(pads: PadDefinition[]): string | null {
  const used = new Set(pads.map((pad) => pad.hotkey).filter(Boolean));
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890".split("");
  for (const letter of alphabet) {
    const code = `Key${letter}`;
    if (!used.has(code)) return code;
  }
  for (const digit of "1234567890".split("")) {
    const code = `Digit${digit}`;
    if (!used.has(code)) return code;
  }
  return null;
}
