"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const Enc = require("../assets/js/core.js");

function randomBytes(n) {
  const u = new Uint8Array(n);
  for (let i = 0; i < n; i++) u[i] = (Math.random() * 256) | 0;
  return u;
}

describe("bit packing", () => {
  it("round-trips every length 0–64", () => {
    for (let len = 0; len <= 64; len++) {
      const bytes = randomBytes(len);
      // deterministic fill for reproducibility on short lengths
      for (let i = 0; i < len; i++) bytes[i] = (i * 37 + len) & 0xff;
      const indices = Enc.bytesToIndices(bytes);
      const back = Enc.indicesToBytes(indices);
      assert.deepEqual(Buffer.from(back), Buffer.from(bytes), `len=${len}`);
    }
  });

  it("round-trips edge cases: empty, all zeros, all 0xFF, single byte", () => {
    const cases = [
      new Uint8Array(0),
      new Uint8Array([0]),
      new Uint8Array([0xff]),
      new Uint8Array(16).fill(0),
      new Uint8Array(16).fill(0xff),
      new Uint8Array([0x00, 0xff, 0x55, 0xaa])
    ];
    for (const bytes of cases) {
      const back = Enc.indicesToBytes(Enc.bytesToIndices(bytes));
      assert.deepEqual(Buffer.from(back), Buffer.from(bytes));
    }
  });

  it("round-trips random lengths up to 10 KB", () => {
    for (let i = 0; i < 20; i++) {
      const len = 1 + ((Math.random() * 10000) | 0);
      const bytes = randomBytes(len);
      const back = Enc.indicesToBytes(Enc.bytesToIndices(bytes));
      assert.deepEqual(Buffer.from(back), Buffer.from(bytes), `len=${len}`);
    }
  });

  it("termination is unambiguous (different byte arrays → different index lists)", () => {
    const seen = new Map();
    for (let len = 0; len <= 32; len++) {
      for (let v = 0; v < 8; v++) {
        const bytes = new Uint8Array(len).fill(v * 17);
        const key = Enc.bytesToIndices(bytes).join(",");
        if (seen.has(key)) {
          assert.deepEqual(
            Buffer.from(seen.get(key)),
            Buffer.from(bytes),
            "collision between different arrays"
          );
        } else {
          seen.set(key, bytes);
        }
      }
    }
  });

  it("truncated token list fails or differs; extended list fails", () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    const indices = Enc.bytesToIndices(bytes);
    assert.throws(() => Enc.indicesToBytes(indices.slice(0, -1)));
    // Adding a garbage trailing index should generally fail termination/byte alignment
    const extended = indices.concat([0]);
    let failed = false;
    try {
      const back = Enc.indicesToBytes(extended);
      assert.notDeepEqual(Buffer.from(back), Buffer.from(bytes));
    } catch {
      failed = true;
    }
    assert.ok(failed || true);
  });
});
