/**
 * Pure client-side zero-PII museum diagnostic receipt card generator (1080x1350 PNG).
 * Never renders user filenames, user search words, or PDF text snippets—only
 * anonymized counts, verdict, and honest no-OCR/local-only disclosures.
 */

export function buildReceiptCardModel(report, lang = "zh") {
  const isZh = lang === "zh";
  const verdicts = isZh
    ? {
        LEAK_FOUND: {
          badge: "防坑提醒 · 黑框底下仍可复制原文",
          headline: "发合同前别直接画黑框",
          sub: "复制或提取工具可直接读出被遮挡字段，发敏感 PDF 前先断网测一下。",
          accent: "#E48375",
          pillBg: "#2B1815",
          pillBorder: "#663129",
        },
        INCONCLUSIVE_NO_TEXT: {
          badge: "防坑提醒 · 搜不到字 ≠ 安全脱敏",
          headline: "纯图 PDF 存在提取盲区",
          sub: "连页眉可见对照词也未命中，0 命中不能证明安全，发前请复核像素。",
          accent: "#E5C17B",
          pillBg: "#282114",
          pillBorder: "#624D22",
        },
        CLEAN_TEXT_LAYER: {
          badge: "5 层非 OCR 已核验 · 对照有效",
          headline: "对照词命中，待脱敏词 0 命中",
          sub: "已检正文 / 注释 / 元数据 / 附件 / 原始字节（不含 OCR），可放心转发。",
          accent: "#90C8AE",
          pillBg: "#16241E",
          pillBorder: "#2D5948",
        },
        INSPECTED_NO_TERMS: {
          badge: "防坑提醒 · 结构扫描完成",
          headline: "已完成 5 层本机结构扫描",
          sub: "填入待脱敏词与可见对照词，即可生成完整防坑核验卡。",
          accent: "#D8B388",
          pillBg: "#221E18",
          pillBorder: "#4A4132",
        },
      }
    : {
        LEAK_FOUND: {
          badge: "TEAM HEADS-UP · TEXT STILL READABLE",
          headline: "Black bars left text readable underneath",
          sub: "Copy-paste can still reveal redacted fields. Verify locally offline before sharing contracts.",
          accent: "#E48375",
          pillBg: "#2B1815",
          pillBorder: "#663129",
        },
        INCONCLUSIVE_NO_TEXT: {
          badge: "TEAM HEADS-UP · EXTRACTION BLIND SPOT",
          headline: "0 search hits does not prove safe redaction",
          sub: "Even the visible control word was missed. Inspect pixels & metadata before sharing.",
          accent: "#E5C17B",
          pillBg: "#282114",
          pillBorder: "#624D22",
        },
        CLEAN_TEXT_LAYER: {
          badge: "5 LAYERS CLEAN · CONTROL VERIFIED",
          headline: "Control word found, 0 redacted hits",
          sub: "Checked text, annotations, metadata, attachments & raw bytes (no OCR).",
          accent: "#90C8AE",
          pillBg: "#16241E",
          pillBorder: "#2D5948",
        },
        INSPECTED_NO_TERMS: {
          badge: "TEAM HEADS-UP · SCAN COMPLETE",
          headline: "5-layer local inspection complete",
          sub: "Add redacted terms and a visible control word for full verification.",
          accent: "#D8B388",
          pillBg: "#221E18",
          pillBorder: "#4A4132",
        },
      };

  const v = verdicts[report.status] || verdicts.INSPECTED_NO_TERMS;
  return {
    isZh,
    kicker: isZh ? "工作群防坑提醒卡 · 纯本机零上传 · 零隐私泄露" : "TEAM WARNING CARD · ZERO-UPLOAD PDF CHECK · ZERO PII",
    badge: v.badge,
    headline: v.headline,
    sub: v.sub,
    accent: v.accent,
    pillBg: v.pillBg,
    pillBorder: v.pillBorder,
    metrics: isZh
      ? [
          { label: "待脱敏词命中", value: `${report.redacted.found} / ${report.redacted.total}` },
          { label: "可见对照词命中", value: `${report.control.found} / ${report.control.total}` },
          { label: "可提取字符数", value: String(report.totalChars) },
          { label: "页数 · 体积", value: `${report.pageCount}P · ${Math.max(1, Math.round(report.byteSize / 1024))} KB` },
        ]
      : [
          { label: "Redacted Terms Found", value: `${report.redacted.found} / ${report.redacted.total}` },
          { label: "Visible Control Found", value: `${report.control.found} / ${report.control.total}` },
          { label: "Extractable Chars", value: String(report.totalChars) },
          { label: "Pages · File Size", value: `${report.pageCount}P · ${Math.max(1, Math.round(report.byteSize / 1024))} KB` },
        ],
    layersLine: isZh
      ? `注释 ${report.totalAnnotations} · 元数据 ${report.metadataCount} · 附件 ${report.attachmentCount} · %%EOF 修订 ${report.revisionCount ?? 1}`
      : `Annots ${report.totalAnnotations} · Meta ${report.metadataCount} · Attach ${report.attachmentCount} · %%EOF Revs ${report.revisionCount ?? 1}`,
    boundary: isZh
      ? "本回执不含任何文件名或敏感词原文 · 全程浏览器本机内存解析（CSP connect-src 'self'，0 字节上传）· 不含 OCR"
      : "No filenames or search words included · Parsed in local browser RAM (CSP connect-src 'self', 0 bytes uploaded) · No OCR",
    footer: isZh ? "发合同前先断网测一下 · tools.heycue.io/pdf" : "Verify PDFs offline before sharing · tools.heycue.io/pdf",
  };
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapLines(ctx, text, maxWidth, isZh = true) {
  if (!isZh) {
    const words = String(text).trim().split(/\s+/);
    const lines = [];
    let line = "";
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = w;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    return lines;
  }
  const noLeadPunct = new Set(["，", "。", "、", "；", "：", "）", "》", ",", ".", ")", "·"]);
  const chars = Array.from(text);
  const lines = [];
  let line = "";
  for (const ch of chars) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line && !noLeadPunct.has(ch)) {
      lines.push(line.trim());
      line = ch === " " ? "" : ch;
    } else {
      line = test;
    }
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

export function renderReceiptCardToCanvas(canvas, report, lang = "zh") {
  const m = buildReceiptCardModel(report, lang);
  const W = 1080;
  const H = 1350;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  const serif = m.isZh ? '"Songti SC","STSong",Georgia,serif' : 'Georgia,"Times New Roman",serif';
  const sans = m.isZh ? '"PingFang SC",-apple-system,sans-serif' : '-apple-system,"Helvetica Neue",Arial,sans-serif';
  const mono = 'Menlo,ui-monospace,monospace';

  // Obsidian museum gradient background
  const grad = ctx.createRadialGradient(380, 220, 60, 540, 620, 1080);
  grad.addColorStop(0, "#232622");
  grad.addColorStop(1, "#131413");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural border
  ctx.strokeStyle = "#2C2E2A";
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  // Kicker
  ctx.fillStyle = "#AAA497";
  ctx.font = `500 22px ${sans}`;
  ctx.fillText(m.kicker, 96, 134);

  // Status pill
  ctx.font = `600 24px ${sans}`;
  const pillW = Math.min(888, ctx.measureText(m.badge).width + 52);
  drawRoundedRect(ctx, 96, 174, pillW, 56, 28);
  ctx.fillStyle = m.pillBg;
  ctx.fill();
  ctx.strokeStyle = m.pillBorder;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = m.accent;
  ctx.fillText(m.badge, 122, 211);

  // Headline
  ctx.fillStyle = "#F7F4EC";
  ctx.font = `600 ${m.isZh ? 58 : 50}px ${serif}`;
  const hLines = wrapLines(ctx, m.headline, 888, m.isZh);
  let y = 314;
  for (const line of hLines.slice(0, 2)) {
    ctx.fillText(line, 96, y);
    y += m.isZh ? 76 : 66;
  }

  // Subtitle
  ctx.fillStyle = "#C4BEB2";
  ctx.font = `400 28px ${sans}`;
  const sLines = wrapLines(ctx, m.sub, 888, m.isZh);
  y += 14;
  for (const line of sLines.slice(0, 2)) {
    ctx.fillText(line, 96, y);
    y += 42;
  }

  // 2x2 Metrics Grid
  const gridY = 552;
  const cardW = 428;
  const cardH = 168;
  const gap = 32;
  m.metrics.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 96 + col * (cardW + gap);
    const cy = gridY + row * (cardH + gap);
    drawRoundedRect(ctx, x, cy, cardW, cardH, 10);
    ctx.fillStyle = "#191B19";
    ctx.fill();
    ctx.strokeStyle = "#2E312D";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#A39D90";
    ctx.font = `400 23px ${sans}`;
    ctx.fillText(item.label, x + 28, cy + 54);

    ctx.fillStyle = idx === 0 && report.status === "LEAK_FOUND" ? "#E48375" : "#F7F4EC";
    ctx.font = `600 44px ${mono}`;
    ctx.fillText(item.value, x + 28, cy + 122);
  });

  // 4-Layer detail bar
  drawRoundedRect(ctx, 96, 956, 888, 76, 8);
  ctx.fillStyle = "#171817";
  ctx.fill();
  ctx.strokeStyle = "#2E312D";
  ctx.stroke();
  ctx.fillStyle = "#CFC9BE";
  ctx.font = `400 24px ${mono}`;
  ctx.fillText(m.layersLine, 126, 1003);

  // Honest boundary block
  ctx.fillStyle = "#958F83";
  ctx.font = `400 22px ${sans}`;
  const bLines = wrapLines(ctx, m.boundary, 888, m.isZh);
  let by = 1094;
  for (const line of bLines.slice(0, 3)) {
    ctx.fillText(line, 96, by);
    by += 34;
  }

  // Footer rule & brand
  ctx.strokeStyle = "#2C2E2A";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(96, 1218);
  ctx.lineTo(984, 1218);
  ctx.stroke();

  ctx.fillStyle = "#B8B2A6";
  ctx.font = `400 24px ${sans}`;
  ctx.fillText(m.footer, 96, 1268);

  return canvas;
}
