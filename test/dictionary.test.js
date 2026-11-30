"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Words = require("../assets/js/words.js");
const Enc = require("../assets/js/core.js");

describe("dictionary validation", () => {
  it("has exactly 2048 unique tokens", () => {
    assert.equal(Words.TOKENS.length, 2048);
    assert.equal(new Set(Words.TOKENS).size, 2048);
    assert.equal(Words.WORDS.length + Words.EMOJIS.length, 2048);
  });

  it("Persian words match safe regex (2–8 letters, Arabic block, no ZWNJ)", () => {
    const re = /^[\u0600-\u06FF]{2,8}$/;
    for (const w of Words.WORDS) {
      assert.ok(re.test(w), `bad word: ${w}`);
      assert.equal(w.includes("\u200C"), false);
      assert.equal(/[\u064A\u0643]/.test(w), false, `Arabic ي/ك in ${w}`);
    }
  });

  it("emojis are single-code-point Emoji_Presentation without FE0F/ZWJ", () => {
    for (const e of Words.EMOJIS) {
      assert.ok(/^\p{Emoji_Presentation}$/u.test(e), `not presentation: ${e}`);
      assert.equal(e.includes("\uFE0F"), false);
      assert.equal(e.includes("\u200D"), false);
      assert.equal([...e].length, 1);
    }
  });

  it("no token appears in both words and emoji sets", () => {
    const w = new Set(Words.WORDS);
    for (const e of Words.EMOJIS) {
      assert.equal(w.has(e), false);
    }
  });

  it("no token contains whitespace (space-join is unambiguous)", () => {
    for (const t of Words.TOKENS) {
      assert.equal(/\s/.test(t), false, t);
    }
  });

  it("ة→ه does not collide with any dictionary word", () => {
    const set = new Set(Words.WORDS);
    for (const w of Words.WORDS) {
      if (w.includes("\u0629")) {
        const mapped = w.replace(/\u0629/g, "\u0647");
        if (mapped !== w) {
          assert.equal(set.has(mapped), false, `ة clash: ${w} → ${mapped}`);
        }
      }
    }
  });

  it("core loads and exposes VERSION 2.0.0", () => {
    assert.equal(Enc.VERSION, "2.0.0");
    assert.equal(Enc.FORMAT_VERSION, 2);
    assert.equal(Enc.TOKENS.length, 2048);
  });
});
