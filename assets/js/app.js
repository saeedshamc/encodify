/**
 * Encodify UI wiring (DOM only). Depends on global Encodify from core.js.
 */
(function () {
  "use strict";

  var Enc = window.Encodify;
  if (!Enc) {
    throw new Error("Encodify core not loaded");
  }

  var $ = function (id) { return document.getElementById(id); };
  var msgEl = $("msg");
  var plainEl = $("plain");
  var outEl = $("out");
  var passEl = $("pass");
  var strengthEl = $("keyStrength");
  var counterEl = $("outCounter");
  var confirmUnkeyedEl = $("confirmUnkeyed");
  var pendingUnkeyed = false;

  function setMsg(kind, text) {
    msgEl.textContent = text || "";
    msgEl.dataset.kind = kind || "";
  }

  function ok(t) { setMsg("ok", "✔ " + t); }
  function err(t) { setMsg("err", "❌ " + t); }
  function info(t) { setMsg("info", "ℹ️ " + t); }
  function warn(t) { setMsg("warn", "⚠️ " + t); }

  function updateStrength() {
    var hint = Enc.passphraseStrengthHint(passEl.value);
    strengthEl.textContent = hint.message;
    strengthEl.dataset.level = hint.level;
    if (hint.level !== "empty") {
      confirmUnkeyedEl.checked = false;
      pendingUnkeyed = false;
      confirmUnkeyedEl.parentElement.hidden = true;
    }
  }

  function updateCounter() {
    var stats = Enc.outputStats(outEl.value);
    if (!stats.chars) {
      counterEl.textContent = "";
      return;
    }
    counterEl.textContent =
      stats.tokens + " توکن · " + stats.chars + " نویسه · حدود " +
      stats.smsSegments70 + " بخش پیامکی ۷۰نویسه‌ای";
  }

  function setBusy(busy) {
    $("encBtn").disabled = busy;
    $("decBtn").disabled = busy;
    if (busy) info("در حال پردازش…");
  }

  /**
   * Yield to the event loop so the UI can paint.
   * @returns {Promise<void>}
   */
  function yieldToUi() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  async function doEncode() {
    setMsg("", "");
    var text = plainEl.value;
    if (!text.trim()) {
      outEl.value = "";
      updateCounter();
      info("ورودی خالی است");
      return;
    }

    var rawPass = passEl.value || "";
    var pass = Enc.normalizeKeyV2(rawPass);

    if (!pass) {
      if (!confirmUnkeyedEl.checked && !pendingUnkeyed) {
        pendingUnkeyed = true;
        confirmUnkeyedEl.parentElement.hidden = false;
        warn(
          "بدون کلید، خروجی فقط کدگذاری است و هر کسی که ابزار را داشته باشد می‌تواند آن را باز کند. " +
          "برای ادامه، کادر «بدون کلید ادامه بده» را بزنید و دوباره رمزنگاری را فشار دهید."
        );
        return;
      }
      if (!confirmUnkeyedEl.checked) {
        warn("برای رمزنگاری بدون کلید، کادر تأیید را علامت بزنید.");
        return;
      }
    }

    setBusy(true);
    await yieldToUi();
    try {
      outEl.value = await Enc.encode(text, rawPass);
      updateCounter();
      pendingUnkeyed = false;
      ok("انجام شد");
    } finally {
      setBusy(false);
    }
  }

  async function doDecode() {
    setMsg("", "");
    var coded = plainEl.value;
    if (!coded.trim()) {
      outEl.value = "";
      updateCounter();
      info("ورودی خالی است");
      return;
    }
    setBusy(true);
    await yieldToUi();
    try {
      outEl.value = await Enc.decode(coded, passEl.value || "");
      updateCounter();
      ok("انجام شد");
    } finally {
      setBusy(false);
    }
  }

  function swap() {
    var a = plainEl.value;
    plainEl.value = outEl.value;
    outEl.value = a;
    updateCounter();
    info("جابجا شد");
  }

  async function copyOut() {
    var v = outEl.value;
    if (!v.trim()) {
      info("چیزی برای کپی نیست");
      return;
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(v);
        info("کپی شد");
        return;
      }
    } catch (e) { /* fall through */ }

    // Fallback for file:// or non-secure contexts
    outEl.focus();
    outEl.select();
    try {
      var okCopy = document.execCommand("copy");
      if (okCopy) info("کپی شد (روش جایگزین)");
      else err("کپی پشتیبانی نمی‌شود؛ متن را دستی انتخاب کنید.");
    } catch (e2) {
      err("کپی پشتیبانی نمی‌شود؛ متن را دستی انتخاب کنید.");
    }
  }

  function clearForm() {
    plainEl.value = "";
    outEl.value = "";
    passEl.value = "";
    confirmUnkeyedEl.checked = false;
    pendingUnkeyed = false;
    confirmUnkeyedEl.parentElement.hidden = true;
    updateStrength();
    updateCounter();
    info("پاک شد");
  }

  function togglePassVisibility() {
    var btn = $("togglePass");
    if (passEl.type === "password") {
      passEl.type = "text";
      btn.setAttribute("aria-label", "مخفی کردن کلید");
      btn.textContent = "مخفی";
    } else {
      passEl.type = "password";
      btn.setAttribute("aria-label", "نمایش کلید");
      btn.textContent = "نمایش";
    }
  }

  // Version footer
  var verEl = $("appVersion");
  if (verEl) verEl.textContent = "v" + Enc.VERSION;

  $("encBtn").addEventListener("click", function () {
    doEncode().catch(function (e) { err(e && e.message ? e.message : "خطا"); });
  });
  $("decBtn").addEventListener("click", function () {
    doDecode().catch(function (e) { err(e && e.message ? e.message : "خطا"); });
  });
  $("swapBtn").addEventListener("click", swap);
  $("copyBtn").addEventListener("click", function () {
    copyOut().catch(function (e) { err(e && e.message ? e.message : "خطا"); });
  });
  $("clearBtn").addEventListener("click", clearForm);
  $("togglePass").addEventListener("click", togglePassVisibility);
  passEl.addEventListener("input", updateStrength);
  outEl.addEventListener("input", updateCounter);

  updateStrength();
  updateCounter();

  // Register service worker only on https / localhost
  if ("serviceWorker" in navigator) {
    var host = location.hostname;
    var secure =
      location.protocol === "https:" ||
      host === "localhost" ||
      host === "127.0.0.1";
    if (secure) {
      navigator.serviceWorker.register("sw.js").catch(function () {
        /* offline still works without SW */
      });
    }
  }
})();
