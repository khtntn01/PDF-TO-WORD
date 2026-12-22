import type { ApiKeyEntry, SavedProject, SavedProjectMeta } from '../types';

const DB_NAME = 'pdf2word_pro_db';
const STORE_NAME = 'projects';
const DB_VERSION = 1;
const KEYS_STORAGE_KEY = 'pdf2word_gemini_keys_v1';
const COUNTER_STORAGE_KEY = 'pdf2word_processed_counter_v1';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveProjectToDb(project: SavedProject): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(project);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export async function listRecentProjects(): Promise<SavedProjectMeta[]> {
  try {
    const db = await openDb();
    const all = await new Promise<SavedProject[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as SavedProject[]) || []);
      req.onerror = () => reject(req.error);
    });
    return all
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 8)
      .map(({ id, title, updatedAt, pagesCount, recognizedCount }) => ({
        id,
        title,
        updatedAt,
        pagesCount,
        recognizedCount,
      }));
  } catch {
    return [];
  }
}

export async function loadProjectById(id: string): Promise<SavedProject | null> {
  try {
    const db = await openDb();
    return await new Promise<SavedProject | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as SavedProject) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteProjectById(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export function loadSavedKeys(): ApiKeyEntry[] {
  try {
    const raw = localStorage.getItem(KEYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveKeysToLocal(keys: ApiKeyEntry[]): void {
  try {
    localStorage.setItem(KEYS_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // ignore
  }
}

export function loadProcessedCounter(): number {
  try {
    return parseInt(localStorage.getItem(COUNTER_STORAGE_KEY) || '0', 10) || 0;
  } catch {
    return 0;
  }
}

export function saveProcessedCounter(count: number): void {
  try {
    localStorage.setItem(COUNTER_STORAGE_KEY, String(count));
  } catch {
    // ignore
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
