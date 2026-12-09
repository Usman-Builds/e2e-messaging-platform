/**
 * Key transparency. The server publishes every account key in an append-only
 * Merkle log (hashed as in RFC 6962). Each device downloads all of it, checks
 * that history is only ever added to, and accepts no key that is missing. So a
 * substitute key has to be published where its owner will see it, and showing
 * different logs to different people is caught when they compare tree heads,
 * which travel inside encrypted messages.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { base64, copy, unbase64, utf8, type Bytes } from "../mls/encoding.ts";
import type { Vault } from "./vault.ts";

export interface LogEntry {
  index: number;
  userId: number;
  key: string;
}

export interface LogPage {
  /** how many entries the whole log has, and the root over them */
  size: number;
  root: string;
  entries: LogEntry[];
}

export interface TreeHead {
  size: number;
  root: string;
}

interface State {
  size: number;
  /** roots of the complete subtrees, largest first */
  frontier: { level: number; hash: string }[];
  fault?: string;
}

const hash = (prefix: number, ...parts: Uint8Array[]) => {
  const data = new Uint8Array(1 + parts.reduce((n, p) => n + p.length, 0));
  data[0] = prefix;
  let at = 1;
  for (const part of parts) {
    data.set(part, at);
    at += part.length;
  }
  return copy(sha256(data));
};

export const leafHash = (e: LogEntry) =>
  hash(0, utf8(`privy:key-log:v1|${e.index}|${e.userId}|${e.key}`));

function append(frontier: State["frontier"], leaf: Bytes) {
  let node = { level: 0, hash: leaf };
  while (frontier.length && frontier.at(-1)!.level === node.level) {
    node = {
      level: node.level + 1,
      hash: hash(1, unbase64(frontier.pop()!.hash), node.hash),
    };
  }
  frontier.push({ level: node.level, hash: base64(node.hash) });
}

function rootOf(frontier: State["frontier"]) {
  if (!frontier.length) return base64(copy(sha256(new Uint8Array())));
  let root = unbase64(frontier.at(-1)!.hash);
  for (let i = frontier.length - 2; i >= 0; i--) {
    root = hash(1, unbase64(frontier[i].hash), root);
  }
  return base64(root);
}

const REWRITTEN =
  "The server's record of security keys has been rewritten. Verify your contacts in person.";
const SPLIT =
  "A contact was shown a different record of security keys than you. Verify your contacts in person.";
const OWN_KEY =
  "The server has published a security key for your account that this device does not know. If you did not just reset your encryption, someone may be impersonating you.";

export class KeyLog {
  private readonly vault: Vault;
  private readonly fetch: (from: number) => Promise<LogPage>;
  private readonly changed: () => void;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    vault: Vault,
    fetch: (from: number) => Promise<LogPage>,
    changed: () => void = () => {},
  ) {
    this.vault = vault;
    this.fetch = fetch;
    this.changed = changed;
  }

  private async state(): Promise<State> {
    return (
      (await this.vault.get<State>("log", "state")) ?? { size: 0, frontier: [] }
    );
  }

  private async raise(fault: string) {
    const state = await this.state();
    if (state.fault === fault) return;
    await this.vault.put("log", "state", { ...state, fault });
    this.changed();
  }

  async fault() {
    return (await this.state()).fault;
  }

  async dismiss() {
    const state = await this.state();
    await this.vault.put("log", "state", { ...state, fault: undefined });
    this.changed();
  }

  async head(): Promise<TreeHead | undefined> {
    const state = await this.state();
    return state.size
      ? { size: state.size, root: rootOf(state.frontier) }
      : undefined;
  }

  private keys(userId: number) {
    return this.vault.get<string[]>("log", `user:${userId}`);
  }

  /** Reads what is new, keeping nothing unless it extends what was seen before. */
  sync() {
    const result = this.queue.then(() => this.read());
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async read() {
    const state = await this.state();
    const frontier = [...state.frontier];
    let size = state.size;
    const roots = new Map<number, string>([[size, rootOf(frontier)]]);
    const found = new Map<number, string[]>();
    for (;;) {
      const page = await this.fetch(size);
      if (page.size < size) return this.reject(REWRITTEN);
      for (const entry of page.entries) {
        if (entry.index !== size) return this.reject(REWRITTEN);
        append(frontier, leafHash(entry));
        roots.set(++size, rootOf(frontier));
        const keys =
          found.get(entry.userId) ?? (await this.keys(entry.userId)) ?? [];
        found.set(entry.userId, [...keys, entry.key]);
      }
      if (size >= page.size) {
        if (roots.get(page.size) !== page.root) return this.reject(REWRITTEN);
        break;
      }
      if (!page.entries.length) return this.reject(REWRITTEN);
    }
    if (size === state.size) return;
    for (const [userId, keys] of found) {
      await this.vault.put("log", `user:${userId}`, keys);
    }
    for (const [at, root] of roots) {
      await this.vault.put("log", `root:${at}`, root);
    }
    // read again: a warning may have been raised while we were downloading
    await this.vault.put("log", "state", {
      ...(await this.state()),
      size,
      frontier,
    });
  }

  private async reject(fault: string): Promise<never> {
    await this.raise(fault);
    throw new Error(fault);
  }

  /** Whether the key has been published for this person. */
  async has(userId: number, key: string) {
    if ((await this.keys(userId))?.includes(key)) return true;
    await this.sync();
    return !!(await this.keys(userId))?.includes(key);
  }

  /** Looks for keys published in our name that are not ours. */
  async monitor(userId: number, current: string) {
    await this.sync();
    if ((await this.keys(userId))?.at(-1) !== current) await this.raise(OWN_KEY);
  }

  /** Compares notes with what someone else says they have seen. */
  async compare(other: TreeHead) {
    if (!Number.isSafeInteger(other?.size) || other.size < 1) return;
    if (other.size > (await this.state()).size) await this.sync();
    const root = await this.vault.get<string>("log", `root:${other.size}`);
    if (root !== other.root) {
      await this.raise(SPLIT);
    }
  }
}
