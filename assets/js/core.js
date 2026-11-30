/**
 * Encodify v2 core: normalization, bit packing, crypto, encode/decode.
 * No DOM access. UMD: window.Encodify / module.exports
 */
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      typeof globalThis !== "undefined" ? globalThis : root,
      require("./words.js"),
      require("./legacy-v1.js")
    );
  } else {
    root.Encodify = factory(root, root.EncodifyWords, root.EncodifyLegacyV1);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root, Words, LegacyV1) {
  "use strict";

  /** App / format version shown in UI and used as format major. */
  var VERSION = "2.0.0";
  var FORMAT_VERSION = 2;

  /** Max decompressed payload size (bytes). */
  var MAX_DECOMPRESSED_BYTES = 1 * 1024 * 1024;

  /** PBKDF2 iterations for v2. */
  var PBKDF2_ITERATIONS_V2 = 600000;

  /** Bits per dictionary token. */
  var BITS_PER_TOKEN = 11;
  var TOKEN_MASK = (1 << BITS_PER_TOKEN) - 1; // 2047

  var te = new TextEncoder();
  var tdFatal = new TextDecoder("utf-8", { fatal: true });

  // ---- Dictionary validation ----
  if (!Words || !Words.TOKENS || Words.TOKENS.length !== 2048) {
    throw new Error("Encodify dictionary must contain exactly 2048 tokens");
  }
  (function validateDictionary() {
    var tokens = Words.TOKENS;
    var seen = new Set();
    var wordRe = /^[\u0600-\u06FF]{2,8}$/;
    var i;
    for (i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      if (seen.has(t)) throw new Error("Duplicate dictionary token: " + t);
      seen.add(t);
    }
    if (seen.size !== 2048) throw new Error("Dictionary uniqueness check failed");
    for (i = 0; i < Words.WORDS.length; i++) {
      if (!wordRe.test(Words.WORDS[i])) {
        throw new Error("Unsafe Persian word in dictionary: " + Words.WORDS[i]);
      }
    }
    for (i = 0; i < Words.EMOJIS.length; i++) {
      var e = Words.EMOJIS[i];
      if (e.indexOf("\uFE0F") !== -1 || e.indexOf("\u200D") !== -1) {
        throw new Error("Emoji must not contain FE0F/ZWJ: " + e);
      }
      if (!/^\p{Emoji_Presentation}$/u.test(e)) {
        throw new Error("Not Emoji_Presentation: " + e);
      }
    }
  })();

  var TOKENS = Words.TOKENS;
  var TOKEN_TO_INDEX = new Map();
  for (var ti = 0; ti < TOKENS.length; ti++) TOKEN_TO_INDEX.set(TOKENS[ti], ti);

  // ---- Crypto / compression helpers ----

  /**
   * @returns {Crypto}
   */
  function getCrypto() {
    var c = root.crypto;
    if (c && c.subtle) return c;
    try {
      var nodeCrypto = require("node:crypto");
      if (nodeCrypto.webcrypto) return nodeCrypto.webcrypto;
    } catch (e) { /* ignore */ }
    throw new Error("Web Crypto API در دسترس نیست");
  }

  /**
   * @returns {{CompressionStream: Function, DecompressionStream: Function}|null}
   */
  function getStreamConstructors() {
    var CS = typeof CompressionStream !== "undefined" ? CompressionStream : null;
    var DS = typeof DecompressionStream !== "undefined" ? DecompressionStream : null;
    if (!CS || !DS) {
      try {
        var web = require("node:stream/web");
        CS = CS || web.CompressionStream;
        DS = DS || web.DecompressionStream;
      } catch (e) { /* ignore */ }
    }
    if (!CS || !DS) return null;
    return { CompressionStream: CS, DecompressionStream: DS };
  }

  /**
   * @param {number} n
   * @returns {Uint8Array}
   */
  function randBytes(n) {
    var u = new Uint8Array(n);
    getCrypto().getRandomValues(u);
    return u;
  }

  /**
   * v2 passphrase normalization: NFKC, Arabic→Persian letters, strip ZW*, trim.
   * @param {string} pass
   * @returns {string}
   */
  function normalizeKeyV2(pass) {
    if (pass == null) return "";
    var s = String(pass).normalize("NFKC");
    s = s.replace(/\u064A/g, "\u06CC"); // ي → ی
    s = s.replace(/\u0643/g, "\u06A9"); // ك → ک
    s = s.replace(/[\u200C\u200D\u200E\u200F]/g, ""); // ZWNJ ZWJ LRM RLM
    return s.trim();
  }

  /**
   * Decode-side text normalization before token split.
   * @param {string} text
   * @returns {string}
   */
  function normalizeCodedInput(text) {
    var s = String(text).normalize("NFKC");
    s = s.replace(/\u064A/g, "\u06CC"); // ي → ی
    s = s.replace(/\u0643/g, "\u06A9"); // ك → ک
    s = s.replace(/\u0649/g, "\u06CC"); // ى → ی
    // ة → ه only when it does not create a clash with a dictionary word after map
    // Applied per-token later via mapTehMarbuta safely; here apply globally then
    // rely on dictionary uniqueness tests. Verified by tests that no dictionary
    // word equals another after ة→ه, so global replace is safe.
    s = s.replace(/\u0629/g, "\u0647"); // ة → ه
    // Strip variation selector, ZWJ/ZWNJ, bidi marks, zero-width space
    s = s.replace(/[\uFE0F\u200D\u200C\u200E\u200F\u202A-\u202E\u2066-\u2069\u200B]/g, "");
    // Punctuation / newlines / tabs → space
    s = s.replace(/[،؛\.,;:!?\؟«»"'()\[\]\-—_…\n\r\t]+/g, " ");
    s = s.replace(/\s+/g, " ").trim();
    return s;
  }

  /**
   * Lightweight passphrase strength hint (length-based).
   * @param {string} pass raw input (before or after normalize)
   * @returns {{level: string, message: string}}
   */
  function passphraseStrengthHint(pass) {
    var n = normalizeKeyV2(pass);
    var len = n.length;
    if (len === 0) {
      return { level: "empty", message: "بدون کلید فقط کدگذاری می‌شود (رمزنگاری نیست)." };
    }
    if (len < 8) {
      return { level: "weak", message: "کلید ضعیف است (کمتر از ۸ نویسه). توصیه: کلید بلندتر انتخاب کنید." };
    }
    if (len < 12) {
      return { level: "ok", message: "قدرت کلید متوسط است." };
    }
    return { level: "strong", message: "قدرت کلید مناسب به نظر می‌رسد." };
  }

  // ---- CRC32 (IEEE) ----
  var CRC_TABLE = (function () {
    var table = new Uint32Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  /**
   * @param {Uint8Array} bytes
   * @returns {number} unsigned 32-bit CRC
   */
  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  /**
   * @param {Uint8Array} bytes
   * @param {number} value
   * @param {number} offset
   */
  function writeU32BE(bytes, value, offset) {
    bytes[offset] = (value >>> 24) & 0xFF;
    bytes[offset + 1] = (value >>> 16) & 0xFF;
    bytes[offset + 2] = (value >>> 8) & 0xFF;
    bytes[offset + 3] = value & 0xFF;
  }

  /**
   * @param {Uint8Array} bytes
   * @param {number} offset
   * @returns {number}
   */
  function readU32BE(bytes, offset) {
    return (
      ((bytes[offset] << 24) |
        (bytes[offset + 1] << 16) |
        (bytes[offset + 2] << 8) |
        bytes[offset + 3]) >>> 0
    );
  }

  // ---- Bit packing (ISO 7816-4 style termination) ----

  /**
   * Pack bytes into 11-bit token indices with bit-level termination:
   * payload bits || 1 || 0-padding to multiple of 11.
   * @param {Uint8Array} bytes
   * @returns {number[]}
   */
  function bytesToIndices(bytes) {
    var bitLen = bytes.length * 8;
    var totalBits = bitLen + 1; // append a single 1
    var paddedBits = Math.ceil(totalBits / BITS_PER_TOKEN) * BITS_PER_TOKEN;
    var indices = [];
    var bitPos = 0;

    function getBit(pos) {
      if (pos < bitLen) {
        var bi = pos >> 3;
        var bj = 7 - (pos & 7);
        return (bytes[bi] >> bj) & 1;
      }
      if (pos === bitLen) return 1; // terminator 1
      return 0; // padding zeros
    }

    while (bitPos < paddedBits) {
      var v = 0;
      for (var b = 0; b < BITS_PER_TOKEN; b++) {
        v = (v << 1) | getBit(bitPos + b);
      }
      indices.push(v);
      bitPos += BITS_PER_TOKEN;
    }
    return indices;
  }

  /**
   * Unpack 11-bit indices back to bytes using termination rule.
   * @param {number[]} indices
   * @returns {Uint8Array}
   */
  function indicesToBytes(indices) {
    if (!indices.length) throw new Error("داده ناقص/دستکاری شده");

    var totalBits = indices.length * BITS_PER_TOKEN;
    var bits = new Uint8Array(totalBits);
    var p = 0;
    for (var i = 0; i < indices.length; i++) {
      var v = indices[i];
      if (v < 0 || v > TOKEN_MASK) throw new Error("داده ناقص/دستکاری شده");
      for (var b = BITS_PER_TOKEN - 1; b >= 0; b--) {
        bits[p++] = (v >> b) & 1;
      }
    }

    // Find last 1 bit
    var lastOne = -1;
    for (var j = totalBits - 1; j >= 0; j--) {
      if (bits[j] === 1) {
        lastOne = j;
        break;
      }
    }
    if (lastOne < 0) throw new Error("داده ناقص/دستکاری شده");

    var payloadBits = lastOne; // drop the 1 and everything after
    if (payloadBits % 8 !== 0) throw new Error("داده ناقص/دستکاری شده");

    var byteLen = payloadBits / 8;
    var out = new Uint8Array(byteLen);
    for (var k = 0; k < byteLen; k++) {
      var val = 0;
      for (var bb = 0; bb < 8; bb++) {
        val = (val << 1) | bits[k * 8 + bb];
      }
      out[k] = val;
    }
    return out;
  }

  /**
   * @param {Uint8Array} bytes
   * @returns {string}
   */
  function bytesToTokens(bytes) {
    var indices = bytesToIndices(bytes);
    var parts = new Array(indices.length);
    for (var i = 0; i < indices.length; i++) {
      parts[i] = TOKENS[indices[i]];
    }
    return parts.join(" ");
  }

  /**
   * @param {string} text already-normalized coded text
   * @returns {Uint8Array}
   */
  function tokensToBytesV2(text) {
    var parts = text.split(/\s+/).filter(Boolean);
    if (!parts.length) throw new Error("ورودی خالی است");
    var indices = new Array(parts.length);
    for (var i = 0; i < parts.length; i++) {
      var idx = TOKEN_TO_INDEX.get(parts[i]);
      if (idx === undefined) {
        throw new Error("توکن نامعتبر در موقعیت " + (i + 1) + ": «" + parts[i] + "»");
      }
      indices[i] = idx;
    }
    return indicesToBytes(indices);
  }

  // ---- Compression (deflate-raw) ----

  /**
   * @param {Uint8Array} u8
   * @returns {Promise<Uint8Array>}
   */
  async function deflateRawCompress(u8) {
    var streams = getStreamConstructors();
    if (!streams) return u8;
    try {
      var cs = new streams.CompressionStream("deflate-raw");
      var ab = await new Response(new Blob([u8]).stream().pipeThrough(cs)).arrayBuffer();
      return new Uint8Array(ab);
    } catch (e) {
      return u8;
    }
  }

  /**
   * Incremental decompress with bomb protection.
   * @param {Uint8Array} u8
   * @param {string} format "deflate-raw" | "gzip"
   * @returns {Promise<Uint8Array>}
   */
  async function decompressLimited(u8, format) {
    var streams = getStreamConstructors();
    if (!streams) {
      throw new Error("این محیط از فشرده‌سازی پشتیبانی نمی‌کند؛ نمی‌توان داده را باز کرد.");
    }
    var ds = new streams.DecompressionStream(format);
    var reader = new Blob([u8]).stream().pipeThrough(ds).getReader();
    var chunks = [];
    var total = 0;
    while (true) {
      var result = await reader.read();
      if (result.done) break;
      var chunk = result.value;
      total += chunk.length;
      if (total > MAX_DECOMPRESSED_BYTES) {
        try { reader.cancel(); } catch (e) { /* ignore */ }
        throw new Error("حجم داده پس از بازکردن فشرده از حد مجاز بیشتر است.");
      }
      chunks.push(chunk);
    }
    var out = new Uint8Array(total);
    var offset = 0;
    for (var i = 0; i < chunks.length; i++) {
      out.set(chunks[i], offset);
      offset += chunks[i].length;
    }
    return out;
  }

  // ---- Header helpers ----

  /**
   * Build header byte: high nibble = version (2), low nibble flags.
   * bit0 = encrypted, bit1 = deflate-raw
   * @param {boolean} encrypted
   * @param {boolean} compressed
   * @returns {number}
   */
  function makeHeader(encrypted, compressed) {
    var flags = (encrypted ? 1 : 0) | (compressed ? 2 : 0);
    return ((FORMAT_VERSION & 0x0F) << 4) | (flags & 0x0F);
  }

  /**
   * @param {number} header
   * @returns {{version: number, encrypted: boolean, compressed: boolean}}
   */
  function parseHeader(header) {
    return {
      version: (header >> 4) & 0x0F,
      encrypted: (header & 1) === 1,
      compressed: (header & 2) === 2
    };
  }

  /**
   * @param {string} pass normalized
   * @param {Uint8Array} salt
   * @returns {Promise<CryptoKey>}
   */
  async function deriveKeyV2(pass, salt) {
    var crypto = getCrypto();
    var baseKey = await crypto.subtle.importKey(
      "raw",
      te.encode(pass),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: salt, iterations: PBKDF2_ITERATIONS_V2, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  /**
   * Pack plaintext into v2 wire bytes (before tokenization).
   * Unencrypted: header | payload | crc32(payload)
   * Encrypted:   salt(16) | iv(12) | AES-GCM(header|payload, aad=header)
   * @param {string} text
   * @param {string} pass normalized passphrase (empty = unencrypted)
   * @returns {Promise<Uint8Array>}
   */
  async function packText(text, pass) {
    var raw = te.encode(text);
    var compressed = await deflateRawCompress(raw);
    var useCompress = compressed.length < raw.length;
    var payload = useCompress ? compressed : raw;
    var encrypted = pass.length > 0;
    var header = makeHeader(encrypted, useCompress);

    if (!encrypted) {
      var out = new Uint8Array(1 + payload.length + 4);
      out[0] = header;
      out.set(payload, 1);
      writeU32BE(out, crc32(payload), 1 + payload.length);
      return out;
    }

    // Encrypted: version/flags inside AEAD plaintext AND as AAD.
    // Wire has no constant leading header → starts with random salt tokens.
    var salt = randBytes(16);
    var iv = randBytes(12);
    var key = await deriveKeyV2(pass, salt);
    var plain = new Uint8Array(1 + payload.length);
    plain[0] = header;
    plain.set(payload, 1);
    var aad = new Uint8Array([header]);

    var crypto = getCrypto();
    var cipherAB = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv, additionalData: aad },
      key,
      plain
    );
    var cipher = new Uint8Array(cipherAB);
    var wire = new Uint8Array(16 + 12 + cipher.length);
    wire.set(salt, 0);
    wire.set(iv, 16);
    wire.set(cipher, 28);
    return wire;
  }

  /**
   * Unpack v2 wire bytes to text.
   * @param {Uint8Array} bytes
   * @param {string} pass normalized
   * @param {boolean} [assumeEncrypted] if true, treat as encrypted envelope
   * @returns {Promise<string>}
   */
  async function unpackV2(bytes, pass, assumeEncrypted) {
    if (!bytes || bytes.length < 1) throw new Error("داده خراب است");

    // Heuristic / explicit: encrypted envelopes are salt|iv|cipher (min 16+12+16+1 = 45)
    // Unencrypted always has readable header high-nibble = 2.
    var looksUnencrypted = !assumeEncrypted &&
      ((bytes[0] >> 4) & 0x0F) === FORMAT_VERSION &&
      (bytes[0] & 1) === 0;

    if (looksUnencrypted) {
      return unpackV2Unencrypted(bytes);
    }
    return unpackV2Encrypted(bytes, pass);
  }

  /**
   * @param {Uint8Array} bytes
   * @returns {Promise<string>}
   */
  async function unpackV2Unencrypted(bytes) {
    if (bytes.length < 1 + 4) throw new Error("داده ناقص/دستکاری شده");
    var header = bytes[0];
    var info = parseHeader(header);
    if (info.version !== FORMAT_VERSION) throw new Error("نسخه پشتیبانی نمی‌شود");
    if (info.encrypted) throw new Error("داده ناقص/دستکاری شده");

    var payload = bytes.slice(1, bytes.length - 4);
    var expected = readU32BE(bytes, bytes.length - 4);
    var actual = crc32(payload);
    if (expected !== actual) throw new Error("یکپارچگی داده آسیب دیده (CRC نامعتبر)");

    var raw = payload;
    if (info.compressed) {
      raw = await decompressLimited(payload, "deflate-raw");
    }
    try {
      return tdFatal.decode(raw);
    } catch (e) {
      throw new Error("داده UTF-8 نامعتبر است");
    }
  }

  /**
   * Encrypted decode: try AAD candidates 0x21 and 0x23 (v2 + enc ± compress).
   * @param {Uint8Array} bytes
   * @param {string} pass
   * @returns {Promise<string>}
   */
  async function unpackV2Encrypted(bytes, pass) {
    if (!pass) throw new Error("کلید لازم است");
    if (bytes.length < 16 + 12 + 17) throw new Error("داده ناقص است");

    var salt = bytes.slice(0, 16);
    var iv = bytes.slice(16, 28);
    var cipher = bytes.slice(28);
    var key = await deriveKeyV2(pass, salt);
    var crypto = getCrypto();

    // AAD must be known before decrypt: try both possible encrypted headers.
    var candidates = [
      makeHeader(true, false),
      makeHeader(true, true)
    ];

    var plain = null;
    var usedHeader = 0;
    var lastErr = null;
    for (var i = 0; i < candidates.length; i++) {
      var aad = new Uint8Array([candidates[i]]);
      try {
        var ab = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: iv, additionalData: aad },
          key,
          cipher
        );
        plain = new Uint8Array(ab);
        usedHeader = candidates[i];
        break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (!plain) {
      throw new Error("کلید نادرست است یا داده دستکاری شده");
    }

    if (plain.length < 1 || plain[0] !== usedHeader) {
      throw new Error("کلید نادرست است یا داده دستکاری شده");
    }
    var info = parseHeader(plain[0]);
    if (info.version !== FORMAT_VERSION || !info.encrypted) {
      throw new Error("داده ناقص/دستکاری شده");
    }

    var payload = plain.slice(1);
    var raw = payload;
    if (info.compressed) {
      raw = await decompressLimited(payload, "deflate-raw");
    }
    try {
      return tdFatal.decode(raw);
    } catch (e) {
      throw new Error("داده UTF-8 نامعتبر است");
    }
  }

  /**
   * Encode text to v2 token string.
   * @param {string} text
   * @param {string} [passphrase] raw passphrase
   * @returns {Promise<string>}
   */
  async function encode(text, passphrase) {
    if (text == null || !String(text).trim()) {
      throw new Error("ورودی خالی است");
    }
    var pass = normalizeKeyV2(passphrase || "");
    var bytes = await packText(String(text), pass);
    return bytesToTokens(bytes);
  }

  /**
   * Auto-detect v1 vs v2 and decode.
   * Rule: if every token belongs to the v1 256-token table and v1 decode
   * succeeds, treat as v1; otherwise v2.
   * @param {string} coded
   * @param {string} [passphrase]
   * @returns {Promise<string>}
   */
  async function decode(coded, passphrase) {
    if (coded == null || !String(coded).trim()) {
      throw new Error("ورودی خالی است");
    }
    var normalized = normalizeCodedInput(String(coded));
    if (!normalized) throw new Error("ورودی خالی است");

    var passV1 = (passphrase || "").trim();
    var passV2 = normalizeKeyV2(passphrase || "");

    if (LegacyV1 && LegacyV1.allTokensInV1(normalized)) {
      try {
        return await LegacyV1.decode(normalized, passV1);
      } catch (e) {
        // Fall through to v2 if v1 parse fails
      }
    }

    var bytes = tokensToBytesV2(normalized);
    // Unencrypted v2 starts with a version/flags header byte.
    // Encrypted v2 starts with random salt — ~3% chance the first byte
    // looks like an unencrypted header. Only fall through to encrypted
    // when a passphrase is present and the failure looks like integrity
    // mismatch (not e.g. decompression-bomb or UTF-8 errors).
    var info = parseHeader(bytes[0]);
    if (info.version === FORMAT_VERSION && !info.encrypted) {
      try {
        return await unpackV2Unencrypted(bytes);
      } catch (e) {
        var msg = e && e.message ? String(e.message) : "";
        var maybeAmbiguous = /CRC|یکپارچگی|ناقص|خراب|نسخه/.test(msg);
        if (!(passV2 && maybeAmbiguous)) throw e;
      }
    }
    return unpackV2Encrypted(bytes, passV2);
  }

  /**
   * Count tokens and characters in an output string.
   * @param {string} output
   * @returns {{tokens: number, chars: number, smsSegments70: number}}
   */
  function outputStats(output) {
    var s = output || "";
    var tokens = s.trim() ? s.trim().split(/\s+/).length : 0;
    var chars = s.length;
    return {
      tokens: tokens,
      chars: chars,
      smsSegments70: chars === 0 ? 0 : Math.ceil(chars / 70)
    };
  }

  return {
    VERSION: VERSION,
    FORMAT_VERSION: FORMAT_VERSION,
    MAX_DECOMPRESSED_BYTES: MAX_DECOMPRESSED_BYTES,
    PBKDF2_ITERATIONS_V2: PBKDF2_ITERATIONS_V2,
    BITS_PER_TOKEN: BITS_PER_TOKEN,
    TOKENS: TOKENS,
    WORDS: Words.WORDS,
    EMOJIS: Words.EMOJIS,
    TOKEN_TO_INDEX: TOKEN_TO_INDEX,
    normalizeKeyV2: normalizeKeyV2,
    normalizeCodedInput: normalizeCodedInput,
    passphraseStrengthHint: passphraseStrengthHint,
    crc32: crc32,
    bytesToIndices: bytesToIndices,
    indicesToBytes: indicesToBytes,
    bytesToTokens: bytesToTokens,
    tokensToBytesV2: tokensToBytesV2,
    packText: packText,
    encode: encode,
    decode: decode,
    outputStats: outputStats,
    makeHeader: makeHeader,
    parseHeader: parseHeader
  };
});
