/**
 * This browser's part in a group call: one connection to the media server, which
 * takes our encrypted frames and sends us everyone else's.
 */
import {
  groupVideoProfile,
  tuneOpus,
  tuneSender,
  type VideoProfile,
} from "../callMedia";
import { type Messenger, senderId } from "../messaging/engine";
import { GroupCallsService } from "../../services/misc.service";
import type { GroupCall, TrackKind } from "../../types/api";
import type {
  SlotReport,
  TransformOptions,
  WorkerMessage,
} from "./frames.worker";

const GATHER_MS = 2000;
const CONNECT_MS = 20_000;

export interface Tile {
  userId: number;
  stream: MediaStream;
  video: boolean;
  /** false while frames arrive that we cannot decrypt */
  readable: boolean;
}

export interface Snapshot {
  connected: boolean;
  tiles: Tile[];
  code?: string;
}

interface Slot {
  userId: number;
  kind: TrackKind;
  sender: string;
}

const standard = () => "RTCRtpScriptTransform" in window;

/** Whether this browser lets us get at frames to encrypt them. */
export const groupCallsSupported = () =>
  typeof window !== "undefined" &&
  "RTCRtpSender" in window &&
  (standard() || "createEncodedStreams" in RTCRtpSender.prototype);

/** Waits for the addresses to be collected into the description. */
function gathered(connection: RTCPeerConnection) {
  if (connection.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      connection.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => {
      if (connection.iceGatheringState === "complete") done();
    };
    const timer = setTimeout(done, GATHER_MS);
    connection.addEventListener("icegatheringstatechange", check);
  });
}

function connected(connection: RTCPeerConnection) {
  return new Promise<void>((resolve, reject) => {
    const check = () => {
      const state = connection.connectionState;
      if (state !== "connected" && state !== "failed" && state !== "closed") {
        return;
      }
      clearTimeout(timer);
      connection.removeEventListener("connectionstatechange", check);
      if (state === "connected") resolve();
      else reject(new Error("The call connection failed"));
    };
    const timer = setTimeout(
      () => reject(new Error("The call did not connect")),
      CONNECT_MS,
    );
    connection.addEventListener("connectionstatechange", check);
    check();
  });
}

export class GroupCallSession {
  view: GroupCall;
  local: MediaStream;
  private readonly me: number;
  private readonly messenger: Messenger;
  private readonly worker: Worker;
  private connection?: RTCPeerConnection;
  /** how this join is told apart from any other of ours */
  private joinKey = "";
  private isConnected = false;
  private closed = false;
  private code?: string;
  /** the size of picture we are sending now */
  private profile?: VideoProfile;
  /** whose each incoming track is, by its place in the connection */
  private readonly slots = new Map<string, Slot>();
  private readonly tracks = new Map<string, MediaStreamTrack>();
  private readonly unreadable = new Set<string>();
  private readonly streams = new Map<number, MediaStream>();
  private readonly senders = new Set<string>();
  /** negotiation and key changes happen one at a time */
  private queue: Promise<unknown> = Promise.resolve();

  private readonly changed: (snapshot: Snapshot) => void;
  private readonly ended: (reason?: string) => void;

  constructor(options: {
    view: GroupCall;
    me: number;
    messenger: Messenger;
    media: MediaStream;
    changed: (snapshot: Snapshot) => void;
    ended: (reason?: string) => void;
  }) {
    this.view = options.view;
    this.me = options.me;
    this.messenger = options.messenger;
    this.local = options.media;
    this.changed = options.changed;
    this.ended = options.ended;
    this.worker = new Worker(new URL("./frames.worker.ts", import.meta.url), {
      type: "module",
    });
    this.worker.onmessage = ({ data }: MessageEvent<SlotReport>) => {
      if (data.readable) this.unreadable.delete(data.slot);
      else this.unreadable.add(data.slot);
      this.publishSnapshot();
    };
    this.worker.onerror = () => this.fail("Call encryption stopped working");
  }

  private post(message: WorkerMessage, transfer: Transferable[] = []) {
    this.worker.postMessage(message, transfer);
  }

  /** Puts frame encryption between a codec and the network. */
  private protect(
    target: RTCRtpSender | RTCRtpReceiver,
    options: TransformOptions,
  ) {
    if (standard()) {
      target.transform = new RTCRtpScriptTransform(this.worker, options);
      return;
    }
    const { readable, writable } = (
      target as unknown as {
        createEncodedStreams: () => {
          readable: ReadableStream;
          writable: WritableStream;
        };
      }
    ).createEncodedStreams();
    this.post({ type: "pipe", options, readable, writable }, [
      readable,
      writable,
    ]);
  }

  private run<T>(work: () => Promise<T>) {
    const result = this.queue.then(async () => {
      if (this.closed) throw new Error("The call is over");
      return work();
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  join(iceServers: RTCIceServer[]) {
    return this.run(async () => {
      const id = this.view.id;
      this.view = await GroupCallsService.join(id);
      const mine = this.view.participants.find((p) => p.userId === this.me);
      if (!mine) throw new Error("Could not join the call");
      this.joinKey = mine.joinKey;
      // nothing can be sent until our key is in place
      await this.loadKeys();

      const connection = new RTCPeerConnection({
        iceServers,
        bundlePolicy: "max-bundle",
        ...(!standard() && { encodedInsertableStreams: true }),
      } as RTCConfiguration);
      this.connection = connection;
      connection.ontrack = ({ receiver, track, transceiver }) => {
        const slot = transceiver.mid!;
        this.protect(receiver, {
          side: "receive",
          kind: track.kind as TrackKind,
          slot,
        });
        this.tracks.set(slot, track);
        this.publishSnapshot();
      };

      const sending = this.local.getTracks().map((track) => {
        const kind = track.kind as TrackKind;
        const transceiver = connection.addTransceiver(track, {
          direction: "sendonly",
          streams: [this.local],
          ...(kind === "video" && {
            sendEncodings: [{ maxBitrate: this.wanted().bitrate }],
          }),
        });
        // before anything is negotiated, so no frame can leave unsealed
        this.protect(transceiver.sender, { side: "send", kind, slot: "" });
        // the codecs whose frames the clear header bytes are laid out for
        const codec = kind === "video" ? "video/vp8" : "audio/opus";
        transceiver.setCodecPreferences(
          RTCRtpReceiver.getCapabilities(kind)!.codecs.filter(
            (c) => c.mimeType.toLowerCase() === codec,
          ),
        );
        return { transceiver, kind };
      });

      await connection.setLocalDescription(await connection.createOffer());
      await gathered(connection);
      const { sdp } = await GroupCallsService.publish(
        id,
        tuneOpus(connection.localDescription!.sdp),
        sending.map((s) => ({ mid: s.transceiver.mid!, kind: s.kind })),
      );
      await connection.setRemoteDescription({ type: "answer", sdp });
      await connected(connection);
      connection.onconnectionstatechange = () => {
        if (connection.connectionState === "failed") {
          this.fail("The call connection was lost");
        }
      };
      await GroupCallsService.ready(id);
      this.isConnected = true;
      await this.shape();
      await this.loadKeys();
      await this.receive();
    });
  }

  private holds(view: GroupCall) {
    return (
      ["RINGING", "ONGOING"].includes(view.status) &&
      view.participants.some(
        (p) => p.userId === this.me && p.joinKey === this.joinKey,
      )
    );
  }

  /** Takes in what the server now says about the call. */
  update(view: GroupCall) {
    if (this.closed || view.id !== this.view.id || !this.joinKey) return;
    if (!this.holds(view)) return void this.verify(view);
    this.view = view;
    void this.refresh();
    if (this.isConnected) void this.shape();
  }

  private wanted() {
    return groupVideoProfile(this.view.participants.length - 1);
  }

  /** Sizes what we send to the number of people receiving it. */
  async shape(changedDevice = false) {
    const profile = this.wanted();
    const same = this.profile?.bitrate === profile.bitrate;
    if (this.closed || (same && !changedDevice)) return;
    this.profile = profile;
    for (const sender of this.connection?.getSenders() ?? []) {
      if (!sender.track) continue;
      if (sender.track.kind === "video") {
        await sender.track
          .applyConstraints({
            width: { ideal: profile.width },
            height: { ideal: profile.height },
            frameRate: { ideal: profile.frameRate },
          })
          .catch((err) => console.warn("Group call:", err));
      }
      await tuneSender(sender, profile.bitrate);
    }
  }

  /**
   * Leaves if the server really has let us go: news that reaches us late, from
   * before we joined, looks the same.
   */
  private async verify(news: GroupCall) {
    try {
      const calls = await GroupCallsService.active();
      const now = calls.find((c) => c.id === this.view.id);
      if (now && this.holds(now)) return;
      const moved = now?.participants.some((p) => p.userId === this.me);
      // a call still going on that we can no longer see has shut us out
      const over = !now && !["RINGING", "ONGOING"].includes(news.status);
      this.fail(
        over
          ? undefined
          : moved
            ? "You joined this call somewhere else"
            : "You are no longer in this call",
        false,
      );
    } catch (err) {
      console.warn("Group call:", err);
    }
  }

  /** Brings keys and incoming media up to date. */
  refresh() {
    if (!this.isConnected) return Promise.resolve();
    return this.run(async () => {
      await this.loadKeys();
      await this.receive();
    }).catch((err) => {
      if (!this.closed) console.warn("Group call:", err);
    });
  }

  private async loadKeys() {
    const { epoch, keys, code } = await this.messenger.mediaKeys(
      this.view.conversationId,
      this.view.id,
      this.view.participants,
    );
    const mine = this.view.participants.find((p) => p.userId === this.me)!;
    let sealing = false;
    const current = new Set<string>();
    for (const { id, key, signer } of keys) {
      const imported = await crypto.subtle.importKey(
        "raw",
        key,
        "AES-GCM",
        false,
        ["encrypt", "decrypt"],
      );
      key.fill(0);
      if (id === senderId(mine)) {
        // frames are signed with this device's key; the worker cannot export it
        const sign = await crypto.subtle.importKey(
          "pkcs8",
          new Uint8Array(this.messenger.device.signature.signKey),
          "Ed25519",
          false,
          ["sign"],
        );
        this.post({ type: "seal", epoch, key: imported, sign, id });
        sealing = true;
      } else {
        current.add(id);
        this.senders.add(id);
        const verify = await crypto.subtle.importKey(
          "raw",
          signer,
          "Ed25519",
          false,
          ["verify"],
        );
        this.post({ type: "open", sender: id, epoch, key: imported, verify });
      }
    }
    if (!sealing) throw new Error("This device is not in the conversation");
    for (const id of this.senders) {
      if (!current.has(id)) {
        this.senders.delete(id);
        this.post({ type: "forget", sender: id });
      }
    }
    this.code = code;
    this.publishSnapshot();
  }

  /** Asks for the media of anyone we are not yet receiving. */
  private async receive() {
    const present = new Set(this.view.participants.map(senderId));
    for (const [slot, { sender }] of this.slots) {
      if (!present.has(sender)) this.slots.delete(slot);
    }
    const missing = this.view.participants.some(
      (p) =>
        p.userId !== this.me &&
        p.ready &&
        p.kinds.some(
          (kind) =>
            ![...this.slots.values()].some(
              (s) => s.sender === senderId(p) && s.kind === kind,
            ),
        ),
    );
    if (!missing) return this.publishSnapshot();
    const id = this.view.id;
    const offer = await GroupCallsService.subscribe(id);
    for (const track of offer.tracks) {
      const sender = senderId(track);
      this.slots.set(track.mid, {
        userId: track.userId,
        kind: track.kind,
        sender,
      });
      this.unreadable.delete(track.mid);
      this.post({ type: "assign", slot: track.mid, sender });
    }
    if (offer.sdp) {
      const connection = this.connection!;
      try {
        await connection.setRemoteDescription({
          type: "offer",
          sdp: offer.sdp,
        });
        await connection.setLocalDescription(await connection.createAnswer());
        await gathered(connection);
        await GroupCallsService.answer(id, connection.localDescription!.sdp);
      } catch (err) {
        // a half-made exchange cannot be repaired
        this.fail("The call connection was lost. Join again.");
        throw err;
      }
    }
    this.publishSnapshot();
  }

  private publishSnapshot() {
    if (this.closed) return;
    const tiles = this.view.participants
      .filter((p) => p.userId !== this.me)
      .map((p) => {
        const slots = [...this.slots].filter(
          ([slot, s]) => s.sender === senderId(p) && this.tracks.has(slot),
        );
        const wanted = slots.map(([slot]) => this.tracks.get(slot)!);
        let stream = this.streams.get(p.userId);
        const same =
          stream &&
          stream.getTracks().length === wanted.length &&
          wanted.every((t) => stream!.getTracks().includes(t));
        // a new object tells the page to attach it afresh
        if (!same) {
          stream = new MediaStream(wanted);
          this.streams.set(p.userId, stream);
        }
        return {
          userId: p.userId,
          stream: stream!,
          video: slots.some(([, s]) => s.kind === "video"),
          readable: !slots.some(([slot]) => this.unreadable.has(slot)),
        };
      });
    this.changed({ connected: this.isConnected, tiles, code: this.code });
  }

  sender(kind: TrackKind) {
    return this.connection?.getSenders().find((s) => s.track?.kind === kind);
  }

  private fail(reason?: string, tellServer = true) {
    if (this.closed) return;
    this.leave(tellServer);
    this.ended(reason);
  }

  leave(tellServer = true) {
    if (this.closed) return;
    this.closed = true;
    this.connection?.close();
    this.local.getTracks().forEach((t) => t.stop());
    this.worker.terminate();
    if (tellServer && this.joinKey) {
      void GroupCallsService.leave(this.view.id).catch(() => undefined);
    }
  }
}
