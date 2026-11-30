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
<meta name="viewport" content="width=device-width, initial-scale=1"/>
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
    <div>
      <h1>مخدوش‌گر</h1>
      <p class="subtitle">
        متن، لینک و کانفیگ را به کلمات فارسی و ایموجی تبدیل می‌کند.
        بدون کلید فقط کدگذاری برگشت‌پذیر است؛ با کلید، AES-256-GCM رمزنگاری می‌شود.
      </p>
    </div>
    <div class="badges">
      <span class="badge">کلمات فارسی + ایموجی</span>
      <span class="badge">بدون کلید = فقط کدگذاری</span>
      <span class="badge">با کلید = رمزنگاری</span>
      <span class="badge">فاقد عدد در خروجی</span>
      <span class="badge">آفلاین / تک‌فایل</span>
    </div>
  </header>

  <label for="plain">ورودی</label>
  <textarea id="plain" spellcheck="false" dir="auto" autocomplete="off"
    placeholder="برای کدگذاری/رمزنگاری: متن اصلی را اینجا بگذارید.
برای رمزگشایی: متن مخدوش‌شده را همینجا بچسبانید."></textarea>

  <label for="pass">کلید (اختیاری)</label>
  <div class="pass-row">
    <input id="pass" type="password" placeholder="اگر می‌خواهید رمزنگاری شود، کلید را وارد کنید."
      autocomplete="off" autocapitalize="off" spellcheck="false"/>
    <button type="button" id="togglePass" class="ghost" aria-label="نمایش کلید">نمایش</button>
  </div>
  <p id="keyStrength" class="hint" data-level="empty"></p>
  <label class="confirm-unkeyed" hidden>
    <input type="checkbox" id="confirmUnkeyed"/>
    بدون کلید ادامه بده (فقط کدگذاری، نه رمزنگاری)
  </label>

  <div class="buttons">
    <button type="button" class="primary" id="encBtn" aria-label="کدگذاری یا رمزنگاری متن">🔒 رمزنگاری / کدگذاری</button>
    <button type="button" class="warning" id="decBtn" aria-label="رمزگشایی یا بازکردن کد">🔓 رمزگشایی</button>
    <button type="button" id="swapBtn" aria-label="جابجایی ورودی و خروجی">🔁 جابجایی</button>
  </div>

  <label for="out">خروجی</label>
  <textarea id="out" spellcheck="false" dir="auto" autocomplete="off"
    placeholder="نتیجه اینجا نمایش داده می‌شود …"></textarea>
  <p id="outCounter" class="hint counter" aria-live="polite"></p>

  <div class="below">
    <button type="button" id="copyBtn" aria-label="کپی خروجی">📋 کپی خروجی</button>
    <button type="button" class="secondary" id="clearBtn" aria-label="پاکسازی فرم">🧹 پاکسازی فرم</button>
  </div>

  <div id="msg" class="msg" role="status" aria-live="polite"></div>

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
