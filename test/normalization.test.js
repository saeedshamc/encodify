"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Enc = require("../assets/js/core.js");

describe("decode-side normalization", () => {
  it("survives messenger-style damage", async () => {
    const text = "سلام دنیا";
    const clean = await Enc.encode(text, "");
    const damaged =
      "، " +
      clean.replace(/ /g, " ، ") +
      "\n" +
      "\u200F" + // RLM
      "\u200E"; // LRM
    // Also sprinkle FE0F after first emoji-like token if any
    const withFe0f = damaged.replace(/([\u{1F300}-\u{1FAFF}])/u, "$1\uFE0F");
    const back = await Enc.decode(withFe0f, "");
    assert.equal(back, text);
  });

  it("maps Arabic ي/ك in tokens to Persian", async () => {
    // Build a coded string then replace Persian ی/ک with Arabic if present in words
    const text = "test arabic letters";
    const coded = await Enc.encode(text, "");
    // Force Arabic forms into the paste (normalization should fix before lookup
    // only for letters inside tokens — our tokens use Persian forms, so inject
    // Arabic into a copy of a Persian token that contains ی or ک if any)
    const damaged = coded
      .replace(/\u06CC/g, "\u064A")
      .replace(/\u06A9/g, "\u0643");
    const back = await Enc.decode(damaged, "");
    assert.equal(back, text);
  });

  it("punctuation, newlines, extra spaces normalize", async () => {
    const text = "abc";
    const coded = await Enc.encode(text, "");
    const messy = coded.split(" ").join(" ؛\n\t ");
    assert.equal(await Enc.decode(messy, ""), text);
  });

  it("error message names the first invalid token and position", () => {
    assert.throws(
      () => Enc.tokensToBytesV2(Enc.normalizeCodedInput("آب NOTEXIST گل")),
      /موقعیت 2.*NOTEXIST|NOTEXIST.*موقعیت 2/
    );
  });

  it("normalizeCodedInput strips bidi and zero-widths", () => {
    const s = Enc.normalizeCodedInput("آب\u200C\u200D\uFE0F\u202E گل");
    assert.equal(s, "آب گل");
  });
});

describe("passphrase strength hint", () => {
  it("flags weak keys under 8 chars", () => {
    const h = Enc.passphraseStrengthHint("short");
    assert.equal(h.level, "weak");
  });

  it("empty key message", () => {
    assert.equal(Enc.passphraseStrengthHint("").level, "empty");
  });
});
