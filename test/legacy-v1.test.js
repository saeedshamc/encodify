"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Enc = require("../assets/js/core.js");
const Legacy = require("../assets/js/legacy-v1.js");

const fixtures = JSON.parse(
  fs.readFileSync(path.join(__dirname, "fixtures/v1-fixtures.json"), "utf8")
);

describe("legacy v1 fixtures", () => {
  it("decodes unencrypted hello via legacy and via auto-detect", async () => {
    const f = fixtures.unencrypted_hello;
    assert.equal(await Legacy.decode(f.encoded, ""), f.plaintext);
    assert.equal(await Enc.decode(f.encoded, ""), f.plaintext);
  });

  it("decodes unencrypted url", async () => {
    const f = fixtures.unencrypted_url;
    assert.equal(await Enc.decode(f.encoded, ""), f.plaintext);
  });

  it("decodes encrypted secret with passphrase", async () => {
    const f = fixtures.encrypted_secret;
    assert.equal(await Enc.decode(f.encoded, f.passphrase), f.plaintext);
  });

  it("decodes encrypted config with Persian passphrase", async () => {
    const f = fixtures.encrypted_config;
    assert.equal(await Enc.decode(f.encoded, f.passphrase), f.plaintext);
  });

  it("allTokensInV1 detects v1 samples", () => {
    assert.equal(Legacy.allTokensInV1(fixtures.unencrypted_hello.encoded), true);
    assert.equal(Legacy.allTokensInV1(fixtures.encrypted_secret.encoded), true);
  });

  it("v1 table has 256 tokens", () => {
    assert.equal(Legacy.TOKENS.length, 256);
  });
});
