import * as pdfjsLib from "./vendor/pdf.min.mjs";
import { analyzePdfBytes, formatAnonymizedReceipt } from "./checker-core.mjs";
import { renderReceiptCardToCanvas } from "./receipt-card.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.min.mjs";

// Pre-cache PDF.js worker into an in-memory Blob URL on initial load so toggling
// Airplane Mode BEFORE uploading your first PDF still parses 100% offline.
const workerPreload = (async () => {
  try {
    const res = await fetch("./vendor/pdf.worker.min.mjs");
    if (res.ok) {
      const blob = new Blob([await res.arrayBuffer()], { type: "text/javascript" });
      pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
      document.documentElement.dataset.workerCached = "1";
    }
  } catch {}
})();

const I18N = {
  zh: {
    brandTitle: "PDF 涂黑泄密自检",
    zeroBadge: "纯本机内存解析 · 0 字节上传",
    heroTitle: "PDF 上涂了黑框，发之前先查底层的字删没删干净",
    heroSub:
      "测脱敏别只搜涂黑的词，更要查一个故意留下的可见词。如果连留下的词都搜不到，零命中并不能证明文件已安全脱敏。文件全程只在你当前浏览器内存里读取，不上传任何服务器。",
    step1Title: "1. 放入待检 PDF，或一键载入无隐私测试样本",
    dropTitle: "拖入 PDF 文件，或点击选择本机文件",
    dropHint: "浏览器 CSP 已锁死禁止外连第三方域名 · 断网同样可用",
    samplesLabel: "没有现成文件？用不含真实隐私的合成样本实测：",
    sample1: "样本 01 · 直接画黑框 (94K)",
    sample2: "样本 02 · 矢量重写 (48K)",
    sample3: "样本 03 · 整页纯图 (61K)",
    compareAllBtn: "一键对比 3 份样本",
    compareTitle: "3 份零隐私合成样本实测对照",
    compareSub: "同样的 3 个敏感字段 + 1 个可见页眉词 SAMPLE，在本机浏览器里依次实跑的结果差异一目了然：",
    compareCols: ["测试样本", "体积", "涂黑词", "可见词", "结论", "详情"],
    compareInspectBtn: "查看",
    compareCopyBtn: "复制 3 样本实测结论",
    compareCopied: "已复制 3 样本实测结论",
    compareHint: "点任意「查看」进入 5 层详情与首页渲染，或直接拖入你自己的 PDF",
    compareStatus: { LEAK_FOUND: "泄密残留", INCONCLUSIVE_NO_TEXT: "提取盲区", CLEAN_TEXT_LAYER: "文本层干净" },
    redactedLabel: "2. 你以为涂黑删掉的词（每行或逗号分隔）",
    redactedHint: "仅在你的本机浏览器内存里匹配，绝不离开设备。",
    controlLabel: "3. 一个你故意留下的可见对照词（关键！）",
    controlHint: "例如页眉标题或公开字段（样本页为 SAMPLE），用来验证文本提取本身有没有生效。",
    runBtn: "开始本机核查",
    clearBtn: "清空",
    resultTitle: "核查回执（5 层无 OCR 提取）",
    emptyState:
      "拖入一份 PDF，或点击左侧任意「合成样本」按钮，2 秒内查看黑框底下是否仍残留文字、注释、元数据、附件或增量修订原始字节。",
    previewTitle: "第 1 页本机渲染预览（肉眼对照）",
    exp1Title: "为什么一定要查「可见对照词」？",
    exp1Body:
      "遇到纯图像或无文本层 PDF 时，搜涂黑词永远返回 0 命中；只有当故意留下的可见词能被正常提取，0 命中才说明文本层确实不再包含敏感词。",
    exp2Title: "查了哪 5 层？",
    exp2Body:
      "同时扫描全部页面的正文文本流、注释与表单域、Info/XMP 元数据、内嵌附件名，以及原始 PDF 字节（UTF-8 / UTF-16BE / PDF 十六进制 <FEFF...>）与 %%EOF 增量修订次数。",
    exp3Title: "诚实的边界",
    exp3Body:
      "本工具不做 OCR，也不解压孤立历史压缩流，不代表绝对安全保证。敏感文件发前仍需确认使用真脱敏流程，并肉眼核对图像像素与历史版本。",
    footerLeft: "© 2026 Cue · Sophon LLC · MIT 开源 · 零追踪零上传",
    footerRightPrefix: "本地优先 Mac & Windows AI 助手：",
    verdicts: {
      LEAK_FOUND: [
        "高风险：黑框底下或文件字节中仍能提取到原文",
        "文件底层依然保留了被遮挡的字符（可能在正文、注释、元数据或历史修订原始字节中）。对方复制、全选或运行提取工具即可读出。",
      ],
      INCONCLUSIVE_NO_TEXT: [
        "无法证明安全：连可见对照词都未命中",
        "工具未搜到待脱敏词，但也没搜到你故意留下的可见词（或整份文件为纯图像无文本层）。0 命中不能作为已脱敏干净的结论，请人工复核像素、附件与元数据。",
      ],
      CLEAN_TEXT_LAYER: [
        "5 层非 OCR 已核验：对照词命中，待脱敏词 0 命中",
        "可见对照词已正常提取，且正文文本流、注释、元数据、附件名与原始未压缩字节中均未检出待脱敏词。本工具不做 OCR，发前仍建议肉眼复核图片像素。",
      ],
      INSPECTED_NO_TERMS: [
        "已完成 5 层结构扫描",
        "请在左侧填入待脱敏词与一个可见对照词，再次点击核查获得完整对照结论。",
      ],
    },
    revWarn: (n) =>
      `检测到 ${n} 个 %%EOF 增量修订版本：该 PDF 内部包含历史保存记录，旧版本压缩流可能仍留在文件字节内，建议重新导出单修订纯净副本。`,
    mRedacted: "待脱敏词命中",
    mControl: "可见对照词命中",
    mChars: "可提取总字符",
    mHidden: "注释 / 元数据 / 附件 / 修订",
    copyBtn: "复制脱敏回执（不含敏感词）",
    copied: "已复制无隐私回执",
    savePngBtn: "保存工作群防坑提醒卡 (PNG)",
    savedPng: "已导出回执图 PNG",
    foundBad: "检出残留",
    notFoundOk: "未检出",
    ctrlOk: "已命中（提取有效）",
    ctrlMiss: "未命中（提取盲区）",
    layerMap: {
      text: "正文文本层",
      annotation: "注释/表单",
      metadata: "元数据",
      attachment: "附件名",
      raw_bytes: "原始字节/修订层",
    },
    running: "正在本机解析 PDF…",
    sampleErr: "载入示例失败：请通过本地或线上 HTTP 打开本页（或直接拖入任意本地 PDF）。",
    errPasswordTitle: "该 PDF 设有打开密码",
    errPasswordDesc: "本工具严格在本地运行且不做密码破解。请先在本机阅读器里解锁导出无密码副本，再拖入此页核查脱敏残留。",
    errInvalidTitle: "文件无法解析为标准 PDF",
    errInvalidDesc: "请确认拖入的是完整未损坏的 .pdf 文件（文件未离开你的设备）。",
  },
  en: {
    brandTitle: "Local PDF Redaction Check",
    zeroBadge: "100% In-Browser · 0 Bytes Uploaded",
    heroTitle: "Put black bars on a PDF? Check if the text is still underneath.",
    heroSub:
      "Never test redaction by searching only the hidden words. Also test a word you intentionally kept visible. If extractors miss the visible word too, zero hits cannot prove redaction is safe. Everything runs locally in your browser RAM.",
    step1Title: "1. Drop a PDF, or load a synthetic zero-PII test sample",
    dropTitle: "Drop a PDF here, or click to select a local file",
    dropHint: "Browser CSP blocks all external hosts · Works offline",
    samplesLabel: "No PDF handy? Try our 3 reproducible synthetic test files:",
    sample1: "01 · Black Bars (95K)",
    sample2: "02 · Vector Rewrite (54K)",
    sample3: "03 · Image-Only (55K)",
    compareAllBtn: "Compare All 3 Samples",
    compareTitle: "3-Sample Zero-PII Benchmark",
    compareSub: "Same 3 redacted fields + visible header word SAMPLE, tested locally in browser memory:",
    compareCols: ["Sample File", "Size", "Redacted", "Visible", "Verdict", "Detail"],
    compareInspectBtn: "Inspect",
    compareCopyBtn: "Copy 3-Sample Proof",
    compareCopied: "3-sample proof copied",
    compareHint: "Click Inspect on any row for 5-layer snippets + render, or drop your own PDF",
    compareStatus: { LEAK_FOUND: "LEAKED", INCONCLUSIVE_NO_TEXT: "BLIND SPOT", CLEAN_TEXT_LAYER: "CLEAN" },
    redactedLabel: "2. Words you tried to redact (one per line or comma-separated)",
    redactedHint: "Matched strictly in local memory. Never leaves your browser.",
    controlLabel: "3. One visible control word you kept (crucial!)",
    controlHint: "E.g. a visible header or label (SAMPLE on our demo files) to prove text extraction actually ran.",
    runBtn: "Run Local Check",
    clearBtn: "Clear",
    resultTitle: "Diagnostic Receipt (5 Layers · No OCR)",
    emptyState:
      "Drop any local PDF (or click a synthetic sample on the left) to inspect text streams, annotations, metadata, attachments, and raw bytes/incremental revisions in 2 seconds.",
    previewTitle: "Page 1 Local Render Preview",
    exp1Title: "Why check a visible control word?",
    exp1Body:
      "On an image-only or non-extractable PDF, searching hidden terms always returns 0 hits. Confirming a visible word proves extraction worked.",
    exp2Title: "Which 5 layers are inspected?",
    exp2Body:
      "Every page's text stream, annotations/forms, Info/XMP metadata, embedded attachment names, plus raw PDF bytes (UTF-8 / UTF-16BE / PDF hex <FEFF...>) and %%EOF incremental revision count.",
    exp3Title: "Honest boundary",
    exp3Body:
      "No OCR and no orphaned Flate decompression run here, and no tool guarantees 100% safety. Always apply true redaction and visually verify raster pixels and history.",
    footerLeft: "© 2026 Cue · Sophon LLC · MIT Open Source · Zero Tracking",
    footerRightPrefix: "Local-first Mac & Windows AI: ",
    verdicts: {
      LEAK_FOUND: [
        "HIGH RISK: Underlying text is still extractable",
        "One or more redacted terms still exist in the text stream, annotations, metadata, or raw PDF/revision bytes. Anyone can copy-paste or extract them.",
      ],
      INCONCLUSIVE_NO_TEXT: [
        "INCONCLUSIVE: Visible control word was not found",
        "Zero redacted terms matched, but the visible control word was also missed (image-only or non-extractable layer). Zero hits do not prove safe redaction - inspect pixels, attachments, and metadata.",
      ],
      CLEAN_TEXT_LAYER: [
        "5 NON-OCR LAYERS CLEAN: Control word found, 0 redacted hits",
        "Your visible control word extracted cleanly, and redacted terms were not found across text streams, annotations, metadata, attachment names, or raw bytes. No OCR ran - still verify pixels manually.",
      ],
      INSPECTED_NO_TERMS: [
        "5-layer structure scan complete",
        "Add redacted term(s) and a visible control word on the left to run a full control check.",
      ],
    },
    revWarn: (n) =>
      `${n} incremental %%EOF revisions detected: prior saved versions remain inside the PDF bytes and may contain older compressed streams. Export a clean single-revision copy before sharing.`,
    mRedacted: "Redacted Terms Found",
    mControl: "Visible Control Found",
    mChars: "Extractable Chars",
    mHidden: "Annots / Meta / Attach / Revs",
    copyBtn: "Copy Anonymized Receipt (No PII)",
    copied: "Anonymized receipt copied",
    savePngBtn: "Save Team Warning Card (PNG)",
    savedPng: "Receipt PNG downloaded",
    foundBad: "LEAKED",
    notFoundOk: "0 hits",
    ctrlOk: "Found (verified)",
    ctrlMiss: "Not found (blind spot)",
    layerMap: {
      text: "Text Layer",
      annotation: "Annotation",
      metadata: "Metadata",
      attachment: "Attachment",
      raw_bytes: "Raw Bytes / Revisions",
    },
    running: "Inspecting PDF locally…",
    sampleErr: "Could not load sample over file:// - open via HTTP or drop any local PDF directly.",
    errPasswordTitle: "This PDF is password-protected",
    errPasswordDesc: "This local checker never cracks or uploads encrypted PDFs. Unlock a local copy first, then drop it here to inspect redaction layers.",
    errInvalidTitle: "Could not parse this file as a valid PDF",
    errInvalidDesc: "Please check that the file is a complete, uncorrupted .pdf document (0 bytes left your device).",
  },
};

let lang = "zh";
let currentBytes = null;
let currentName = "";
let lastReport = null;
let lastCompareRows = null;

const $ = (id) => document.getElementById(id);
const dropzone = $("dropzone");
const fileInput = $("file-input");
const filePill = $("file-pill");
const redactedInput = $("redacted-input");
const controlInput = $("control-input");
const runBtn = $("run-btn");
const clearBtn = $("clear-btn");
const resultRoot = $("result-root");
const previewWrap = $("preview-wrap");
const previewCanvas = $("pdf-preview");

function esc(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const SAFE_SAMPLES = new Set([
  "01-fake-blackbox.pdf",
  "02-vector-rewritten.pdf",
  "03-raster-redacted.pdf",
]);

function sampleUrl(sample) {
  return lang === "en" ? `./samples/en/${sample}` : `./samples/${sample}`;
}

function applyLang(next) {
  const changed = next !== lang;
  lang = next;
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title =
    lang === "zh"
      ? "PDF 涂黑泄密自检 · 纯本机零上传"
      : "PDF Redaction Checker - 0 Bytes Uploaded";
  $("btn-zh").setAttribute("aria-pressed", String(lang === "zh"));
  $("btn-en").setAttribute("aria-pressed", String(lang === "en"));
  const dict = I18N[lang];
  for (const el of document.querySelectorAll("[data-i18n]")) {
    const key = el.dataset.i18n;
    if (dict[key]) el.textContent = dict[key];
  }
  if (changed && lastCompareRows) runCompareAll();
  else if (changed && SAFE_SAMPLES.has(currentName)) loadDemoSample(currentName);
  else if (lastCompareRows) renderCompareMatrix(lastCompareRows);
  else if (lastReport) renderReport(lastReport);
}

async function renderFirstPagePreview(bytes) {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
  const pdf = await task.promise;
  try {
    const page = await pdf.getPage(1);
    const vp0 = page.getViewport({ scale: 1 });
    const scale = Math.min(2, 860 / vp0.width);
    const vp = page.getViewport({ scale });
    previewCanvas.width = Math.round(vp.width);
    previewCanvas.height = Math.round(vp.height);
    const ctx = previewCanvas.getContext("2d");
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    previewWrap.hidden = false;
  } finally {
    if (typeof pdf.destroy === "function") await pdf.destroy();
    else if (typeof task.destroy === "function") await task.destroy();
  }
}

function renderReport(report) {
  const d = I18N[lang];
  const [vTitle, vDesc] = d.verdicts[report.status];
  const cards = [];

  for (const r of report.redacted.results) {
    const badge = r.found
      ? `<span class="tag tag-bad">${esc(d.foundBad)}</span>`
      : `<span class="tag tag-ok">${esc(d.notFoundOk)}</span>`;
    const details = r.hits
      .map(
        (h) =>
          `<div class="snippet">[${esc(d.layerMap[h.layer] || h.layer)}${h.page ? ` · P${h.page}` : ""}${
            h.detail ? ` · ${esc(h.detail)}` : ""
          }] ${esc(h.snippets[0] || "")}</div>`
      )
      .join("");
    cards.push(`<div class="hit-card"><div class="hit-head"><span>${esc(r.term)}</span>${badge}</div>${details}</div>`);
  }

  for (const c of report.control.results) {
    const badge = c.found
      ? `<span class="tag tag-ok">${esc(d.ctrlOk)}</span>`
      : `<span class="tag tag-warn">${esc(d.ctrlMiss)}</span>`;
    const details = c.hits
      .map(
        (h) =>
          `<div class="snippet">[${esc(d.layerMap[h.layer] || h.layer)}${h.page ? ` · P${h.page}` : ""}] ${esc(
            h.snippets[0] || ""
          )}</div>`
      )
      .join("");
    cards.push(`<div class="hit-card"><div class="hit-head"><span>${esc(c.term)}</span>${badge}</div>${details}</div>`);
  }

  const receipt = formatAnonymizedReceipt(report, lang);
  const revBanner = report.hasIncrementalUpdates
    ? `<div class="rev-warn">${esc(d.revWarn(report.revisionCount))}</div>`
    : "";
  resultRoot.innerHTML = `
    <div class="verdict ${esc(report.status)}">
      <div class="verdict-title">${esc(vTitle)}</div>
      <div class="verdict-desc">${esc(vDesc)}</div>
    </div>
    ${revBanner}
    <div class="metrics">
      <div class="metric"><span>${esc(d.mRedacted)}</span><strong>${report.redacted.found} / ${report.redacted.total}</strong></div>
      <div class="metric"><span>${esc(d.mControl)}</span><strong>${report.control.found} / ${report.control.total}</strong></div>
      <div class="metric"><span>${esc(d.mChars)}</span><strong>${report.totalChars}</strong></div>
      <div class="metric"><span>${esc(d.mHidden)}</span><strong>${report.totalAnnotations} / ${report.metadataCount} / ${report.attachmentCount} / ${report.revisionCount ?? 1}</strong></div>
    </div>
    <div class="layer-list">${cards.join("")}</div>
    <div class="receipt-box">
      <div class="receipt-actions">
        <button type="button" class="btn" id="copy-receipt-btn">${esc(d.copyBtn)}</button>
        <button type="button" class="btn" id="save-png-btn">${esc(d.savePngBtn)}</button>
      </div>
      <pre id="receipt-text">${esc(receipt)}</pre>
    </div>
  `;

  const copyBtn = $("copy-receipt-btn");
  copyBtn?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(receipt);
      copyBtn.textContent = d.copied;
      setTimeout(() => {
        copyBtn.textContent = d.copyBtn;
      }, 2000);
    } catch {
      const range = document.createRange();
      range.selectNodeContents($("receipt-text"));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
  });

  const savePngBtn = $("save-png-btn");
  savePngBtn?.addEventListener("click", () => {
    const offscreen = document.createElement("canvas");
    renderReceiptCardToCanvas(offscreen, report, lang);
    const url = offscreen.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `pdf-redaction-receipt-${report.status.toLowerCase()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    savePngBtn.textContent = d.savedPng;
    setTimeout(() => {
      savePngBtn.textContent = d.savePngBtn;
    }, 2000);
  });
}

function formatCompareProof(rows, curLang) {
  const lines =
    curLang === "en"
      ? ["Local PDF Redaction 3-Sample Benchmark (0 bytes uploaded · 5 non-OCR layers):"]
      : ["PDF 涂黑泄密 3 份合成样本本机实测（0 字节上传 · 5 层非 OCR 提取）："];
  for (const { sample, report } of rows) {
    const kb = Math.max(1, Math.round(report.byteSize / 1024));
    const st = I18N[curLang].compareStatus[report.status] || report.status;
    lines.push(
      curLang === "en"
        ? `- ${sample} (${kb} KB): Redacted ${report.redacted.found}/${report.redacted.total} | Visible SAMPLE ${report.control.found}/${report.control.total} -> ${st}`
        : `- ${sample} (${kb} KB)：涂黑词 ${report.redacted.found}/${report.redacted.total} · 可见词 SAMPLE ${report.control.found}/${report.control.total} -> ${st}`
    );
  }
  lines.push(
    curLang === "en"
      ? "Takeaway: Always test a visible control word alongside redacted terms - 0 hits on an image-only PDF cannot prove safe redaction."
      : "结论：测脱敏别只搜涂黑词，必须同时验证一个故意留下的可见词；连可见词都 0 命中时，无法证明文件已安全脱敏。"
  );
  return lines.join("\n");
}

function renderCompareMatrix(rows) {
  const d = I18N[lang];
  const [c1, c2, c3, c4, c5, c6] = d.compareCols;
  const trs = rows
    .map(({ sample, report }) => {
      const tagCls =
        report.status === "LEAK_FOUND"
          ? "tag-bad"
          : report.status === "INCONCLUSIVE_NO_TEXT"
          ? "tag-warn"
          : "tag-ok";
      return `<tr data-inspect-row="${esc(sample)}">
        <td class="mono">${esc(sample)}</td>
        <td class="mono">${Math.max(1, Math.round(report.byteSize / 1024))} KB</td>
        <td class="mono">${report.redacted.found}/${report.redacted.total}</td>
        <td class="mono">${report.control.found}/${report.control.total}</td>
        <td><span class="tag ${tagCls}">${esc(d.compareStatus[report.status] || report.status)}</span></td>
        <td><button type="button" class="btn-mini" data-inspect-sample="${esc(sample)}">${esc(d.compareInspectBtn)}</button></td>
      </tr>`;
    })
    .join("");
  resultRoot.innerHTML = `
    <div class="verdict LEAK_FOUND">
      <div class="verdict-title">${esc(d.compareTitle)}</div>
      <div class="verdict-desc">${esc(d.compareSub)}</div>
    </div>
    <div class="table-wrap">
      <table class="compare-table">
        <thead><tr><th>${esc(c1)}</th><th>${esc(c2)}</th><th>${esc(c3)}</th><th>${esc(c4)}</th><th>${esc(c5)}</th><th>${esc(c6)}</th></tr></thead>
        <tbody>${trs}</tbody>
      </table>
    </div>
    <div class="compare-foot">
      <button type="button" class="btn" id="copy-compare-btn">${esc(d.compareCopyBtn)}</button>
      <span>${esc(d.compareHint)}</span>
    </div>
  `;
  for (const btn of resultRoot.querySelectorAll("[data-inspect-sample]")) {
    btn.addEventListener("click", () => loadDemoSample(btn.dataset.inspectSample));
  }
  const copyCompareBtn = $("copy-compare-btn");
  copyCompareBtn?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(formatCompareProof(rows, lang));
      copyCompareBtn.textContent = d.compareCopied;
      setTimeout(() => {
        copyCompareBtn.textContent = d.compareCopyBtn;
      }, 2000);
    } catch {}
  });
}

async function runCompareAll() {
  resultRoot.innerHTML = `<div class="empty-state">${esc(I18N[lang].running)}</div>`;
  previewWrap.hidden = true;
  lastReport = null;
  try {
    await workerPreload;
    const samples = ["01-fake-blackbox.pdf", "02-vector-rewritten.pdf", "03-raster-redacted.pdf"];
    const rows = [];
    for (const sample of samples) {
      const res = await fetch(sampleUrl(sample));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const report = await analyzePdfBytes(pdfjsLib, bytes, {
        redactedTerms: "Alex Rivera\ndemo@example.invalid\nDEMO-2026-0042",
        controlTerms: "SAMPLE",
      });
      rows.push({ sample, report });
    }
    lastCompareRows = rows;
    renderCompareMatrix(rows);
  } catch {
    resultRoot.innerHTML = `<div class="verdict INCONCLUSIVE_NO_TEXT"><div class="verdict-desc">${esc(
      I18N[lang].sampleErr
    )}</div></div>`;
  }
}

async function runCheck() {
  if (!currentBytes) return;
  lastCompareRows = null;
  resultRoot.innerHTML = `<div class="empty-state">${esc(I18N[lang].running)}</div>`;
  try {
    await workerPreload;
    const report = await analyzePdfBytes(pdfjsLib, currentBytes, {
      redactedTerms: redactedInput.value,
      controlTerms: controlInput.value,
    });
    lastReport = report;
    renderReport(report);
    await renderFirstPagePreview(currentBytes);
  } catch (err) {
    const d = I18N[lang];
    const msg = err?.message || String(err);
    const isPassword = err?.name === "PasswordException" || /password/i.test(msg);
    const isInvalid = err?.name === "InvalidPDFException" || /invalid pdf/i.test(msg);
    const title = isPassword ? d.errPasswordTitle : isInvalid ? d.errInvalidTitle : "Error";
    const desc = isPassword ? d.errPasswordDesc : isInvalid ? d.errInvalidDesc : msg;
    previewWrap.hidden = true;
    resultRoot.innerHTML = `<div class="verdict INCONCLUSIVE_NO_TEXT"><div class="verdict-title">${esc(title)}</div><div class="verdict-desc">${esc(desc)}</div></div>`;
  }
}

function setLoadedFile(name, uint8) {
  currentName = name;
  currentBytes = uint8;
  filePill.hidden = false;
  filePill.textContent = `${name} · ${Math.max(1, Math.round(uint8.byteLength / 1024))} KB`;
  runBtn.disabled = false;
}

async function handleFile(file) {
  if (!file) return;
  const buf = await file.arrayBuffer();
  setLoadedFile(file.name, new Uint8Array(buf));
  await runCheck();
}

dropzone.addEventListener("click", () => fileInput.click());
dropzone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    fileInput.click();
  }
});
fileInput.addEventListener("change", () => handleFile(fileInput.files?.[0]));
dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("over");
});
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("over"));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("over");
  handleFile(e.dataTransfer?.files?.[0]);
});

async function loadDemoSample(sample) {
  if (!SAFE_SAMPLES.has(sample)) return;
  try {
    const res = await fetch(sampleUrl(sample));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    redactedInput.value = "Alex Rivera\ndemo@example.invalid\nDEMO-2026-0042";
    controlInput.value = "SAMPLE";
    setLoadedFile(sample, new Uint8Array(buf));
    await runCheck();
  } catch {
    resultRoot.innerHTML = `<div class="verdict INCONCLUSIVE_NO_TEXT"><div class="verdict-desc">${esc(
      I18N[lang].sampleErr
    )}</div></div>`;
  }
}

for (const btn of document.querySelectorAll("[data-sample]")) {
  btn.addEventListener("click", () => loadDemoSample(btn.dataset.sample));
}

$("compare-all-btn")?.addEventListener("click", runCompareAll);

runBtn.addEventListener("click", runCheck);
for (const field of [redactedInput, controlInput]) {
  field.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !runBtn.disabled) {
      e.preventDefault();
      runCheck();
    }
  });
}
clearBtn.addEventListener("click", () => {
  currentBytes = null;
  currentName = "";
  lastReport = null;
  lastCompareRows = null;
  fileInput.value = "";
  filePill.hidden = true;
  runBtn.disabled = true;
  previewWrap.hidden = true;
  redactedInput.value = "";
  controlInput.value = "";
  resultRoot.innerHTML = `<div class="empty-state">${esc(I18N[lang].emptyState)}</div>`;
});

$("btn-zh").addEventListener("click", () => applyLang("zh"));
$("btn-en").addEventListener("click", () => applyLang("en"));

function resolveInitialLang(searchParams) {
  return (searchParams.get("lang") || "").toLowerCase() === "zh" ? "zh" : "en";
}

const params = new URLSearchParams(window.location.search);
applyLang(resolveInitialLang(params));
if (params.get("compare") === "all") {
  runCompareAll();
} else if (params.get("sample") && SAFE_SAMPLES.has(params.get("sample"))) {
  loadDemoSample(params.get("sample"));
}
document.documentElement.dataset.appReady = "1";
