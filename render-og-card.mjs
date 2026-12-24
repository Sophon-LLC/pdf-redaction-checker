#!/usr/bin/env node
/**
 * Renders the 1200x630 Open Graph / Twitter Card preview image (`og-card.png`)
 * for the zero-upload in-browser PDF Redaction Checker.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PNG = path.join(__dirname, "og-card.png");
const PDF_PREVIEW = process.env.PDF_PREVIEW_PATH || "";
const LOGO_PATH = process.env.LOGO_PATH || "";
const SAMPLE_PDF = path.join(__dirname, "samples/01-fake-blackbox.pdf");
const DEFAULT_ICON_URI =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#F7F4EC"/><rect x="14" y="18" width="36" height="7" rx="2" fill="#161715"/><rect x="14" y="30" width="28" height="7" rx="2" fill="#8C2D19"/><rect x="14" y="42" width="20" height="7" rx="2" fill="#2C5548"/></svg>`
  );

function dataUri(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return "";
  return `data:image/png;base64,${fs.readFileSync(filePath).toString("base64")}`;
}

function resolvePdfPreview(tmpDir) {
  if (PDF_PREVIEW && fs.existsSync(PDF_PREVIEW)) return dataUri(PDF_PREVIEW);
  const outPrefix = path.join(tmpDir, "sample-01");
  execFileSync("pdftoppm", ["-png", "-r", "150", "-singlefile", SAMPLE_PDF, outPrefix], { stdio: "pipe" });
  return dataUri(`${outPrefix}.png`);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pdf-og-"));
try {
  const htmlPath = path.join(tmpDir, "og.html");
  const pdfUri = resolvePdfPreview(tmpDir);
  const logoUri = dataUri(LOGO_PATH) || DEFAULT_ICON_URI;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1200px;height:630px;overflow:hidden;background:radial-gradient(ellipse 920px 640px at 26% 18%,#232622 0%,#131413 74%);color:#F7F4EC;font-family:-apple-system,"PingFang SC","Helvetica Neue",sans-serif;-webkit-font-smoothing:antialiased}
.wrap{width:100%;height:100%;padding:56px 64px;display:grid;grid-template-columns:1.12fr 0.88fr;gap:44px;align-items:center}
.left{display:flex;flex-direction:column;gap:20px}
.pill{display:inline-flex;align-items:center;gap:9px;align-self:flex-start;padding:7px 14px;border:1px solid #394A43;background:#1A2420;border-radius:999px;font-size:17px;letter-spacing:.05em;color:#97CEB5}
.pill::before{content:"";width:8px;height:8px;border-radius:50%;background:#8EC4A8}
h1{font-family:Georgia,"Songti SC","STSong",serif;font-size:44px;font-weight:600;line-height:1.26;color:#F7F4EC}
h1 em{font-style:normal;color:#D8B388}
.sub{font-size:20px;line-height:1.52;color:#BEB8AC}
.foot{display:flex;align-items:center;gap:12px;margin-top:8px;padding-top:16px;border-top:1px solid #2D2F2B;font-size:17px;color:#9E988C;font-family:Menlo,ui-monospace,monospace}
.foot img{width:30px;height:30px;border-radius:7px;display:block}
.right{display:flex;flex-direction:column;gap:14px;align-items:center}
.card{width:100%;aspect-ratio:16/10.4;overflow:hidden;background:#F7F4EC;border:1px solid #353733;border-radius:8px;box-shadow:0 24px 56px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center}
.card img{width:100%;height:100%;object-fit:cover;object-position:50% 48%;transform:scale(1.56);display:block}
.strip{width:100%;display:grid;grid-template-columns:1fr 1fr;gap:10px;font-family:Menlo,ui-monospace,monospace;font-size:15px}
.chip{background:#181918;border:1px solid #2E302C;padding:9px 12px;border-radius:5px;text-align:center}
.chip.bad{color:#E48375;border-color:#532C25;background:#221614}
.chip.ok{color:#97CEB5;border-color:#2C463B;background:#16201C}
</style></head><body>
  <div class="wrap">
    <div class="left">
      <div class="pill">0 BYTES UPLOADED · CSP connect-src 'self'</div>
      <h1>PDF 涂黑泄密自检<br><em>Black Bars ≠ Redacted</em></h1>
      <div class="sub">纯本机 5 层核查（正文 / 注释 / 元数据 / 附件 / 修订字节）+ 可见对照词，断网可用。</div>
      <div class="foot">${logoUri ? `<img src="${logoUri}"/>` : ""}<span>No OCR · Local RAM Only · cueoffice.ai</span></div>
    </div>
    <div class="right">
      <div class="card">${pdfUri ? `<img src="${pdfUri}"/>` : ""}</div>
      <div class="strip">
        <div class="chip bad">Black Bars: 3/3 Leaked</div>
        <div class="chip ok">Visible Control: SAMPLE</div>
      </div>
    </div>
  </div>
</body></html>`;
  fs.writeFileSync(htmlPath, html, "utf8");
  execFileSync(
    "playwright",
    ["screenshot", "--channel=chrome", "--viewport-size=1200,630", `file://${htmlPath}`, OUT_PNG],
    { stdio: "pipe" }
  );
  console.log(`OG_CARD_OK: ${OUT_PNG}`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
