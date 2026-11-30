"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Enc = require("../assets/js/core.js");

function randomCodePoint() {
  const ranges = [
    [0x20, 0x7e],
    [0x0600, 0x06ff],
    [0x1f600, 0x1f64f],
    [0x0410, 0x044f]
  ];
  const r = ranges[(Math.random() * ranges.length) | 0];
  return (r[0] + ((Math.random() * (r[1] - r[0] + 1)) | 0));
}

function randomString() {
  const len = (Math.random() * 80) | 0;
  let s = "";
  for (let i = 0; i < len; i++) {
    try {
      s += String.fromCodePoint(randomCodePoint());
    } catch {
      s += "x";
    }
  }
  // Ensure non-empty after trim for encode
  if (!s.trim()) s = "x" + s + "y";
  return s;
}

function randomKey() {
  if (Math.random() < 0.4) return "";
  const len = 1 + ((Math.random() * 24) | 0);
  let s = "";
  for (let i = 0; i < len; i++) {
    s += String.fromCodePoint(0x0600 + ((Math.random() * 100) | 0));
  }
  return s;
}

describe("randomized property tests", () => {
  it("500 iterations encode→decode equals original", async () => {
    for (let i = 0; i < 500; i++) {
      const text = randomString();
      const key = randomKey();
      const coded = await Enc.encode(text, key);
      const back = await Enc.decode(coded, key);
      assert.equal(back, text, `iter ${i}`);
    }
  });
});
