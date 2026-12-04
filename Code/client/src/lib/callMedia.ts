/** Capture settings, device choice and codec tuning for calls. */

export type DeviceKind = "audioinput" | "videoinput" | "audiooutput";
export type DeviceChoice = Partial<Record<DeviceKind, string>>;

const STORAGE_KEY = "call-devices";
const AUDIO_BITRATE = 64000;

export function savedDevices(): DeviceChoice {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function saveDevice(kind: DeviceKind, id: string) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ ...savedDevices(), [kind]: id }),
  );
}

export const audioConstraints = (
  deviceId?: ConstrainDOMString,
): MediaTrackConstraints => ({
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: { ideal: 1 },
  ...(deviceId && { deviceId }),
});

export const videoConstraints = (
  deviceId?: ConstrainDOMString,
): MediaTrackConstraints => ({
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30 },
  ...(deviceId && { deviceId }),
});

export async function capture(video: boolean) {
  const { audioinput, videoinput } = savedDevices();
  const open = (mic?: string, camera?: string) =>
    navigator.mediaDevices.getUserMedia({
      audio: audioConstraints(mic && { exact: mic }),
      video: video && videoConstraints(camera && { exact: camera }),
    });
  try {
    // browsers treat a merely preferred device as optional, so insist on it
    return await open(audioinput, videoinput);
  } catch (err) {
    // but an unplugged one must not stop the call
    if ((err as Error).name !== "OverconstrainedError") throw err;
    return open();
  }
}

/**
 * Asks the other side for fuller, loss tolerant Opus voice. These parameters
 * describe what a peer wants to receive, so they go on the SDP we send.
 */
export function tuneOpus(sdp: string) {
  const wanted: Record<string, string> = {
    maxaveragebitrate: String(AUDIO_BITRATE),
    useinbandfec: "1",
  };
  let result = sdp;
  for (const [, payload] of sdp.matchAll(/^a=rtpmap:(\d+) opus\/48000.*$/gim)) {
    const fmtp = new RegExp(`^a=fmtp:${payload} ([^\r\n]*)`, "m");
    const existing = result.match(fmtp)?.[1];
    const params = new Map(
      (existing?.split(";") ?? []).map((p) => {
        const [key, value] = p.trim().split("=");
        return [key, value] as const;
      }),
    );
    for (const [key, value] of Object.entries(wanted)) params.set(key, value);
    const line = `a=fmtp:${payload} ${[...params]
      .map(([key, value]) => (value === undefined ? key : `${key}=${value}`))
      .join(";")}`;
    result =
      existing === undefined
        ? result.replace(
            new RegExp(`^(a=rtpmap:${payload} [^\r\n]*)(\r?\n)`, "m"),
            `$1$2${line}$2`,
          )
        : result.replace(fmtp, line);
  }
  return result;
}

/** Prefers redundant audio (RED), which repeats recent packets to hide loss. */
export function preferRedundantAudio(connection: RTCPeerConnection) {
  const codecs = RTCRtpReceiver.getCapabilities?.("audio")?.codecs;
  if (!codecs) return;
  const rank = (mime: string) =>
    ["audio/red", "audio/opus"].indexOf(mime.toLowerCase()) + 1 || 3;
  const ordered = [...codecs].sort(
    (a, b) => rank(a.mimeType) - rank(b.mimeType),
  );
  for (const transceiver of connection.getTransceivers()) {
    if (transceiver.sender.track?.kind !== "audio") continue;
    try {
      transceiver.setCodecPreferences?.(ordered);
    } catch {
      // an unsupported list leaves the browser's own order in place
    }
  }
}
