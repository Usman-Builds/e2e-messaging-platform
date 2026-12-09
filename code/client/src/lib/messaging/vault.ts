/**
 * Local storage for keys and messages. Every record is encrypted with AES-GCM
 * and bound to its own name, so records cannot be swapped around.
 */
import { base64, fromUtf8, random, unbase64, utf8, type Bytes } from "../mls/encoding.ts";

export interface Sealed {
  iv: Bytes;
  data: Bytes;
}

/** Where sealed records live: IndexedDB in the app, memory in tests. */
export interface RecordStore {
  get(name: string): Promise<Sealed | undefined>;
  put(name: string, record: Sealed): Promise<void>;
  delete(name: string): Promise<void>;
  list(prefix: string): Promise<[string, Sealed][]>;
  clear(): Promise<void>;
}

export function memoryStore(): RecordStore {
  const map = new Map<string, Sealed>();
  return {
    get: async (name) => map.get(name),
    put: async (name, record) => void map.set(name, record),
    delete: async (name) => void map.delete(name),
    list: async (prefix) =>
      [...map].filter(([name]) => name.startsWith(prefix)),
    clear: async () => map.clear(),
  };
}

export const encode = (value: unknown) =>
  JSON.stringify(value, (_, v) =>
    v instanceof Uint8Array ? { $bytes: base64(v) } : v,
  );

export const decode = <T>(text: string): T =>
  JSON.parse(text, (_, v) =>
    v && typeof v.$bytes === "string" ? unbase64(v.$bytes) : v,
  ) as T;

export class Vault {
  // decrypting is repeated often; a record with the same iv has not changed
  private cache = new Map<string, { iv: string; text: string }>();
  private readonly store: RecordStore;
  private readonly key: CryptoKey;

  constructor(store: RecordStore, key: CryptoKey) {
    this.store = store;
    this.key = key;
  }

  private async open<T>(name: string, record: Sealed): Promise<T> {
    const iv = base64(record.iv);
    let hit = this.cache.get(name);
    if (hit?.iv !== iv) {
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: record.iv, additionalData: utf8(name) },
        this.key,
        record.data,
      );
      hit = { iv, text: fromUtf8(new Uint8Array(plain)) };
      this.cache.set(name, hit);
    }
    // parsed afresh so callers may modify what they get
    return decode<T>(hit.text);
  }

  async get<T>(table: string, key: string | number): Promise<T | undefined> {
    const name = `${table}/${key}`;
    const record = await this.store.get(name);
    return record && this.open<T>(name, record);
  }

  async put(table: string, key: string | number, value: unknown) {
    const name = `${table}/${key}`;
    const iv = random(12);
    const text = encode(value);
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: utf8(name) },
      this.key,
      utf8(text),
    );
    await this.store.put(name, { iv, data: new Uint8Array(data) });
    this.cache.set(name, { iv: base64(iv), text });
  }

  async delete(table: string, key: string | number) {
    const name = `${table}/${key}`;
    this.cache.delete(name);
    await this.store.delete(name);
  }

  async list<T>(table: string, prefix = ""): Promise<T[]> {
    const rows = await this.store.list(`${table}/${prefix}`);
    return Promise.all(rows.map(([name, record]) => this.open<T>(name, record)));
  }

  /** Like `list`, with the key of each record. */
  async entries<T>(table: string): Promise<[string, T][]> {
    const rows = await this.store.list(`${table}/`);
    return Promise.all(
      rows.map(async ([name, record]): Promise<[string, T]> => [
        name.slice(table.length + 1),
        await this.open<T>(name, record),
      ]),
    );
  }

  async clear() {
    this.cache.clear();
    await this.store.clear();
  }
}

export const newVaultKey = () => random(32);

export const importVaultKey = (raw: Bytes) =>
  crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
