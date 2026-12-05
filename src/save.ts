// Saving and loading a game in the browser (IndexedDB, which keeps the
// sim's typed arrays as they are and has room for them). Two slots: the one
// you save by hand, and the autosave. A little summary of each sits in
// localStorage so the menu can show it without opening the database.

import type { Side, SimState } from './sim/index';
import { K } from './sim/config';

export type Slot = 'manual' | 'auto';

export interface SaveInfo {
  when: number;
  version: string;
  label: string;
  me: Side;
}

interface SaveRecord extends SaveInfo {
  state: SimState;
}

const DB = 'rts2d';
const STORE = 'saves';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Store the whole game. The view's caches and this tick's news are left out. */
export async function saveGame(slot: Slot, state: SimState, info: SaveInfo): Promise<void> {
  const db = await open();
  const rec: SaveRecord = { ...info, state: { ...state, fields: new Map(), events: [], cleared: [], shocks: [] } };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(rec, slot);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  db.close();
  localStorage.setItem(`rts2d.save.${slot}`, JSON.stringify(info));
}

export async function loadGame(slot: Slot): Promise<SaveRecord | null> {
  const db = await open();
  const rec = await new Promise<SaveRecord | null>((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(slot);
    req.onsuccess = () => resolve((req.result as SaveRecord | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  if (rec) {
    rec.state.fields = new Map();
    rec.state.events = [];
    rec.state.cleared = [];
    rec.state.shocks = [];
    // Saves from before a unit type was added: give each army an empty layer for it.
    const N = rec.state.map.size * rec.state.map.size;
    for (const a of rec.state.armies) {
      while (a.layers.length < K) a.layers.push(new Float32Array(N));
      while (a.counts.length < K) a.counts.push(0);
      while (a.mix.length < K) a.mix.push(0);
    }
  }
  return rec;
}

/** What is in a slot, from the summary kept beside it (null: empty). */
export function saveInfo(slot: Slot): SaveInfo | null {
  try {
    const t = localStorage.getItem(`rts2d.save.${slot}`);
    return t ? (JSON.parse(t) as SaveInfo) : null;
  } catch {
    return null;
  }
}
