import assert from "node:assert/strict";
import { test } from "node:test";
import { tuneOpus } from "./callMedia.ts";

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
