import assert from "node:assert/strict";
import { test } from "node:test";
import { groupVideoProfile, rankVideoCodec, tuneOpus } from "./callMedia.ts";

const sdp = (...lines: string[]) => lines.join("\r\n") + "\r\n";

test("adds bitrate and error correction to existing Opus parameters", () => {
  const tuned = tuneOpus(
    sdp(
      "a=rtpmap:111 opus/48000/2",
      "a=fmtp:111 minptime=10;useinbandfec=0",
      "a=rtpmap:63 red/48000/2",
      "a=fmtp:63 111/111",
    ),
  );
  assert.match(
    tuned,
    /a=fmtp:111 minptime=10;useinbandfec=1;maxaveragebitrate=64000\r\n/,
  );
  assert.match(tuned, /a=fmtp:63 111\/111\r\n/);
});

test("creates the parameter line when Opus has none", () => {
  assert.equal(
    tuneOpus(sdp("a=rtpmap:109 opus/48000/2", "a=sendrecv")),
    sdp(
      "a=rtpmap:109 opus/48000/2",
      "a=fmtp:109 maxaveragebitrate=64000;useinbandfec=1",
      "a=sendrecv",
    ),
  );
});

test("leaves descriptions without Opus alone", () => {
  const video = sdp("a=rtpmap:96 VP8/90000");
  assert.equal(tuneOpus(video), video);
});

test("sends a smaller picture the more people there are to receive", () => {
  const sizes = [1, 3, 7].map(groupVideoProfile);
  assert.deepEqual(
    sizes.map((p) => p.height),
    [720, 540, 360],
  );
  // what one person downloads stays within a modest connection
  for (let others = 1; others <= 7; others++) {
    assert.ok(others * groupVideoProfile(others).bitrate <= 3_500_000);
  }
});

test("prefers VP9 profile 0, then H.264, then VP8", () => {
  const ordered = [
    { mimeType: "video/rtx" },
    { mimeType: "video/VP8" },
    { mimeType: "video/VP9", sdpFmtpLine: "profile-id=2" },
    { mimeType: "video/H264" },
    { mimeType: "video/VP9", sdpFmtpLine: "profile-id=0" },
  ].sort((a, b) => rankVideoCodec(a) - rankVideoCodec(b));
  assert.deepEqual(
    ordered.map((c) => `${c.mimeType} ${c.sdpFmtpLine ?? ""}`.trim()),
    [
      "video/VP9 profile-id=0",
      "video/H264",
      "video/VP8",
      "video/VP9 profile-id=2",
      "video/rtx",
    ],
  );
});
