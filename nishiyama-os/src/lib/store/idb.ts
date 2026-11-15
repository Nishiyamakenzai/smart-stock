/**
 * IndexedDB ラッパー（オフライン・通信不安定時のデータ保護）
 * - state: アプリ状態（JSON）
 * - blobs: 写真・動画・音声などのバイナリ
 * 本番では Supabase(PostgreSQL + Storage) に同期し、ここはオフラインキャッシュとして使う。
 */
const DB_NAME = "nishiyama-os";
const DB_VERSION = 1;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("state")) db.createObjectStore("state");
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbp: Promise<IDBDatabase> | null = null;
const db = () => (dbp ??= open());

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise<T>((resolve, reject) => {
    const t = d.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const idb = {
  getState: <T>(key: string) => tx<T | undefined>("state", "readonly", (s) => s.get(key) as IDBRequest<T | undefined>),
  setState: (key: string, value: unknown) => tx("state", "readwrite", (s) => s.put(value, key)),
  putBlob: (key: string, blob: Blob) => tx("blobs", "readwrite", (s) => s.put(blob, key)),
  getBlob: (key: string) => tx<Blob | undefined>("blobs", "readonly", (s) => s.get(key) as IDBRequest<Blob | undefined>),
  deleteBlob: (key: string) => tx("blobs", "readwrite", (s) => s.delete(key)),
  clearAll: async () => {
    await tx("state", "readwrite", (s) => s.clear());
    await tx("blobs", "readwrite", (s) => s.clear());
  },
};
