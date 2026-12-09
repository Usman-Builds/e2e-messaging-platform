/** Runs frame encryption off the main thread, between the codec and the network. */
import { clearLength, type FrameKind, Opener, Sealer } from "./frames.ts";

export interface TransformOptions {
  side: "send" | "receive";
  kind: FrameKind;
  /** which incoming track this is; whose it is comes in an `assign` message */
  slot: string;
}

export type WorkerMessage =
  | { type: "seal"; epoch: number; key: CryptoKey; sign: CryptoKey; id: string }
  | {
      type: "open";
      sender: string;
      epoch: number;
      key: CryptoKey;
      verify: CryptoKey;
    }
  | { type: "assign"; slot: string; sender: string }
  | { type: "forget"; sender: string }
  | {
      type: "pipe";
      options: TransformOptions;
      readable: ReadableStream;
      writable: WritableStream;
    };

/** Tells the page whether what arrives in a slot can be decrypted. */
export interface SlotReport {
  slot: string;
  readable: boolean;
}

interface EncodedFrame {
  data: ArrayBuffer;
  type?: string;
}

const sealer = new Sealer();
const opener = new Opener();
const slots = new Map<string, string>();
const reported = new Map<string, boolean>();

function report(slot: string, readable: boolean) {
  if (reported.get(slot) === readable) return;
  reported.set(slot, readable);
  postMessage({ slot, readable } satisfies SlotReport);
}

function pipe(
  readable: ReadableStream,
  writable: WritableStream,
  { side, kind, slot }: TransformOptions,
) {
  const transform = new TransformStream<EncodedFrame, EncodedFrame>({
    // a frame that cannot be sealed or opened is dropped
    async transform(frame, controller) {
      const data = new Uint8Array(frame.data);
      let result: Uint8Array | undefined;
      if (side === "send") {
        result = await sealer.seal(data, clearLength(kind, frame.type));
      } else {
        const sender = slots.get(slot);
        result = sender ? await opener.open(sender, kind, data) : undefined;
        report(slot, !!result);
      }
      if (!result) return;
      frame.data = result.buffer as ArrayBuffer;
      controller.enqueue(frame);
    },
  });
  void readable
    .pipeThrough(transform)
    .pipeTo(writable)
    .catch(() => undefined);
}

addEventListener("message", ({ data }: MessageEvent<WorkerMessage>) => {
  if (data.type === "seal") {
    sealer.use(data.epoch, data.key, data.sign, data.id);
  }
  if (data.type === "open") {
    opener.add(data.sender, data.epoch, data.key, data.verify);
  }
  if (data.type === "forget") opener.forget(data.sender);
  if (data.type === "assign") {
    slots.set(data.slot, data.sender);
    reported.delete(data.slot);
  }
  if (data.type === "pipe") pipe(data.readable, data.writable, data.options);
});

// browsers with the standard `RTCRtpScriptTransform` hand the streams over here
addEventListener("rtctransform", (event) => {
  const { transformer } = event as unknown as {
    transformer: {
      readable: ReadableStream;
      writable: WritableStream;
      options: TransformOptions;
    };
  };
  pipe(transformer.readable, transformer.writable, transformer.options);
});
