/**
 * Frozen Encodify v1 tables and decoder.
 * Do NOT modify token order or crypto parameters — needed for backward compatibility.
 */
(function (root, factory) {
  "use strict";
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.EncodifyLegacyV1 = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var WORDS = ["آب","آسمان","آتش","ابر","امید","انسان","ایران","باد","باران","باغ","برف","بهار","پرواز","پنجره","پیام","تلاش","توسعه","جاده","جهان","حقیقت","خورشید","دریا","درخت","دل","دوست","راه","رود","رویا","روز","زمان","زمین","زیبا","سفر","سلام","سنگ","سکوت","شادی","شب","صبح","صدا","طبیعت","طلوع","عشق","علم","فردا","فرصت","فصل","فکر","قلم","قلب","کار","کتاب","کوه","کودک","گل","لبخند","لحظه","مردم","مهر","مهتاب","موج","نور","نگاه","هدف","هوا","یاد","زندگی","آرامش","محبت","مهربانی","دوستی","امروز","اکنون","آینده","باور","شوق","انگیزه","توان","حرکت","رشد","پیشرفت","اندیشه","خرد","دانش","آگاهی","پیروزی","تجربه","تمرین","توجه","امتحان","پایداری","یاری","همراه","همسفر","رهایی","آغاز","پایان","خاطره","داستان","تصویر","نقش","راز","حس","احساس","دیدار","گفتگو","پرسش","پاسخ","آواز","ترانه","نغمه","رنگ","عطر","خانه","خانواده","دوام","مسیر","قدم","گام","ساحل","افق","سپیده","پرتو","روشنایی","گرما","نسیم","سایه","پناه"];
  var EMOJIS = ["😀","😃","😄","😁","😆","😅","😂","🤣","🙂","😉","😊","😇","😍","😘","😗","😙","😚","😋","😛","😜","😝","😎","🤓","🧐","🤗","🤔","😐","😑","🙄","😬","😌","😔","😪","😴","🥳","💛","💚","💙","💜","🧡","🤍","🖤","💘","💝","💖","💗","💓","💞","💕","💟","❣","💯","✨","🌟","⭐","⚡","🔥","💧","🌈","🌙","🌍","🌎","🌏","🌸","🌼","🌻","🌺","🌷","🌹","🥀","🌿","🍀","🌱","🌳","🌲","🌴","🌵","🍁","🍂","🍃","🌊","⛰","🏔","🏕","🎈","🎉","🎊","🎁","🏆","🎯","🎵","🎶","📌","📍","🧭","⏰","📅","📝","📚","📖","✏","🧠","🔑","🔒","🔓","🛡","⚙","🔧","🔨","🧰","🔬","💡","🔦","📷","🎥","📱","💻","🖥","🛰","🚀","✈","🚗","🚲","🚶","🏃","🧘","🤝","👏"];
  var TOKENS = WORDS.concat(EMOJIS);
  var TOKEN_TO_INDEX = new Map();
  for (var i = 0; i < TOKENS.length; i++) TOKEN_TO_INDEX.set(TOKENS[i], i);

  var te = new TextEncoder();
  var td = new TextDecoder();

  /**
   * @returns {Crypto}
   */
  function getCrypto() {
    var c = globalThis.crypto;
    if (c && c.subtle) return c;
    try {
      var nodeCrypto = require("node:crypto");
      if (nodeCrypto.webcrypto) return nodeCrypto.webcrypto;
    } catch (e) { /* ignore */ }
    throw new Error("Web Crypto API در دسترس نیست");
  }

  /**
   * @returns {typeof CompressionStream|undefined}
   */
  function getDecompressionStream() {
    if (typeof DecompressionStream !== "undefined") return DecompressionStream;
    try {
      return require("node:stream/web").DecompressionStream;
    } catch (e) {
      return undefined;
    }
  }

  /**
   * @param {string} text
   * @returns {boolean}
   */
  function allTokensInV1(text) {
    var parts = text.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return false;
    for (var i = 0; i < parts.length; i++) {
      if (!TOKEN_TO_INDEX.has(parts[i])) return false;
    }
    return true;
  }

  /**
   * @param {string} text
   * @returns {Uint8Array}
   */
  function tokensToBytes(text) {
    var tokens = text.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) throw new Error("ورودی خالی است");

    var out = new Uint8Array(tokens.length);
    for (var i = 0; i < tokens.length; i++) {
      var idx = TOKEN_TO_INDEX.get(tokens[i]);
      if (idx === undefined) throw new Error("توکن نامعتبر: " + tokens[i]);
      out[i] = idx;
    }

    if (out.length < 4) throw new Error("داده کافی نیست");
    var len = ((out[0] << 24) | (out[1] << 16) | (out[2] << 8) | out[3]) >>> 0;
    var payload = out.slice(4);
    if (payload.length < len) throw new Error("داده ناقص/دستکاری شده");
    return payload.slice(0, len);
  }

  /**
   * @param {Uint8Array} u8
   * @returns {Promise<Uint8Array>}
   */
  async function gzipDecompress(u8) {
    var DS = getDecompressionStream();
    if (!DS) return u8; // v1 behavior: silent passthrough
    var ds = new DS("gzip");
    var stream = new Blob([u8]).stream().pipeThrough(ds);
    var ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }

  /**
   * v1 key handling: plain trim only (do not change).
   * @param {string} pass
   * @param {Uint8Array} salt
   * @returns {Promise<CryptoKey>}
   */
  async function deriveKey(pass, salt) {
    var crypto = getCrypto();
    var baseKey = await crypto.subtle.importKey(
      "raw",
      te.encode(pass),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: salt, iterations: 150000, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  /**
   * @param {Uint8Array} bytes
   * @param {string} pass trimmed passphrase (v1 style)
   * @returns {Promise<string>}
   */
  async function unpackToText(bytes, pass) {
    if (bytes.length < 2) throw new Error("داده خراب است");
    var version = bytes[0];
    var flags = bytes[1];
    if (version !== 1) throw new Error("نسخه پشتیبانی نمی‌شود");

    var encrypted = (flags & 1) === 1;
    var compressed = (flags & 2) === 2;

    var payload;
    if (!encrypted) {
      payload = bytes.slice(2);
    } else {
      if (!pass) throw new Error("کلید لازم است");
      if (bytes.length < 31) throw new Error("داده ناقص است");

      var salt = bytes.slice(2, 18);
      var iv = bytes.slice(18, 30);
      var cipher = bytes.slice(30);
      var crypto = getCrypto();
      var key = await deriveKey(pass, salt);

      var plainAB;
      try {
        plainAB = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: iv },
          key,
          cipher
        );
      } catch (e) {
        throw new Error("کلید نادرست است یا داده دستکاری شده");
      }
      payload = new Uint8Array(plainAB);
    }

    var raw2 = compressed ? await gzipDecompress(payload) : payload;
    return td.decode(raw2);
  }

  /**
   * Try decode as v1. Returns null if structure clearly not v1.
   * @param {string} coded
   * @param {string} [passphrase]
   * @returns {Promise<string>}
   */
  async function decode(coded, passphrase) {
    var pass = (passphrase || "").trim();
    var bytes = tokensToBytes(coded);
    return unpackToText(bytes, pass);
  }

  return {
    VERSION: 1,
    TOKENS: TOKENS,
    TOKEN_TO_INDEX: TOKEN_TO_INDEX,
    allTokensInV1: allTokensInV1,
    tokensToBytes: tokensToBytes,
    unpackToText: unpackToText,
    decode: decode
  };
});
