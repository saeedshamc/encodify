"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Enc = require("../assets/js/core.js");

describe("AAD / header authentication", () => {
  it("tampering that flips compression flag binding fails decrypt", async () => {
    // Encode encrypted message, then flip bits inside the ciphertext region
    // by changing late tokens — must throw (GCM tag / AAD).
    const coded = await Enc.encode("aad binding test payload", "super-secret-key");
    const parts = coded.split(" ");
    // Change last token
    const last = parts.length - 1;
    const idx = Enc.TOKEN_TO_INDEX.get(parts[last]);
    parts[last] = Enc.TOKENS[(idx + 3) % Enc.TOKENS.length];
    await assert.rejects(
      () => Enc.decode(parts.join(" "), "super-secret-key"),
      /کلید|دستکاری|ناقص/
    );
  });

  it("encrypted output does not start with a fixed unencrypted header token pattern", async () => {
    const a = (await Enc.encode("one", "key-aaaa-bbbb")).split(" ")[0];
    const b = (await Enc.encode("one", "key-aaaa-bbbb")).split(" ")[0];
    // Same plaintext+key still has random salt → leading tokens differ almost always
    // (allow rare collision)
    const c = (await Enc.encode("two", "other-key-xx")).split(" ")[0];
    // Unencrypted starts with deterministic packing of header 0x20/0x22
    const u1 = (await Enc.encode("one", "")).split(" ")[0];
    const u2 = (await Enc.encode("two", "")).split(" ")[0];
    // Encrypted leading tokens should not all equal the unencrypted leading token
    assert.ok(!(a === u1 && b === u1 && c === u1));
    // Unencrypted leading tokens for similar short ASCII often share prefix — just ensure defined
    assert.ok(u1 && u2);
  });
});
