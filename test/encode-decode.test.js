"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Enc = require("../assets/js/core.js");

describe("unencrypted round-trips", () => {
  it("rejects empty-after-trim", async () => {
    await assert.rejects(() => Enc.encode("   "), /خالی/);
  });

  const samples = [
    ["ASCII", "Hello, World!"],
    ["Persian", "سلام دنیا، حال شما چطور است؟"],
    ["mixed RTL/LTR", "متن فارسی with English و 123"],
    ["emoji text", "سلام 😀🎉🚀"],
    ["URL", "https://example.com/path?q=1&x=ی"],
    ["vless", "vless://uuid@host:443?encryption=none&security=tls&type=ws&path=/ws#name"],
    ["vmess", "vmess://eyJ2IjoiMiIsInBzIjoiVGVzdCIsImFkZCI6ImV4YW1wbGUuY29tIiwicG9ydCI6IjQ0MyJ9"],
    ["newlines", "line1\nline2\r\nline3\ttab"],
    ["compressible", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
    ["incompressible-ish", "aB3$xY9!qW2@eR5#tY8%uI0^"]
  ];

  for (const [name, text] of samples) {
    it(name, async () => {
      const coded = await Enc.encode(text, "");
      const back = await Enc.decode(coded, "");
      assert.equal(back, text);
    });
  }

  it("very long text (200 KB)", async () => {
    const text = "آ".repeat(100000) + "B".repeat(100000);
    assert.ok(Buffer.byteLength(text, "utf8") >= 200000);
    const coded = await Enc.encode(text, "");
    const back = await Enc.decode(coded, "");
    assert.equal(back, text);
  });
});

describe("encrypted round-trips", () => {
  it("normal key", async () => {
    const text = "secret message";
    const coded = await Enc.encode(text, "correct-horse");
    assert.equal(await Enc.decode(coded, "correct-horse"), text);
  });

  it("Persian key", async () => {
    const text = "پیام محرمانه";
    const coded = await Enc.encode(text, "کلیدفارسی۱۲");
    assert.equal(await Enc.decode(coded, "کلیدفارسی۱۲"), text);
  });

  it("Arabic ي/ك vs Persian ی/ک treated the same", async () => {
    const text = "same key test";
    const coded = await Enc.encode(text, "يك"); // Arabic yeh + kaf
    assert.equal(await Enc.decode(coded, "یک"), text); // Persian yeh + keheh
  });

  it("surrounding spaces on key", async () => {
    const text = "trim key";
    const coded = await Enc.encode(text, "  mypass  ");
    assert.equal(await Enc.decode(coded, "mypass"), text);
  });

  it("very long key", async () => {
    const key = "ک".repeat(500);
    const text = "long key body";
    const coded = await Enc.encode(text, key);
    assert.equal(await Enc.decode(coded, key), text);
  });

  it("wrong key throws", async () => {
    const coded = await Enc.encode("x", "right-key-here");
    await assert.rejects(() => Enc.decode(coded, "wrong-key-here"), /کلید/);
  });

  it("no key when required throws", async () => {
    const coded = await Enc.encode("x", "need-a-key");
    await assert.rejects(() => Enc.decode(coded, ""), /کلید/);
  });

  it("tampered ciphertext (flip one token) throws", async () => {
    const coded = await Enc.encode("tamper me", "keykeykey");
    const parts = coded.split(" ");
    // Flip a middle token to a different valid dictionary token
    const idx = Enc.TOKEN_TO_INDEX.get(parts[5]);
    parts[5] = Enc.TOKENS[(idx + 1) % Enc.TOKENS.length];
    await assert.rejects(() => Enc.decode(parts.join(" "), "keykeykey"));
  });

  it("truncated input throws", async () => {
    const coded = await Enc.encode("abc", "keykeykey");
    const parts = coded.split(" ").slice(0, 3);
    await assert.rejects(() => Enc.decode(parts.join(" "), "keykeykey"));
  });
});

describe("CRC32 integrity", () => {
  it("modified token in unencrypted mode fails CRC", async () => {
    const coded = await Enc.encode("crc check payload", "");
    const parts = coded.split(" ");
    const idx = Enc.TOKEN_TO_INDEX.get(parts[2]);
    parts[2] = Enc.TOKENS[(idx + 7) % Enc.TOKENS.length];
    await assert.rejects(() => Enc.decode(parts.join(" "), ""), /CRC|یکپارچگی|دستکاری|نامعتبر|ناقص/);
  });
});

describe("output format", () => {
  it("tokens separated by exactly one space; no leading/trailing whitespace", async () => {
    const coded = await Enc.encode("format check 123", "");
    assert.equal(coded, coded.trim());
    assert.equal(coded.includes("  "), false);
    assert.match(coded, /^\S+( \S+)*$/);
  });

  it("no digits or ASCII letters in unencrypted output", async () => {
    const coded = await Enc.encode("https://example.com/ABC123", "");
    assert.equal(/[0-9A-Za-z]/.test(coded), false);
  });
});
