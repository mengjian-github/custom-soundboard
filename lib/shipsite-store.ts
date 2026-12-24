"use client";
//
// Persistence and plan for the soundboard tool: boards and audio live in the
// browser (IndexedDB); the plan comes from the site's own Worker and falls
// back to free when nobody is signed in.
//
import { useCallback, useEffect, useState } from "react";
import type { SoundboardState } from "@/lib/soundboard";

const DB_NAME = "custom-soundboard";
const DB_VERSION = 1;
const STORE = "boards";

type BoardRecord = { key: string; state: SoundboardState };

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

async function loadBoards(key: string): Promise<SoundboardState | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(key);
    request.onsuccess = () => {
      const record = request.result as BoardRecord | undefined;
      resolve(record && record.state && Array.isArray(record.state.boards) ? record.state : null);
    };
    request.onerror = () => resolve(null);
  });
}

async function saveBoards(state: SoundboardState, key: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({ key, state } satisfies BoardRecord);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}

/** Boards for one project key, kept in the visitor's browser. */
export function useShipsiteStorage() {
  const save = useCallback((state: SoundboardState, key: string) => {
    void saveBoards(state, key);
  }, []);
  const load = useCallback((key: string) => loadBoards(key), []);
  return { saveBoards: save, loadBoards: load };
}

export type ShipsitePlan = { tier: "free" | "paid"; name: string };

/** The visitor's plan: free unless the Worker says they are signed in and paying. */
export function useShipsitePlan(): ShipsitePlan {
  const [plan, setPlan] = useState<ShipsitePlan>({ tier: "free", name: "Free" });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/auth/me", { headers: { accept: "application/json" } });
        if (!response.ok) return;
        const data = (await response.json()) as {
          user?: { plan?: string; tier?: string } | null;
        };
        if (cancelled || !data.user) return;
        const tier = data.user.tier ?? data.user.plan ?? "free";
        if (tier && tier !== "free") setPlan({ tier: "paid", name: tier });
      } catch {
        /* offline or no backend: stay on free */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return plan;
}
