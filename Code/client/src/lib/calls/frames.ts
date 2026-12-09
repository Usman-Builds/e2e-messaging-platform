/**
 * Encryption of each audio and video frame in a group call, in the spirit of
 * SFrame (RFC 9605), so the server forwarding the media cannot hear or see it.
 *
 * Every participant sends under a key of their own, derived from the chat's MLS
 * group. Every member holds every sender's key, or they could not decrypt, so
 * the key alone does not prove who sent a frame: a member working with the media
 * server could seal frames as someone else. Each frame is therefore also signed
 * with the sender's device key, the one the MLS group lists for that device. A
 * sealed frame is
 *
 *   clear header | AES-GCM ciphertext and tag | signature (64)
 *     | IV (12) | epoch (4) | header length | version
 *
 * The few clear bytes are what the receiving browser needs to put frames back
 * together; they and the trailer are authenticated. The signature covers
 * everything before it, the trailer, and the sender's identity in the call.
 */

export type FrameKind = "audio" | "video";

const VERSION = 2;
const IV = 12;
const TAG = 16;
const SIG = 64;
const TRAILER = IV + 4 + 1 + 1;
const LABEL = new TextEncoder().encode("privy:frame:v2|");
/** how many epochs of a sender's keys are kept for frames still in flight */
const KEPT_EPOCHS = 4;
/** how far behind the newest frame another may arrive and still be accepted */
const WINDOW = 4096;

/** The Opus table-of-contents byte, or the VP8 payload header (RFC 6386 9.1). */
export function clearLength(kind: FrameKind, frameType: string | undefined) {
  if (kind === "audio") return 1;
  return frameType === "key" ? 10 : 3;
}

const additional = (header: Uint8Array, trailer: Uint8Array) => {
  const result = new Uint8Array(header.length + trailer.length - IV);
  result.set(header);
  result.set(trailer.subarray(IV), header.length);
  return result;
};

/** What a signature is made over: who sent the frame, then the frame itself. */
function signedBy(sender: string, ...body: Uint8Array[]) {
  const parts = [LABEL, new TextEncoder().encode(sender), Uint8Array.of(0), ...body];
  const result = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    result.set(part, at);
    at += part.length;
  }
  return result;
}

/** Seals one participant's outgoing frames. */
export class Sealer {
  private current?: {
    epoch: number;
    key: CryptoKey;
    sign: CryptoKey;
    id: string;
  };
  private readonly salt = crypto.getRandomValues(new Uint8Array(4));
  private counter = 0;

  /** `sign` is this device's Ed25519 key; `id` is how the others know the sender. */
  use(epoch: number, key: CryptoKey, sign: CryptoKey, id: string) {
    this.current = { epoch, key, sign, id };
  }

  /** Nothing is returned, and so nothing sent, while there is no key. */
  async seal(frame: Uint8Array, clear: number) {
    const current = this.current;
    if (!current) return undefined;
    const length = Math.min(clear, frame.length);
    const trailer = new Uint8Array(TRAILER);
    const view = new DataView(trailer.buffer);
    // the counter never repeats under this salt, so neither does an IV
    trailer.set(this.salt);
    view.setBigUint64(4, BigInt(++this.counter));
    view.setUint32(IV, current.epoch);
    trailer[IV + 4] = length;
    trailer[IV + 5] = VERSION;
    const header = frame.slice(0, length);
    const sealed = new Uint8Array(
      await crypto.subtle.encrypt(
        {
          name: "AES-GCM",
          iv: trailer.slice(0, IV),
          additionalData: additional(header, trailer),
        },
        current.key,
        frame.slice(length),
      ),
    );
    const signature = new Uint8Array(
      await crypto.subtle.sign(
        "Ed25519",
        current.sign,
        signedBy(current.id, header, sealed, trailer),
      ),
    );
    const result = new Uint8Array(length + sealed.length + SIG + TRAILER);
    result.set(header);
    result.set(sealed, length);
    result.set(signature, length + sealed.length);
    result.set(trailer, length + sealed.length + SIG);
    return result;
  }
}

interface Replay {
  newest: number;
  seen: Set<number>;
}

interface SenderKeys {
  key: CryptoKey;
  /** the public key the group lists for the sender's device */
  verify: CryptoKey;
}

/** Opens other participants' frames, each with that participant's keys. */
export class Opener {
  private readonly keys = new Map<string, Map<number, SenderKeys>>();
  private readonly replays = new Map<string, Replay>();

  add(sender: string, epoch: number, key: CryptoKey, verify: CryptoKey) {
    const epochs = this.keys.get(sender) ?? new Map<number, SenderKeys>();
    epochs.set(epoch, { key, verify });
    for (const old of [...epochs.keys()]
      .sort((a, b) => b - a)
      .slice(KEPT_EPOCHS)) {
      epochs.delete(old);
    }
    this.keys.set(sender, epochs);
  }

  forget(sender: string) {
    this.keys.delete(sender);
    for (const id of this.replays.keys()) {
      if (id.startsWith(`${sender}|`)) this.replays.delete(id);
    }
  }

  /**
   * Nothing is returned for a frame that is not sealed and signed by this
   * sender: it is never passed through as it came.
   */
  async open(sender: string, kind: FrameKind, frame: Uint8Array) {
    if (
      frame.length < TRAILER + SIG + TAG ||
      frame[frame.length - 1] !== VERSION
    ) {
      return undefined;
    }
    const trailer = frame.slice(frame.length - TRAILER);
    const view = new DataView(trailer.buffer);
    const epoch = view.getUint32(IV);
    const length = trailer[IV + 4];
    const sealedEnd = frame.length - TRAILER - SIG;
    if (length > sealedEnd - TAG) return undefined;
    const keys = this.keys.get(sender)?.get(epoch);
    if (!keys) return undefined;
    const counter = Number(view.getBigUint64(4));
    const id = `${sender}|${kind}|${epoch}`;
    const replay = this.replays.get(id) ?? { newest: 0, seen: new Set() };
    if (counter <= replay.newest - WINDOW || replay.seen.has(counter)) {
      return undefined;
    }
    const header = frame.slice(0, length);
    // a frame the sender did not sign is dropped before anything is decrypted
    try {
      const genuine = await crypto.subtle.verify(
        "Ed25519",
        keys.verify,
        frame.slice(sealedEnd, sealedEnd + SIG),
        signedBy(sender, frame.subarray(0, sealedEnd), trailer),
      );
      if (!genuine) return undefined;
    } catch {
      return undefined;
    }
    let plain: Uint8Array;
    try {
      plain = new Uint8Array(
        await crypto.subtle.decrypt(
          {
            name: "AES-GCM",
            iv: trailer.slice(0, IV),
            additionalData: additional(header, trailer),
          },
          keys.key,
          frame.slice(length, sealedEnd),
        ),
      );
    } catch {
      return undefined;
    }
    // only a genuine frame may move the window
    replay.newest = Math.max(replay.newest, counter);
    replay.seen.add(counter);
    if (replay.seen.size > WINDOW * 2) {
      for (const old of replay.seen) {
        if (old <= replay.newest - WINDOW) replay.seen.delete(old);
      }
    }
    this.replays.set(id, replay);
    const result = new Uint8Array(length + plain.length);
    result.set(header);
    result.set(plain, length);
    return result;
  }
}
