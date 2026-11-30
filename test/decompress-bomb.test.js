"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Enc = require("../assets/js/core.js");

describe("decompression bomb protection", () => {
  it("rejects deflate-raw payloads that expand past the limit", async () => {
    const { CompressionStream } = require("node:stream/web");

    // Highly compressible payload larger than MAX when expanded
    const limit = Enc.MAX_DECOMPRESSED_BYTES;
    const big = new Uint8Array(limit + 64 * 1024);
    big.fill(0x41);

    const cs = new CompressionStream("deflate-raw");
    const compressed = new Uint8Array(
      await new Response(new Blob([big]).stream().pipeThrough(cs)).arrayBuffer()
    );
    assert.ok(compressed.length < big.length, "should compress well");

    // Craft unencrypted v2 bytes: header | compressed | crc32
    const header = Enc.makeHeader(false, true);
    const wire = new Uint8Array(1 + compressed.length + 4);
    wire[0] = header;
    wire.set(compressed, 1);
    const crc = Enc.crc32(compressed);
    wire[wire.length - 4] = (crc >>> 24) & 255;
    wire[wire.length - 3] = (crc >>> 16) & 255;
    wire[wire.length - 2] = (crc >>> 8) & 255;
    wire[wire.length - 1] = crc & 255;

    const tokens = Enc.bytesToTokens(wire);
    await assert.rejects(
      () => Enc.decode(tokens, ""),
      /حد مجاز|فشرده/
    );
  });
});
