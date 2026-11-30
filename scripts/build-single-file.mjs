#!/usr/bin/env node
/**
 * Build dist/encodify.html with CSS, JS, and fonts inlined.
 * Computes sha256 CSP hashes for the inlined style and script blocks.
 * Plain Node, zero dependencies.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const distDir = path.join(root, "dist");

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function readBin(rel) {
  return fs.readFileSync(path.join(root, rel));
}

function sha256Base64(content) {
  return crypto.createHash("sha256").update(content, "utf8").digest("base64");
}

function stripSourceMaps(css) {
  return css.replace(/\/\*# sourceMappingURL=.*?\*\//g, "");
}

/** Rewrite font URLs in CSS to data URIs. */
function inlineFonts(css) {
  const regular = readBin("assets/fonts/Vazirmatn-Regular.woff2").toString("base64");
  const bold = readBin("assets/fonts/Vazirmatn-Bold.woff2").toString("base64");
  return css
    .replace(
      /url\(["']?\.\.\/fonts\/Vazirmatn-Regular\.woff2["']?\)/g,
      `url("data:font/woff2;base64,${regular}")`
    )
    .replace(
      /url\(["']?\.\.\/fonts\/Vazirmatn-Bold\.woff2["']?\)/g,
      `url("data:font/woff2;base64,${bold}")`
    );
}

const css = inlineFonts(stripSourceMaps(read("assets/css/style.css")));
const jsParts = [
  read("assets/js/words.js"),
  read("assets/js/legacy-v1.js"),
  read("assets/js/core.js"),
  read("assets/js/app.js")
];
const js = jsParts.join("\n;\n");

const styleHash = sha256Base64(css);
const scriptHash = sha256Base64(js);

const csp = [
  "default-src 'none'",
  `script-src 'sha256-${scriptHash}'`,
  `style-src 'sha256-${styleHash}'`,
  "font-src 'self' data:",
  "img-src 'self' data:",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join("; ");

const html = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/>
<meta name="color-scheme" content="dark"/>
<meta name="theme-color" content="#0b1220"/>
<meta name="description" content="مخدوش‌گر (Encodify): کدگذاری متن به کلمات فارسی و ایموجی؛ با کلید اختیاری AES-256-GCM. تک‌فایل آفلاین."/>
<meta http-equiv="Content-Security-Policy" content="${csp}"/>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='12' fill='%230b1220'/%3E%3Ctext x='32' y='42' text-anchor='middle' font-size='32'%3E🔐%3C/text%3E%3C/svg%3E"/>
<title>Encodify | مخدوش‌گر</title>
<style>
${css}
</style>
</head>
<body>
<div class="wrap">
  <header class="head">
    <div class="brand">
      <div class="brand-mark">
        <span class="logo" aria-hidden="true">🔐</span>
        <h1>مخدوش‌گر</h1>
      </div>
      <p class="subtitle">
        متن، لینک و کانفیگ را به کلمات فارسی و ایموجی تبدیل می‌کند.
        بدون کلید فقط کدگذاری است؛ با کلید، AES-256-GCM رمزنگاری می‌شود.
      </p>
    </div>
    <div class="badges" aria-label="ویژگی‌ها">
      <span class="badge">کلمات فارسی + ایموجی</span>
      <span class="badge">بدون کلید = کدگذاری</span>
      <span class="badge">با کلید = رمزنگاری</span>
      <span class="badge">آفلاین</span>
      <span class="badge">بدون عدد در خروجی</span>
    </div>
  </header>

  <main class="panel">
    <div class="field">
      <div class="field-label">
        <label for="plain">ورودی</label>
        <span id="plainMeta" class="field-meta" aria-live="polite"></span>
      </div>
      <textarea id="plain" spellcheck="false" dir="auto" autocomplete="off" rows="6"
        placeholder="متن اصلی را برای کدگذاری بگذارید، یا متن مخدوش را برای رمزگشایی بچسبانید."></textarea>
    </div>

    <div class="field">
      <label for="pass">کلید (اختیاری)</label>
      <div class="pass-row">
        <input id="pass" type="password" placeholder="برای رمزنگاری واقعی، کلید بگذارید"
          autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"/>
        <button type="button" id="togglePass" class="ghost" aria-label="نمایش کلید">نمایش</button>
      </div>
      <div id="strengthWrap" class="strength-wrap" data-level="empty">
        <div class="strength-bar" aria-hidden="true"><i></i></div>
        <p id="keyStrength" class="hint" data-level="empty"></p>
      </div>
      <label class="confirm-unkeyed" hidden>
        <input type="checkbox" id="confirmUnkeyed"/>
        <span>بدون کلید ادامه بده (فقط کدگذاری، نه رمزنگاری)</span>
      </label>
    </div>

    <div class="actions">
      <div class="buttons">
        <button type="button" class="primary" id="encBtn" aria-label="کدگذاری یا رمزنگاری متن">
          <span class="btn-full">🔒 رمزنگاری / کدگذاری</span>
          <span class="btn-short">🔒 کدگذاری</span>
        </button>
        <button type="button" class="warning" id="decBtn" aria-label="رمزگشایی">
          <span class="btn-full">🔓 رمزگشایی</span>
          <span class="btn-short">🔓 رمزگشایی</span>
        </button>
        <button type="button" id="swapBtn" aria-label="جابجایی ورودی و خروجی">
          <span class="btn-full">🔁 جابجایی</span>
          <span class="btn-short">🔁</span>
        </button>
      </div>
      <div class="busy-row" id="busyRow" aria-live="polite">
        <span class="spinner" aria-hidden="true"></span>
        <span id="busyText">در حال پردازش…</span>
      </div>
    </div>

    <div class="field">
      <div class="field-label">
        <label for="out">خروجی</label>
      </div>
      <textarea id="out" spellcheck="false" dir="auto" autocomplete="off" rows="6" readonly
        placeholder="نتیجه اینجا نمایش داده می‌شود…"></textarea>
      <p id="outCounter" class="hint counter" aria-live="polite"></p>
    </div>

    <div class="below">
      <button type="button" id="copyBtn" aria-label="کپی خروجی">📋 کپی خروجی</button>
      <button type="button" class="secondary" id="clearBtn" aria-label="پاکسازی فرم">🧹 پاکسازی</button>
    </div>

    <div id="msg" class="msg" role="status" aria-live="polite"></div>
  </main>

  <footer class="foot">
    <span id="appVersion">v2.0.0</span>
    · تهیه شده توسط
    <a href="https://ircf.space" target="_blank" rel="noopener noreferrer">IRCF</a>
    <br/>
    تقدیم به مردم شریف ایران
    <br/>
    <a href="https://github.com/saeedshamc/encodify" target="_blank" rel="noopener noreferrer">GitHub</a>
  </footer>
</div>
<script>
${js}
</script>
</body>
</html>
`;

fs.mkdirSync(distDir, { recursive: true });
const outPath = path.join(distDir, "encodify.html");
fs.writeFileSync(outPath, html);
const size = fs.statSync(outPath).size;
console.log("Wrote", outPath, "(" + size + " bytes)");
console.log("CSP style sha256-" + styleHash);
console.log("CSP script sha256-" + scriptHash);
