import type { Identity } from "./crypto";

/** The unlocked identity, kept per user in IndexedDB on this device. */
const DB = "privy";
const STORE = "identity";

function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(DB, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

export const loadIdentity = (userId: number) =>
  run<Identity | undefined>("readonly", (s) => s.get(userId));

export const saveIdentity = (userId: number, identity: Identity) =>
  run("readwrite", (s) => s.put(identity, userId));

export const forgetIdentity = (userId: number) =>
  run("readwrite", (s) => s.delete(userId));
