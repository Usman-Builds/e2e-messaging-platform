/**
 * This device's storage in IndexedDB. The key that encrypts it cannot be read
 * by scripts; logging out discards it, and the passphrase brings it back.
 */
import type { Device } from "../mls/conversation.ts";
import { base64, random, type Bytes } from "../mls/encoding.ts";
import { vaultWrappingKey } from "./account.ts";
import {
  importVaultKey,
  newVaultKey,
  type RecordStore,
  type Sealed,
  Vault,
} from "./vault.ts";

const database = (userId: number) => `privy-mls-${userId}`;
export const fileCache = (userId: number) => `privy-files-${userId}`;
const CURRENT = "privy-device-user";
/** an erasure still to be finished, if the page left before it was done */
const ERASE = "privy-erase";
/** counts erasures, so that nothing already running can write again */
const erasures = new Map<number, number>();
const WRAP_CONTEXT = new TextEncoder().encode("privy:vault-key:v1");

/** Opening a database for every read and write made each of them slow. */
const connections = new Map<number, Promise<IDBDatabase>>();

function open(userId: number) {
  const cached = connections.get(userId);
  if (cached) return cached;
  const forget = () => {
    if (connections.get(userId) === opened) connections.delete(userId);
  };
  const opened: Promise<IDBDatabase> = new Promise((resolve, reject) => {
    const request = indexedDB.open(database(userId), 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("records");
      request.result.createObjectStore("meta");
    };
    request.onerror = () => {
      forget();
      reject(request.error);
    };
    request.onsuccess = () => {
      const db = request.result;
      // lets another tab delete the database
      db.onversionchange = () => {
        forget();
        db.close();
      };
      db.onclose = forget;
      resolve(db);
    };
  });
  connections.set(userId, opened);
  return opened;
}

/** Closes the connection, so that the database can be deleted. */
async function shut(userId: number) {
  const opened = connections.get(userId);
  connections.delete(userId);
  await opened?.then((db) => db.close()).catch(() => undefined);
}

async function run<T>(
  userId: number,
  store: "records" | "meta",
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await open(userId);
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = work(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

function records(userId: number): RecordStore {
  const range = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}￿`);
  const born = erasures.get(userId) ?? 0;
  const erased = () => (erasures.get(userId) ?? 0) !== born;
  const write = async (work: (store: IDBObjectStore) => IDBRequest) => {
    if (erased()) throw new Error("This device has been erased");
    await run(userId, "records", "readwrite", work);
  };
  // even reading would create the database again once it has been deleted
  return {
    get: async (name) =>
      erased()
        ? undefined
        : run<Sealed | undefined>(userId, "records", "readonly", (s) =>
            s.get(name),
          ),
    put: (name, record) => write((s) => s.put(record, name)),
    delete: (name) => write((s) => s.delete(name)),
    clear: () => write((s) => s.clear()),
    list: async (prefix) => {
      if (erased()) return [];
      const [keys, values] = await Promise.all([
        run(userId, "records", "readonly", (s) => s.getAllKeys(range(prefix))),
        run<Sealed[]>(userId, "records", "readonly", (s) =>
          s.getAll(range(prefix)),
        ),
      ]);
      return keys.flatMap((key, i): [string, Sealed][] =>
        values[i] ? [[String(key), values[i]]] : [],
      );
    },
  };
}

const meta = <T>(userId: number, name: string) =>
  run<T | undefined>(userId, "meta", "readonly", (s) => s.get(name));
const setMeta = (userId: number, name: string, value: unknown) =>
  run(userId, "meta", "readwrite", (s) => s.put(value, name));

export interface Local {
  vault: Vault;
  device: Device;
}

async function load(
  userId: number,
  key: CryptoKey,
): Promise<Local | undefined> {
  const vault = new Vault(records(userId), key);
  const device = await vault.get<Device>("self", "device");
  if (!device) return undefined;
  localStorage.setItem(CURRENT, String(userId));
  return { vault, device };
}

/** The device already unlocked in this browser, if any. */
export async function openLocal(userId: number) {
  await finishErasing();
  const key = await meta<CryptoKey>(userId, "key");
  return key ? load(userId, key) : undefined;
}

/** Brings back a locked device, with its history, using the account key. */
export async function unlockLocal(userId: number, account: Device["account"]) {
  const wrapped = await meta<{ iv: Bytes; data: ArrayBuffer }>(
    userId,
    "wrapped",
  );
  if (!wrapped) return undefined;
  try {
    const raw = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: wrapped.iv, additionalData: WRAP_CONTEXT },
      await vaultWrappingKey(account),
      wrapped.data,
    );
    const key = await importVaultKey(new Uint8Array(raw));
    await setMeta(userId, "key", key);
    return await load(userId, key);
  } catch {
    // locked under an account key that has since been replaced
    return undefined;
  }
}

/** Starts afresh for a new device, discarding anything stored before. */
export async function createLocal(device: Device) {
  const { userId } = device;
  await wipeLocal(userId);
  const raw = newVaultKey();
  const iv = random(12);
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: WRAP_CONTEXT },
    await vaultWrappingKey(device.account),
    raw,
  );
  const key = await importVaultKey(raw);
  await setMeta(userId, "wrapped", { iv, data });
  await setMeta(userId, "key", key);
  await new Vault(records(userId), key).put("self", "device", device);
  return (await load(userId, key))!;
}

export async function wipeLocal(userId: number) {
  erasures.set(userId, (erasures.get(userId) ?? 0) + 1);
  localStorage.setItem(ERASE, String(userId));
  // otherwise logging out would create an empty database to lock
  if (localStorage.getItem(CURRENT) === String(userId)) {
    localStorage.removeItem(CURRENT);
  }
  void shut(userId);
  // requested at once: a deletion already asked for outlives the page
  const deleted = new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(database(userId));
    request.onsuccess = request.onblocked = () => resolve();
    request.onerror = () => reject(request.error);
  });
  await Promise.all([deleted, globalThis.caches?.delete(fileCache(userId))]);
  localStorage.removeItem(ERASE);
}

export async function finishErasing() {
  const userId = Number(localStorage.getItem(ERASE));
  if (userId) await wipeLocal(userId);
}

/** The device in use here was removed by its owner. */
export async function eraseCurrent() {
  const userId = Number(localStorage.getItem(CURRENT));
  if (userId) await wipeLocal(userId);
}

/** On logout: what is stored stays unreadable until the passphrase returns. */
export async function lockCurrent() {
  const userId = Number(localStorage.getItem(CURRENT));
  if (userId) await run(userId, "meta", "readwrite", (s) => s.delete("key"));
}

export const crossTabLock =
  (userId: number) =>
  <T>(work: () => Promise<T>): Promise<T> =>
    navigator.locks.request(`privy-mls-${userId}`, work) as Promise<T>;

export function deviceName() {
  const agent = navigator.userAgent;
  const find = (table: [RegExp, string][]) =>
    table.find(([pattern]) => pattern.test(agent))?.[1];
  const browser =
    find([
      [/Edg\//, "Edge"],
      [/Firefox\//, "Firefox"],
      [/Chrome\//, "Chrome"],
      [/Safari\//, "Safari"],
    ]) ?? "Browser";
  const system =
    find([
      [/Windows/, "Windows"],
      [/Android/, "Android"],
      [/iPhone|iPad/, "iOS"],
      [/Mac OS/, "macOS"],
      [/Linux/, "Linux"],
    ]) ?? "an unknown system";
  return `${browser} on ${system} (${base64(random(3))})`;
}
