/**
 * Runs this device's side of every conversation: it processes what the server
 * queued, keeps each MLS group in step with the chat, and holds the only copy of
 * the messages.
 *
 * MLS keys are used once, so everything that touches a group runs under one
 * lock and saves the new state before the result leaves the device.
 */
import type { ClientState } from "ts-mls";
import {
  change,
  createConversation,
  createKeyPackage,
  deserialize,
  type Device,
  encryptMessage,
  epoch,
  exportSecret,
  inspectKeyPackage,
  isActive,
  join,
  type Member,
  members,
  receive,
  serialize,
  signatureKeys,
  type StoredKeyPackage,
  welcomeRefs,
} from "../mls/conversation.ts";
import { base64, random, unbase64, utf8, type Bytes } from "../mls/encoding.ts";
import {
  type ChatInfo,
  type Delivery,
  type DeliveryApi,
  type DeviceRef,
  type GroupStatus,
  httpStatus,
} from "./api.ts";
import {
  cleanDetails,
  type GroupDetails,
  type StoredDetails,
  supersedes,
} from "./details.ts";
import { type Roster, readHistory } from "./history.ts";
import { KeyLog } from "./keylog.ts";
import { Trust } from "./trust.ts";
import type {
  Content,
  Event,
  Message,
  MessageType,
  Notice,
  Payload,
  Quote,
} from "./types.ts";
import type { Vault } from "./vault.ts";

const PREKEYS = 20;
const PREKEYS_LOW = 10;
const ATTEMPTS = 4;
/** how long a device may use a group before replacing its own keys in it */
const REFRESH_MS = 7 * 24 * 60 * 60 * 1000;
/** sorts unsent messages after everything the server has ordered */
const UNSENT = Number.MAX_SAFE_INTEGER;

interface Group {
  chatId: number;
  state: Bytes;
  /** a commit of ours that the server may or may not have accepted */
  pending?: { state: Bytes; epoch: number; order?: number };
  /** this device fell behind and has to be added again */
  lost?: boolean;
  /** when this device last gave the group fresh keys of its own */
  refreshed?: number;
  seqOut: number;
  seqIn: Record<string, number>;
}

type KeyRecord = StoredKeyPackage & { lastResort: boolean };

export class WaitingError extends Error {
  constructor() {
    super(
      "This device is waiting to be added to the conversation. It happens when another member, or another of your devices, comes online.",
    );
    this.name = "WaitingError";
  }
}

export interface Options {
  /** serialises work across tabs; defaults to this instance only */
  lock?: <T>(work: () => Promise<T>) => Promise<T>;
  onError?: (error: unknown) => void;
  now?: () => number;
  /**
   * For how long a group that was just checked against the server is used again
   * without asking. Only for callers that call `stale` when told of a change.
   * The server still refuses anything sent to a group that has moved on.
   */
  freshFor?: number;
  /** how long delivery receipts are gathered before going out together */
  receiptDelay?: number;
}

export interface Draft {
  type: MessageType;
  content: Content;
  replyTo?: string;
  /** quotes something that is not a message of this chat, such as a status */
  quoted?: Quote;
  forwarded?: boolean;
  scheduledFor?: string;
}

export interface SealedSignal {
  epoch: number;
  iv: string;
  data: string;
}

/** One participant's part in a group call. */
export interface MediaSender {
  userId: number;
  deviceId: string;
  /** random for each time they join, so a key is never used twice */
  joinKey: string;
}

export const senderId = (s: MediaSender) => `${s.userId}:${s.deviceId}:${s.joinKey}`;

const unique = <T>(values: T[]) => [...new Set(values)];

export class Messenger {
  readonly trust: Trust;
  readonly keyLog: KeyLog;
  private readonly sharing = new Set<number>();
  private readonly api: DeliveryApi;
  private readonly vault: Vault;
  readonly device: Device;
  private readonly options: Options;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<(chatId?: number) => void>();
  /** delivery receipts owed, per chat */
  private owed = new Map<number, string[]>();
  /** chats recently checked against the server, with what it said */
  private checked = new Map<number, { info: ChatInfo; at: number }>();
  /** what is waiting to be sent, one line per chat, in the order asked */
  private lines = new Map<number, Promise<unknown>>();
  /** ids of messages this instance is sending */
  private sending = new Set<string>();
  /** serialises changes to stored messages */
  private writes: Promise<unknown> = Promise.resolve();
  private acked: Promise<unknown> = Promise.resolve();
  private receiving?: { again: boolean; done: Promise<void> };
  private receiptTimer?: ReturnType<typeof setTimeout>;

  constructor(
    api: DeliveryApi,
    vault: Vault,
    device: Device,
    options: Options = {},
  ) {
    this.api = api;
    this.vault = vault;
    this.device = device;
    this.options = options;
    this.keyLog = new KeyLog(
      vault,
      (from) => api.log(from),
      () => this.emit(),
    );
    this.trust = new Trust(
      vault,
      device.userId,
      () => this.emit(),
      (userId, key) => this.keyLog.has(userId, key),
    );
  }

  get me() {
    return this.device.userId;
  }

  subscribe(listener: (chatId?: number) => void) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private emit(chatId?: number) {
    this.listeners.forEach((listener) => listener(chatId));
  }

  private now() {
    return this.options.now?.() ?? Date.now();
  }

  private lock<T>(work: () => Promise<T>): Promise<T> {
    if (this.options.lock) return this.options.lock(work);
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private report(error: unknown) {
    this.options.onError?.(error);
  }

  /** Runs `work` after whatever was queued for this chat before it. */
  private inOrder<T>(chatId: number, work: () => Promise<T>): Promise<T> {
    const result = (this.lines.get(chatId) ?? Promise.resolve()).then(work);
    this.lines.set(
      chatId,
      result.catch(() => undefined),
    );
    return result;
  }

  /**
   * Something about a chat may have changed on the server, or, without an id,
   * about any of them: it is checked again before the next thing is sent.
   */
  stale(chatId?: number) {
    if (chatId === undefined) this.checked.clear();
    else this.checked.delete(chatId);
  }

  private recent(chatId: number) {
    const hit = this.checked.get(chatId);
    return hit && this.now() - hit.at < (this.options.freshFor ?? 0)
      ? hit.info
      : undefined;
  }

  private async info(chatId: number) {
    return this.recent(chatId) ?? this.api.chat(chatId);
  }

  /** The group as stored, if it was checked recently enough to send with. */
  private async ready(chatId: number) {
    if (!this.recent(chatId)) return undefined;
    const group = await this.group(chatId);
    if (!group || group.lost || group.pending) return undefined;
    // due for fresh keys: that takes the full check
    if (this.now() - (group.refreshed ?? 0) > REFRESH_MS) return undefined;
    return group;
  }

  // ---------------------------------------------------------------- set-up

  /** Registers this device and makes sure others can add it while it is away. */
  async start(name: string) {
    await this.trust.see(this.me, base64(this.device.account.publicKey));
    await this.api.register({
      id: this.device.deviceId,
      name,
      signatureKey: base64(this.device.signature.publicKey),
    });
    await this.lock(() => this.replenish());
    await this.checkLog().catch((err) => this.report(err));
  }

  /** Reads what is new in the key log and watches for impersonation of us. */
  checkLog() {
    return this.keyLog.monitor(this.me, base64(this.device.account.publicKey));
  }

  private async replenish() {
    const count = await this.api.keyPackages();
    const mine = await this.vault.list<KeyRecord>("keypkg");
    const lastResort = !count.lastResort || !mine.some((k) => k.lastResort);
    if (count.available >= PREKEYS_LOW && !lastResort) return;
    const make = async (isLast: boolean) => {
      const keys = await createKeyPackage(this.device);
      const { ref } = await inspectKeyPackage(keys.publicPackage);
      // the private half is saved before anyone can use the public one
      await this.vault.put("keypkg", ref, { ...keys, lastResort: isLast });
      return keys.publicPackage;
    };
    const packages: string[] = [];
    for (let i = count.available; i < PREKEYS; i++) {
      packages.push(await make(false));
    }
    await this.api.publishKeyPackages({
      packages,
      lastResort: lastResort ? await make(true) : undefined,
    });
  }

  // ---------------------------------------------------------------- receiving

  /** Processes everything waiting on the server. */
  async sync() {
    await this.lock(() => this.drain());
    await this.acked;
    await this.sendReceipts();
    await this.shareDetails();
  }

  /**
   * Like `sync`, for when the server says something arrived: calls made while
   * one is running are folded into one more pass, and what is owed in return
   * goes out afterwards so that it holds nothing up.
   */
  receive(): Promise<void> {
    if (this.receiving) {
      this.receiving.again = true;
      return this.receiving.done;
    }
    const running = { again: false, done: Promise.resolve() };
    this.receiving = running;
    running.done = (async () => {
      try {
        do {
          running.again = false;
          await this.lock(() => this.drain());
        } while (running.again);
      } finally {
        this.receiving = undefined;
      }
      this.receiptTimer ??= setTimeout(() => {
        this.receiptTimer = undefined;
        void this.sendReceipts()
          .then(() => this.shareDetails())
          .catch((err) => this.report(err));
      }, this.options.receiptDelay ?? 400);
    })();
    return running.done;
  }

  private async drain() {
    let joined = false;
    for (;;) {
      // or the server would hand us again what we are still confirming
      await this.acked;
      const { deliveries, more } = await this.api.sync();
      const upTo = new Map<number, number>();
      for (const delivery of deliveries) {
        try {
          await this.process(delivery);
          joined ||= delivery.kind === "WELCOME";
        } catch (err) {
          this.report(err);
          // a membership change that cannot be applied leaves us behind
          if (delivery.kind === "COMMIT") await this.fallBehind(delivery.chatId);
        }
        upTo.set(delivery.chatId, delivery.id);
        this.emit(delivery.chatId);
      }
      if (upTo.size) {
        // everything is stored: nothing here waits for the server to hear it
        this.acked = this.api
          .ack([...upTo].map(([chatId, id]) => ({ chatId, upTo: id })))
          .catch((err) => this.report(err));
      }
      if (!more || !deliveries.length) break;
    }
    await this.settle();
    if (joined) await this.replenish();
  }

  private group(chatId: number) {
    return this.vault.get<Group>("group", chatId);
  }

  private saveGroup(group: Group) {
    return this.vault.put("group", group.chatId, group);
  }

  private async process(delivery: Delivery) {
    const { chatId } = delivery;
    const group = await this.group(chatId);
    if (delivery.kind === "WELCOME") return this.welcome(delivery, group);
    if (!group || group.lost) return;

    if (group.pending) {
      if (delivery.epoch > group.pending.epoch) {
        await this.adopt(group);
      } else if (delivery.kind === "COMMIT") {
        // someone else's change for this epoch won
        delete group.pending;
        await this.saveGroup(group);
        if (epoch(deserialize(group.state)) === 0) {
          return void (await this.vault.delete("group", chatId));
        }
      }
    }
    const state = deserialize(group.state);
    if (delivery.epoch < epoch(state)) return;
    if (delivery.epoch > epoch(state)) return this.fallBehind(chatId);

    const result = await receive(state, delivery.data, this.trust.pins);
    if (result.kind === "message") {
      // stored before the ratchet moves on, so a crash cannot lose it
      await this.apply(group, result.sender, result.value as Payload, delivery);
      group.state = serialize(result.state);
      return this.saveGroup(group);
    }
    const before = members(state);
    if (!isActive(result.state)) {
      return void (await this.vault.delete("group", chatId));
    }
    // noted before the state moves on, or closing here would lose the notice;
    // being asked again writes the same one
    await this.noteChange(
      chatId,
      result.change.by.userId,
      before,
      members(result.state),
      delivery.id,
      delivery.createdAt,
    );
    group.state = serialize(result.state);
    await this.saveGroup(group);
  }

  private async welcome(delivery: Delivery, group?: Group) {
    const { chatId } = delivery;
    if (
      group &&
      !group.lost &&
      !group.pending &&
      epoch(deserialize(group.state)) >= delivery.epoch
    ) {
      return;
    }
    let found: { ref: string; keys: KeyRecord } | undefined;
    for (const ref of welcomeRefs(delivery.data)) {
      const keys = await this.vault.get<KeyRecord>("keypkg", ref);
      if (keys) found = { ref, keys };
    }
    if (!found) {
      await this.api.resync(chatId);
      throw new Error("An invitation used a key this device does not have");
    }
    const state = await join(delivery.data, found.keys, chatId, this.trust.pins);
    await this.saveGroup({
      chatId,
      state: serialize(state),
      seqOut: group?.seqOut ?? 0,
      seqIn: {},
      refreshed: this.now(),
    });
    if (!found.keys.lastResort) await this.vault.delete("keypkg", found.ref);
    await this.remember(chatId, members(state));
    if (!group) {
      await this.notice(chatId, { kind: "joined" }, delivery.id, delivery.createdAt);
    }
  }

  private async fallBehind(chatId: number) {
    const group = await this.group(chatId);
    if (!group || group.lost) return;
    await this.saveGroup({ ...group, lost: true, pending: undefined });
    await this.api.resync(chatId).catch((err) => this.report(err));
  }

  /** Decides what became of commits of ours that are still unconfirmed. */
  private async settle() {
    for (const group of await this.vault.list<Group>("group")) {
      if (!group.pending) continue;
      let status: GroupStatus;
      try {
        status = await this.api.state(group.chatId);
      } catch (err) {
        if (httpStatus(err) !== 404) throw err;
        await this.vault.delete("group", group.chatId);
        continue;
      }
      if (status.joined && status.epoch > group.pending.epoch) {
        await this.adopt(group);
      } else if (group.pending.epoch === 0) {
        await this.vault.delete("group", group.chatId);
      } else {
        delete group.pending;
        await this.saveGroup(group);
      }
      this.emit(group.chatId);
    }
  }

  private async adopt(group: Group) {
    const pending = group.pending!;
    const before = members(deserialize(group.state));
    const state = deserialize(pending.state);
    await this.remember(group.chatId, members(state), before);
    // the first commit creates the group: there is nothing to announce
    if (epoch(state) > 1) {
      // where the notice goes is settled first, so that doing this again after
      // being closed part way writes the same notice, not another
      if (pending.order === undefined) {
        const last = (await this.messages(group.chatId))
          .filter((m) => m.order !== UNSENT)
          .at(-1);
        pending.order = (last?.order ?? 0) + 0.001;
        await this.saveGroup(group);
      }
      await this.noteChange(
        group.chatId,
        this.me,
        before,
        members(state),
        pending.order,
        new Date(this.now()).toISOString(),
      );
    }
    group.state = pending.state;
    delete group.pending;
    group.refreshed = this.now();
    await this.saveGroup(group);
    const joined = members(state).some(
      (m) => !before.some((n) => n.deviceId === m.deviceId),
    );
    const details = await this.details(group.chatId);
    if (joined && details) {
      await this.vault.put("details", group.chatId, { ...details, share: true });
    }
  }

  private async noteChange(
    chatId: number,
    by: number,
    before: Member[],
    after: Member[],
    order: number,
    at: string,
  ) {
    await this.remember(chatId, after, before);
    const users = (list: Member[]) => unique(list.map((m) => m.userId));
    const had = users(before);
    const has = users(after);
    const notices: Notice[] = [];
    const added = has.filter((u) => !had.includes(u));
    const removed = had.filter((u) => !has.includes(u));
    if (added.length) notices.push({ kind: "added", by, users: added });
    if (removed.length) notices.push({ kind: "removed", by, users: removed });
    const devices = (from: Member[], to: Member[]) =>
      from.filter((m) => !to.some((n) => n.deviceId === m.deviceId));
    for (const m of devices(after, before)) {
      if (had.includes(m.userId)) {
        notices.push({ kind: "device-added", by, user: m.userId });
      }
    }
    for (const m of devices(before, after)) {
      if (has.includes(m.userId)) {
        notices.push({ kind: "device-removed", by, user: m.userId });
      }
    }
    for (const [i, notice] of notices.entries()) {
      await this.notice(chatId, notice, order + i / 10_000, at);
    }
  }

  private notice(chatId: number, notice: Notice, order: number, at: string) {
    const id = `notice-${order}-${notice.kind}`;
    return this.put({
      ...blank(chatId, id, this.me, at),
      type: "SYSTEM",
      status: "sent",
      seen: true,
      order,
      notice,
    });
  }

  private find(chatId: number, id: string) {
    return this.vault.get<Message>("msg", `${chatId}:${id}`);
  }

  private put(message: Message) {
    return this.vault.put("msg", `${message.chatId}:${message.id}`, message);
  }

  /**
   * Changes a stored message. Changes are made one at a time, each to what the
   * one before left, so that none of them is lost.
   */
  private edit(
    chatId: number,
    id: string,
    change: (message: Message) => Message | undefined,
  ) {
    const result = this.writes.then(async () => {
      const message = await this.find(chatId, id);
      const next = message && change(message);
      if (next) await this.put(next);
      return next;
    });
    this.writes = result.catch(() => undefined);
    return result;
  }

  private async apply(
    group: Group,
    sender: Member,
    payload: Payload,
    delivery: Delivery,
  ) {
    const { chatId } = delivery;
    const last = group.seqIn[sender.deviceId];
    if (last !== undefined && payload.seq > last + 1) {
      await this.notice(chatId, { kind: "gap" }, delivery.id - 0.5, delivery.createdAt);
    }
    group.seqIn[sender.deviceId] = Math.max(last ?? 0, payload.seq);

    if (payload.t === "message") {
      if (payload.head) {
        await this.keyLog.compare(payload.head).catch((err) => this.report(err));
      }
      if (await this.find(chatId, payload.id)) return;
      const sentAt = Math.min(payload.sentAt, this.now());
      const expires = payload.ttl ? sentAt + payload.ttl * 1000 : undefined;
      if (expires && expires <= this.now()) return;
      const original =
        payload.replyTo && (await this.find(chatId, payload.replyTo.id));
      await this.put({
        ...blank(chatId, payload.id, sender.userId, new Date(sentAt).toISOString()),
        type: payload.type,
        content: payload.content,
        // our own copy of a quoted message is more reliable than the sender's
        replyTo: original ? quote(original) : (payload.replyTo ?? null),
        forwarded: !!payload.forwarded,
        sentAt: new Date(sentAt).toISOString(),
        expiresAt: expires ? new Date(expires).toISOString() : null,
        status: "sent",
        seen: sender.userId === this.me,
        order: delivery.id,
      });
      if (sender.userId !== this.me) {
        this.owed.set(chatId, [...(this.owed.get(chatId) ?? []), payload.id]);
      }
      return;
    }
    if (payload.t === "receipt") {
      for (const id of payload.ids.slice(0, 500)) {
        await this.edit(chatId, id, (message) => {
          if (sender.userId === this.me) {
            return payload.kind === "read" ? { ...message, seen: true } : undefined;
          }
          if (message.senderId !== this.me) return undefined;
          const others = message.receipts.filter((r) => r.userId !== sender.userId);
          const old = message.receipts.find((r) => r.userId === sender.userId);
          return {
            ...message,
            receipts: [
              ...others,
              {
                userId: sender.userId,
                deliveredAt: old?.deliveredAt ?? delivery.createdAt,
                readAt:
                  old?.readAt ??
                  (payload.kind === "read" ? delivery.createdAt : null),
              },
            ],
          };
        });
      }
      return;
    }
    if (payload.t === "details") {
      return this.receiveDetails(chatId, sender.userId, payload);
    }
    await this.alter(chatId, sender.userId, payload);
  }

  /** Reactions, pins and deletions, whether ours or someone else's. */
  private async alter(
    chatId: number,
    by: number,
    event: Extract<Event, { t: "reaction" | "pin" | "delete" }>,
  ) {
    if (event.t === "reaction") {
      return void (await this.edit(chatId, event.id, (message) => {
        if (message.deleted) return undefined;
        const reactions = message.reactions.filter(
          (r) => !(r.userId === by && r.emoji === event.emoji),
        );
        if (event.add && event.emoji.length <= 16) {
          reactions.push({ userId: by, emoji: event.emoji });
        }
        return { ...message, reactions };
      }));
    }
    if (event.t === "pin") {
      return void (await this.edit(chatId, event.id, (message) =>
        message.deleted ? undefined : { ...message, pinned: event.pinned },
      ));
    }
    const message = await this.find(chatId, event.id);
    if (!message || message.deleted) return;
    if (by !== message.senderId) {
      const info = await this.api.chat(chatId);
      if (!info.moderators.includes(by)) return;
    }
    await this.erase(message);
  }

  private async erase(message: Message) {
    await this.edit(message.chatId, message.id, (now) => ({
      ...now,
      deleted: true,
      content: {},
      replyTo: null,
      reactions: [],
      pinned: false,
      starred: false,
    }));
    for (const other of await this.messages(message.chatId)) {
      if (other.replyTo?.id !== message.id) continue;
      await this.edit(message.chatId, other.id, (now) =>
        now.replyTo ? { ...now, replyTo: { ...now.replyTo, content: {} } } : undefined,
      );
    }
  }

  private async sendReceipts() {
    const owed = [...this.owed];
    this.owed.clear();
    for (const [chatId, ids] of owed) {
      await this.transmit(chatId, {
        t: "receipt",
        kind: "delivered",
        ids,
      }).catch((err) => this.report(err));
    }
  }

  // ---------------------------------------------------------------- the group

  private async allowedUsers(info: ChatInfo, roster: Member[]) {
    const record = (await this.vault.get<Roster>("chat", info.id)) ?? {
      allowed: [],
    };
    if (info.type === "DIRECT") {
      record.peer ??= info.participants.find((id) => id !== this.me);
      await this.vault.put("chat", info.id, record);
      return new Set([this.me, record.peer!]);
    }
    return new Set(
      [this.me, ...record.allowed, ...roster.map((m) => m.userId)].filter((id) =>
        info.participants.includes(id),
      ),
    );
  }

  /** Records who has been seen in the group, and forgets those removed. */
  private async remember(chatId: number, now: Member[], before: Member[] = []) {
    const record = (await this.vault.get<Roster>("chat", chatId)) ?? {
      allowed: [],
    };
    const present = now.map((m) => m.userId);
    const gone = before.map((m) => m.userId).filter((id) => !present.includes(id));
    record.allowed = unique([...record.allowed, ...present]).filter(
      (id) => !gone.includes(id),
    );
    await this.vault.put("chat", chatId, record);
  }

  /**
   * Brings the group up to date with the server and the chat, creating it if
   * needed. People are added only if this device already agrees they belong, or
   * the user is adding them now (`invite`), so the server cannot add anyone.
   */
  private async ensure(info: ChatInfo, invite: number[] = [], drained = false) {
    this.checked.delete(info.id);
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (attempt || !drained) await this.drain();
      const status = await this.api.state(info.id);
      const group = await this.group(info.id);
      if (!status.exists) {
        await this.create(info, status);
        continue;
      }
      if (!status.joined) throw new WaitingError();
      if (!group || group.lost || epoch(deserialize(group.state)) !== status.epoch) {
        if (group) await this.saveGroup({ ...group, lost: true });
        await this.api.resync(info.id);
        throw new WaitingError();
      }
      if (!(await this.update(info, status, group, invite))) {
        this.checked.set(info.id, { info, at: this.now() });
        return (await this.group(info.id))!;
      }
    }
    throw new Error("The conversation is changing. Try again in a moment.");
  }

  /** Key packages for those of `wanted` that pass every check. */
  private async collect(
    info: ChatInfo,
    wanted: DeviceRef[],
    allowed: Set<number>,
    /** members who will still be there after this change */
    staying: Member[] = [],
  ) {
    if (!wanted.length) return [];
    const claimed = await this.api.claim(
      info.id,
      wanted.map((d) => d.deviceId),
    );
    const accepted: { deviceId: string; keyPackage: string }[] = [];
    for (const item of claimed) {
      try {
        // what the certificate says counts, not what the server says
        const real = await inspectKeyPackage(item.keyPackage);
        if (
          real.userId !== item.userId ||
          real.deviceId !== item.deviceId ||
          !allowed.has(real.userId)
        ) {
          throw new Error("The server offered a device that does not belong here");
        }
        // checked before the key is pinned: see `checked` in conversation.ts
        if (
          staying.some(
            (m) => m.userId === real.userId && m.accountKey !== real.accountKey,
          )
        ) {
          throw new Error("A second security key was offered for a member");
        }
        if ((await this.trust.see(real.userId, real.accountKey)).key !== real.accountKey) {
          continue;
        }
        accepted.push(item);
      } catch (err) {
        this.report(err);
      }
    }
    return accepted;
  }

  private async create(info: ChatInfo, status: GroupStatus) {
    const state = await createConversation(this.device, info.id, this.trust.pins);
    const direct = await this.allowedUsers(info, []);
    const allowed = info.type === "DIRECT" ? direct : new Set(info.participants);
    const add = await this.collect(
      info,
      status.missing.filter(
        (d) => d.deviceId !== this.device.deviceId && allowed.has(d.userId),
      ),
      allowed,
    );
    const old = await this.group(info.id);
    // everyone listed when the conversation is first set up belongs in it
    await this.vault.put("chat", info.id, {
      ...(await this.vault.get<Roster>("chat", info.id)),
      allowed: [...allowed],
    });
    await this.submit(
      { chatId: info.id, state: serialize(state), seqOut: old?.seqOut ?? 0, seqIn: {} },
      state,
      add,
      [],
    );
  }

  /** Commits whatever the group is missing; false if there is nothing to do. */
  private async update(
    info: ChatInfo,
    status: GroupStatus,
    group: Group,
    invite: number[],
  ) {
    const state = deserialize(group.state);
    const allowed = await this.allowedUsers(info, members(state));
    const invited = invite.filter((id) => info.participants.includes(id));
    if (invited.length) {
      invited.forEach((id) => allowed.add(id));
      const record = await this.vault.get<Roster>("chat", info.id);
      await this.vault.put("chat", info.id, {
        ...record,
        allowed: unique([...(record?.allowed ?? []), ...invited]),
      });
    }
    const own = this.device.deviceId;
    const removed = status.stale.map((d) => d.deviceId).filter((id) => id !== own);
    const add = await this.collect(
      info,
      status.missing.filter((d) => d.deviceId !== own && allowed.has(d.userId)),
      allowed,
      members(state).filter((m) => !removed.includes(m.deviceId)),
    );
    // even with nobody coming or going, fresh keys now and then mean that a key
    // stolen from this device stops being useful
    const due = this.now() - (group.refreshed ?? 0) > REFRESH_MS;
    if (!add.length && !removed.length && !due) return false;
    await this.submit(group, state, add, removed);
    return true;
  }

  private async submit(
    group: Group,
    state: ClientState,
    add: { deviceId: string; keyPackage: string }[],
    removed: string[],
  ) {
    const inTree = members(state).filter((m) => removed.includes(m.deviceId));
    const built = await change(state, this.trust.pins, {
      add: add.map((a) => a.keyPackage),
      remove: inTree,
    });
    group.pending = { state: serialize(built.state), epoch: epoch(state) };
    await this.saveGroup(group);
    try {
      await this.api.commit(group.chatId, {
        epoch: group.pending.epoch,
        commit: built.commit,
        welcome: add.length ? built.welcome : undefined,
        added: add.map((a) => a.deviceId),
        removed,
      });
    } catch (err) {
      const status = httpStatus(err);
      // without an answer the commit stays pending until the server is asked
      if (!status) throw err;
      if (group.pending.epoch === 0) {
        await this.vault.delete("group", group.chatId);
      } else {
        delete group.pending;
        await this.saveGroup(group);
      }
      if (status !== 409) throw err;
    }
  }

  /** Creates or updates a conversation, adding the people the user chose. */
  async establish(chatId: number, invite: number[] = []) {
    const info = await this.api.chat(chatId);
    await this.lock(() => this.ensure(info, invite));
    this.emit(chatId);
    await this.shareDetails();
  }

  /** Applies pending membership changes, without creating anything. */
  async reconcile(chatId: number) {
    await this.lock(async () => {
      await this.drain();
      const status = await this.api.state(chatId);
      if (status.exists && status.joined) {
        await this.ensure(await this.api.chat(chatId), [], true);
      }
    });
    this.emit(chatId);
    await this.sendReceipts();
    await this.shareDetails();
  }

  // ---------------------------------------------------------------- details

  details(chatId: number) {
    return this.vault.get<StoredDetails>("details", chatId);
  }

  /** Changes a group's name, description or picture, for admins. */
  async setDetails(chatId: number, patch: Partial<GroupDetails>) {
    const info = await this.api.chat(chatId);
    if (!info.moderators.includes(this.me)) {
      throw new Error("Only admins can change group details");
    }
    // read and written in one go, or a change made meanwhile would be undone
    await this.lock(async () => {
      const old = await this.details(chatId);
      // "Group" until someone has named it; never a name the caller merely saw
      const next = cleanDetails({ name: "Group", ...old, ...patch });
      if (!next.name) throw new Error("A group needs a name");
      await this.vault.put("details", chatId, {
        ...next,
        version: Math.max((old?.version ?? 0) + 1, this.now()),
        official: true,
        // stays set until it has gone out
        share: true,
      });
    });
    this.emit(chatId);
    await this.publishDetails(chatId);
  }

  private async publishDetails(chatId: number) {
    const stored = await this.details(chatId);
    if (!stored) return;
    const { name, description, avatar, version } = stored;
    await this.transmit(chatId, {
      t: "details",
      version,
      name,
      description,
      avatar,
    });
    await this.lock(async () => {
      const now = await this.details(chatId);
      if (now?.version === version) {
        await this.vault.put("details", chatId, { ...now, share: false });
      }
    });
  }

  /** Tells newly added devices what the groups they joined are called. */
  private async shareDetails() {
    for (const [key, stored] of await this.vault.entries<StoredDetails>(
      "details",
    )) {
      const chatId = Number(key);
      if (!stored.share || this.sharing.has(chatId)) continue;
      this.sharing.add(chatId);
      try {
        const group = await this.group(chatId);
        if (group && !group.lost && !group.pending) {
          await this.publishDetails(chatId);
        }
      } catch (err) {
        this.report(err);
      } finally {
        this.sharing.delete(chatId);
      }
    }
  }

  private async receiveDetails(
    chatId: number,
    by: number,
    payload: Extract<Payload, { t: "details" }>,
  ) {
    const info = await this.api.chat(chatId);
    if (info.type !== "GROUP") return;
    const incoming = {
      version: payload.version,
      official: info.moderators.includes(by),
    };
    const current = await this.details(chatId);
    if (!supersedes(incoming, current)) return;
    const next = cleanDetails(payload);
    if (!next.name) return;
    await this.vault.put("details", chatId, { ...next, ...incoming });
  }

  /** Who can actually read the conversation, as this device sees it. */
  async roster(chatId: number) {
    const group = await this.group(chatId);
    if (!group) return undefined;
    const list = members(deserialize(group.state));
    return {
      waiting: !!group.lost,
      users: unique(list.map((m) => m.userId)),
      devices: list,
    };
  }

  // ---------------------------------------------------------------- sending

  private async transmit(
    chatId: number,
    event: Event,
    options: { notify?: boolean; mediaIds?: string[]; mediaSeconds?: number } = {},
    hooks: {
      /** asked once it is our turn: another tab may have got there first */
      unless?: () => Promise<boolean>;
      /** runs before anything else can touch the group */
      then?: (sent: { id: number }) => Promise<unknown>;
    } = {},
  ) {
    return this.lock(async () => {
      if (await hooks.unless?.()) return;
      for (let attempt = 0; ; attempt++) {
        // a group checked a moment ago needs one request, not half a dozen
        const quick = attempt ? undefined : await this.ready(chatId);
        let info = quick ? this.recent(chatId) : undefined;
        info ??= await this.api.chat(chatId);
        const group = quick ?? (await this.ensure(info));
        const state = deserialize(group.state);
        const peer = info.participants.find((id) => id !== this.me);
        if (
          info.type === "DIRECT" &&
          !members(state).some((m) => m.userId === peer)
        ) {
          this.checked.delete(chatId);
          if (quick) continue;
          throw new Error(
            "Your contact has no device that can receive messages yet",
          );
        }
        const seq = group.seqOut + 1;
        const sealed = await encryptMessage(state, { ...event, seq });
        group.state = serialize(sealed.state);
        await this.saveGroup(group);
        try {
          const sent = await this.api.send(chatId, {
            epoch: epoch(sealed.state),
            data: sealed.message,
            ...options,
          });
          await this.saveGroup({ ...group, seqOut: seq });
          await hooks.then?.(sent);
          return sent;
        } catch (err) {
          const status = httpStatus(err);
          if (status) this.checked.delete(chatId);
          // what a recent check let through is worth one careful attempt
          const refused = status === 409 || (!!quick && !!status && status < 500);
          if (!refused || attempt >= ATTEMPTS) throw err;
        }
      }
    });
  }

  /**
   * Stores the message at once and sends it after those written before it.
   * Resolves when the server has it.
   */
  async send(chatId: number, draft: Draft) {
    const id = base64(random(12)).replace(/[+/]/g, "_");
    const created = new Date(this.now()).toISOString();
    this.sending.add(id);
    // takes its place in line now: reading what it quotes must not let a later
    // message overtake it
    const stored = (async () => {
      const original = draft.replyTo
        ? await this.find(chatId, draft.replyTo)
        : undefined;
      const message: Message = {
        ...blank(chatId, id, this.me, created),
        type: draft.type,
        content: draft.content,
        replyTo: original ? quote(original) : (draft.quoted ?? null),
        forwarded: !!draft.forwarded,
        scheduledFor: draft.scheduledFor ?? null,
        status: draft.scheduledFor ? "scheduled" : "pending",
        seen: true,
        order: UNSENT,
      };
      await this.put(message);
      this.emit(chatId);
      return message;
    })();
    try {
      if (draft.scheduledFor) await stored;
      else await this.inOrder(chatId, async () => this.deliver(await stored));
    } finally {
      this.sending.delete(id);
    }
    return id;
  }

  private async deliver(message: Message) {
    const { chatId, id } = message;
    try {
      const info = await this.info(chatId);
      const ttl = info.disappearingSeconds ?? undefined;
      const sentAt = this.now();
      await this.transmit(
        chatId,
        {
          t: "message",
          id,
          sentAt,
          // lets recipients check they see the same key log as we do
          head: await this.keyLog.head(),
          type: message.type,
          content: message.content,
          replyTo: message.replyTo ?? undefined,
          forwarded: message.forwarded || undefined,
          ttl,
        },
        {
          notify: true,
          mediaIds: message.content.files?.map((f) => f.mediaId),
          mediaSeconds: ttl,
        },
        {
          // sent meanwhile, or deleted before its turn came
          unless: async () => {
            const now = await this.find(chatId, id);
            return !now || now.status === "sent";
          },
          then: (sent) =>
            this.edit(chatId, id, (now) => ({
              ...now,
              status: "sent",
              unsent: undefined,
              scheduledFor: null,
              sentAt: new Date(sentAt).toISOString(),
              expiresAt: ttl ? new Date(sentAt + ttl * 1000).toISOString() : null,
              order: sent.id,
            })),
        },
      );
    } catch (err) {
      // without an answer from the server it is worth trying again by itself
      await this.edit(chatId, id, (now) =>
        now.status === "sent"
          ? undefined
          : { ...now, status: "failed", unsent: httpStatus(err) ? undefined : true },
      );
      throw err;
    } finally {
      this.emit(chatId);
    }
  }

  /**
   * Sends what never got through: messages cut off by the page closing, and
   * those that failed for want of a connection in the last day.
   */
  async resume() {
    const since = this.now() - 24 * 60 * 60 * 1000;
    const waiting = (await this.all()).filter(
      (m) =>
        m.senderId === this.me &&
        !this.sending.has(m.id) &&
        (m.status === "pending" || (m.status === "failed" && m.unsent)) &&
        Date.parse(m.createdAt) > since,
    );
    waiting.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    await Promise.all(
      waiting.map((m) =>
        this.again(m.chatId, m.id).catch((err) => this.report(err)),
      ),
    );
  }

  /** Puts a stored message back in line, unless it is there already. */
  private async again(chatId: number, id: string) {
    if (this.sending.has(id)) return;
    this.sending.add(id);
    try {
      await this.inOrder(chatId, async () => {
        const message = await this.edit(chatId, id, (m) =>
          m.status === "sent" ? undefined : { ...m, status: "pending" },
        );
        if (!message) return;
        this.emit(chatId);
        await this.deliver(message);
      });
    } finally {
      this.sending.delete(id);
    }
  }

  async retry(chatId: number, id: string) {
    const message = await this.find(chatId, id);
    if (message?.status !== "failed") return;
    await this.again(chatId, id);
  }

  /** Sends scheduled messages that are due. They wait while the app is shut. */
  async sendDue() {
    for (const message of await this.vault.list<Message>("msg")) {
      if (
        message.status !== "scheduled" ||
        Date.parse(message.scheduledFor!) > this.now()
      ) {
        continue;
      }
      await this.edit(message.chatId, message.id, (m) => ({
        ...m,
        status: "pending",
        createdAt: new Date(this.now()).toISOString(),
      }));
      await this.again(message.chatId, message.id).catch((err) =>
        this.report(err),
      );
    }
  }

  /** Shown here at once, and taken back if it cannot be sent. */
  private async announce(
    chatId: number,
    event: Extract<Event, { t: "reaction" | "pin" }>,
    undo: Extract<Event, { t: "reaction" | "pin" }>,
  ) {
    await this.alter(chatId, this.me, event);
    this.emit(chatId);
    try {
      await this.inOrder(chatId, () => this.transmit(chatId, event));
    } catch (err) {
      await this.alter(chatId, this.me, undo);
      this.emit(chatId);
      throw err;
    }
  }

  async react(chatId: number, id: string, emoji: string, add: boolean) {
    const event = { t: "reaction", id, emoji, add } as const;
    await this.announce(chatId, event, { ...event, add: !add });
  }

  async pin(chatId: number, id: string, pinned: boolean) {
    const event = { t: "pin", id, pinned } as const;
    await this.announce(chatId, event, { ...event, pinned: !pinned });
  }

  async deleteForEveryone(chatId: number, id: string) {
    const message = await this.find(chatId, id);
    if (!message) return;
    if (message.status !== "sent") return this.deleteForMe(chatId, id);
    const event = { t: "delete", id } as const;
    await this.transmit(chatId, event);
    await this.erase(message);
    if (message.senderId === this.me) {
      for (const file of message.content.files ?? []) {
        await this.api
          .releaseMedia(chatId, file.mediaId)
          .catch((err) => this.report(err));
      }
    }
    this.emit(chatId);
  }

  async deleteForMe(chatId: number, id: string) {
    await this.vault.delete("msg", `${chatId}:${id}`);
    this.emit(chatId);
  }

  async star(chatId: number, id: string, starred: boolean) {
    await this.edit(chatId, id, (message) => ({ ...message, starred }));
    this.emit(chatId);
  }

  /** Marks a chat read here and, if the user allows it, tells the others. */
  async markRead(chatId: number, announce: boolean) {
    const unread = (await this.messages(chatId)).filter((m) => !m.seen);
    if (!unread.length) return;
    for (const message of unread) {
      await this.edit(chatId, message.id, (m) => ({ ...m, seen: true }));
    }
    this.emit(chatId);
    if (announce) {
      await this.transmit(chatId, {
        t: "receipt",
        kind: "read",
        ids: unread.map((m) => m.id),
      });
    }
  }

  // ---------------------------------------------------------------- reading

  /** The server's list of chats as last seen, to show before it answers. */
  savedChats<T>() {
    return this.vault.get<T>("cache", "chats");
  }

  saveChats(chats: unknown) {
    return this.vault.put("cache", "chats", chats);
  }

  private live(message: Message) {
    return !message.expiresAt || Date.parse(message.expiresAt) > this.now();
  }

  private async all(prefix = "") {
    const rows = await this.vault.list<Message>("msg", prefix);
    return rows
      .filter((m) => this.live(m))
      .sort(
        (a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt),
      );
  }

  async messages(chatId: number) {
    return (await this.all(`${chatId}:`)).filter((m) => m.status !== "scheduled");
  }

  async scheduled(chatId: number) {
    return (await this.all(`${chatId}:`)).filter((m) => m.status === "scheduled");
  }

  async summary(chatId: number) {
    const list = await this.messages(chatId);
    return {
      last: list.filter((m) => !m.notice).at(-1) ?? null,
      unread: list.filter((m) => !m.seen && !m.deleted).length,
    };
  }

  async starred() {
    return (await this.all()).filter((m) => m.starred).reverse();
  }

  async search(chatIds: number[], query: string) {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return (await this.all())
      .filter(
        (m) =>
          chatIds.includes(m.chatId) &&
          [m.content.text, ...(m.content.files ?? []).map((f) => f.name)]
            .join(" ")
            .toLowerCase()
            .includes(needle),
      )
      .reverse();
  }

  async purgeExpired() {
    for (const message of await this.vault.list<Message>("msg")) {
      if (!this.live(message)) await this.deleteForMe(message.chatId, message.id);
    }
  }

  async forget(chatId: number) {
    this.checked.delete(chatId);
    for (const message of await this.vault.list<Message>("msg", `${chatId}:`)) {
      await this.vault.delete("msg", `${chatId}:${message.id}`);
    }
    await this.vault.delete("group", chatId);
    await this.vault.delete("chat", chatId);
    await this.vault.delete("details", chatId);
    this.emit(chatId);
  }

  /** Everything another device of this account should receive. */
  exportHistory(limit: number) {
    return this.lock(() => readHistory(this.vault, limit, this.now()));
  }

  // ---------------------------------------------------------------- calls

  private async secret(chatId: number, wanted?: number) {
    let group = await this.group(chatId);
    if (!group || (wanted !== undefined && epoch(deserialize(group.state)) !== wanted)) {
      await this.lock(() => this.drain());
      group = await this.group(chatId);
    }
    if (!group || group.lost) throw new WaitingError();
    const state = deserialize(group.state);
    if (wanted !== undefined && epoch(state) !== wanted) {
      throw new Error("The call keys are out of step");
    }
    return state;
  }

  private async signalKey(state: ClientState, context: string) {
    return crypto.subtle.importKey(
      "raw",
      await exportSecret(state, "privy:call", context),
      "AES-GCM",
      false,
      ["encrypt", "decrypt"],
    );
  }

  /** Encrypts call set-up with a key only current group members can derive. */
  async sealSignal(
    chatId: number,
    context: string,
    value: unknown,
  ): Promise<SealedSignal> {
    const state = await this.secret(chatId);
    const iv = random(12);
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: utf8(context) },
      await this.signalKey(state, context),
      utf8(JSON.stringify(value)),
    );
    return { epoch: epoch(state), iv: base64(iv), data: base64(new Uint8Array(data)) };
  }

  async openSignal<T>(chatId: number, context: string, sealed: SealedSignal) {
    const state = await this.secret(chatId, sealed.epoch);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unbase64(sealed.iv), additionalData: utf8(context) },
      await this.signalKey(state, context),
      unbase64(sealed.data),
    );
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  }

  /** Eight digits derived from the group's keys, easy to read out. */
  private async digits(state: ClientState, context: string) {
    const bytes = await exportSecret(state, "privy:call-code", context, 6);
    const value = bytes.reduce((sum, byte) => sum * 256 + byte, 0);
    const code = String(value % 100_000_000).padStart(8, "0");
    return `${code.slice(0, 4)} ${code.slice(4)}`;
  }

  /**
   * A code that matches on both sides only if both hold the same group keys
   * and see the same media encryption certificates.
   */
  async callCode(chatId: number, callId: number, fingerprints: string[]) {
    return this.digits(
      await this.secret(chatId),
      `${callId}|${[...fingerprints].sort().join("|")}`,
    );
  }

  /**
   * The keys under which each participant of a group call sends, for those the
   * group's own state says are members. They change whenever the group does, so
   * whoever is removed cannot follow the call further.
   */
  async mediaKeys(chatId: number, callId: number, senders: MediaSender[]) {
    let state = await this.secret(chatId);
    const isMember = (s: MediaSender) =>
      members(state).some(
        (m) => m.userId === s.userId && m.deviceId === s.deviceId,
      );
    // someone may have been added by a change we have not processed yet
    if (!senders.every(isMember)) {
      await this.lock(() => this.drain());
      state = await this.secret(chatId);
    }
    const keys: { id: string; key: Bytes; signer: Bytes }[] = [];
    const signers = signatureKeys(state);
    for (const sender of senders.filter(isMember)) {
      keys.push({
        id: senderId(sender),
        // who the group says this device is, not who the server says
        signer: signers.get(`${sender.userId}:${sender.deviceId}`)!,
        key: await exportSecret(
          state,
          "privy:media",
          `${callId}|${sender.userId}|${sender.deviceId}|${sender.joinKey}`,
        ),
      });
    }
    return {
      epoch: epoch(state),
      keys,
      /** matches for everyone holding the same keys */
      code: await this.digits(state, `${callId}|group`),
    };
  }
}

function blank(chatId: number, id: string, senderId: number, at: string): Message {
  return {
    id,
    chatId,
    senderId,
    type: "TEXT",
    content: {},
    replyTo: null,
    forwarded: false,
    scheduledFor: null,
    sentAt: at,
    expiresAt: null,
    createdAt: at,
    deleted: false,
    pinned: false,
    starred: false,
    reactions: [],
    receipts: [],
    status: "pending",
    seen: false,
    order: UNSENT,
  };
}

const quote = (m: Message): Quote => ({
  id: m.id,
  senderId: m.senderId,
  type: m.type,
  content: m.deleted ? {} : { text: m.content.text?.slice(0, 300), files: m.content.files?.slice(0, 1) },
});
