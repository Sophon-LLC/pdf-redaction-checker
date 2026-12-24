/**
 * Pure client-side PDF redaction verification engine (zero upload, no OCR).
 * Inspects 5 real non-OCR PDF layers:
 *   1. Page text streams (getTextContent)
 *   2. Page annotations / form values / link URIs (getAnnotations)
 *   3. Document Info & XMP metadata (getMetadata)
 *   4. Embedded file attachments (getAttachments)
 *   5. Raw PDF bytes (UTF-8 / UTF-16BE) & incremental %%EOF revision count
 *
 * Works identically in browser (with PDF.js ESM build) and Node.js tests.
 */

export function parseTerms(raw) {
  if (!raw) return [];
  const seen = new Set();
  const out = [];
  for (const part of String(raw).split(/[\n,，;；]+/)) {
    const t = part.trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

function normalizeForSearch(text) {
  return String(text || "")
    .normalize("NFKC")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function joinTextItems(items) {
  const parts = [];
  for (const item of items || []) {
    if (typeof item?.str === "string") parts.push(item.str);
    if (item?.hasEOL) parts.push("\n");
  }
  return parts.join("");
}

function findMatchesInText(haystack, term) {
  const normText = normalizeForSearch(haystack);
  const normTerm = normalizeForSearch(term);
  if (!normText || !normTerm) return [];
  const lowerText = normText.toLowerCase();
  const lowerTerm = normTerm.toLowerCase();
  const snippets = [];
  let idx = 0;
  while (idx < lowerText.length) {
    const pos = lowerText.indexOf(lowerTerm, idx);
    if (pos === -1) break;
    const start = Math.max(0, pos - 24);
    const end = Math.min(normText.length, pos + normTerm.length + 24);
    const prefix = start > 0 ? "…" : "";
    const suffix = end < normText.length ? "…" : "";
    snippets.push(`${prefix}${normText.slice(start, end)}${suffix}`);
    idx = pos + lowerTerm.length;
    if (snippets.length >= 3) break;
  }
  if (snippets.length) return snippets;

  // Fallback for letter-spaced / kerned PDF runs (e.g. "S A M P L E" or "示 例 文 档")
  const compactTerm = lowerTerm.replace(/\s+/g, "");
  if ([...compactTerm].length < 2) return [];
  const compactChars = [];
  const origIdx = [];
  for (let i = 0; i < lowerText.length; i++) {
    if (!/\s/.test(lowerText[i])) {
      compactChars.push(lowerText[i]);
      origIdx.push(i);
    }
  }
  const compactHay = compactChars.join("");
  let cIdx = 0;
  while (cIdx < compactHay.length) {
    const pos = compactHay.indexOf(compactTerm, cIdx);
    if (pos === -1) break;
    const origStart = origIdx[pos];
    const origEnd = origIdx[pos + compactTerm.length - 1] + 1;
    const start = Math.max(0, origStart - 20);
    const end = Math.min(normText.length, origEnd + 20);
    const prefix = start > 0 ? "…" : "";
    const suffix = end < normText.length ? "…" : "";
    snippets.push(`${prefix}${normText.slice(start, end)}${suffix}`);
    cIdx = pos + compactTerm.length;
    if (snippets.length >= 3) break;
  }
  return snippets;
}

function collectMetadataEntries(metaResult) {
  const entries = [];
  const info = metaResult?.info || {};
  for (const [key, val] of Object.entries(info)) {
    if (val === null || val === undefined) continue;
    if (typeof val === "object") continue;
    const str = String(val).trim();
    if (str) entries.push({ key, value: str });
  }
  const xmp = metaResult?.metadata?.getAll?.();
  if (xmp && typeof xmp === "object") {
    for (const [key, val] of Object.entries(xmp)) {
      const str = Array.isArray(val) ? val.join(" ") : String(val ?? "").trim();
      if (str && !entries.some((e) => e.key === key && e.value === str)) {
        entries.push({ key: `xmp:${key}`, value: str });
      }
    }
  }
  return entries;
}

function collectAnnotationStrings(annots) {
  const items = [];
  for (const a of annots || []) {
    const candidates = [
      ["contents", a?.contentsObj?.str ?? a?.contents],
      ["fieldValue", Array.isArray(a?.fieldValue) ? a.fieldValue.join(" ") : a?.fieldValue],
      ["title", a?.titleObj?.str ?? a?.title],
      ["url", a?.url || a?.unsafeUrl],
    ];
    for (const [field, val] of candidates) {
      const str = String(val ?? "").trim();
      if (str) items.push({ subtype: a?.subtype || "Annotation", field, value: str });
    }
  }
  return items;
}

function sanitizeRawSnippet(str) {
  return String(str || "")
    .replace(/[\x00-\x1f\x7f-\x9f\ufffd]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function searchUtf16BeBytes(bytes, term) {
  const units = [];
  for (let i = 0; i < term.length; i++) {
    let code = term.charCodeAt(i);
    if (code >= 65 && code <= 90) code += 32; // lowercase ASCII
    units.push(code);
  }
  const patLen = units.length * 2;
  if (units.length < 2 || bytes.length < patLen) return [];

  const snippets = [];
  const decoder = new TextDecoder("utf-16be", { fatal: false });
  const firstHi = units[0] >> 8;
  const firstLo = units[0] & 0xff;
  const limit = bytes.length - patLen;

  for (let i = 0; i <= limit; i++) {
    const b0 = bytes[i];
    let b1 = bytes[i + 1];
    if (b0 === 0 && b1 >= 65 && b1 <= 90) b1 += 32;
    if (b0 !== firstHi || b1 !== firstLo) continue;

    let ok = true;
    for (let u = 1; u < units.length; u++) {
      const hi = bytes[i + u * 2];
      let lo = bytes[i + u * 2 + 1];
      if (hi === 0 && lo >= 65 && lo <= 90) lo += 32;
      if (hi !== (units[u] >> 8) || lo !== (units[u] & 0xff)) {
        ok = false;
        break;
      }
    }
    if (ok) {
      const start = Math.max(0, i - 32);
      const end = Math.min(bytes.length, i + patLen + 32);
      const slice = bytes.subarray(start, end - ((end - start) % 2));
      const clean = sanitizeRawSnippet(decoder.decode(slice));
      if (clean) snippets.push(`${start > 0 ? "…" : ""}${clean}${end < bytes.length ? "…" : ""}`);
      i += patLen - 1;
      if (snippets.length >= 2) break;
    }
  }
  return snippets;
}

function inspectRawPdfBytes(bytes, redactedTerms) {
  const latin1 = new TextDecoder("latin1").decode(bytes);
  const eofMatches = latin1.match(/(?:^|[\r\n])%%EOF(?:\s|$)/g);
  const revisionCount = eofMatches ? eofMatches.length : 0;

  const utf8Raw = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const utf8Lower = utf8Raw.toLowerCase();
  const hitsByTerm = new Map();

  for (const term of redactedTerms) {
    const normTerm = normalizeForSearch(term);
    if ([...normTerm].length < 2) continue;
    const lowerTerm = normTerm.toLowerCase();
    const termHits = [];

    // 1. Raw UTF-8 / ASCII stream & XMP packet scan
    const utf8Snippets = [];
    let idx = 0;
    while (idx < utf8Lower.length) {
      const pos = utf8Lower.indexOf(lowerTerm, idx);
      if (pos === -1) break;
      const start = Math.max(0, pos - 24);
      const end = Math.min(utf8Raw.length, pos + lowerTerm.length + 24);
      const clean = sanitizeRawSnippet(utf8Raw.slice(start, end));
      if (clean) utf8Snippets.push(`${start > 0 ? "…" : ""}${clean}${end < utf8Raw.length ? "…" : ""}`);
      idx = pos + lowerTerm.length;
      if (utf8Snippets.length >= 2) break;
    }
    if (utf8Snippets.length) {
      termHits.push({ encoding: "raw-utf8", snippets: utf8Snippets });
    }

    // 2. Raw UTF-16BE PDF string scan (Info dicts, bookmarks, CJK strings in older revisions)
    const u16Snippets = searchUtf16BeBytes(bytes, normTerm);
    if (u16Snippets.length) {
      termHits.push({ encoding: "raw-utf16be", snippets: u16Snippets });
    }

    if (termHits.length) hitsByTerm.set(term, termHits);
  }

  return {
    revisionCount,
    hasIncrementalUpdates: revisionCount > 1,
    hitsByTerm,
  };
}

export async function analyzePdfBytes(pdfjsLib, bytes, options = {}) {
  const redactedTerms = parseTerms(options.redactedTerms);
  const controlTerms = parseTerms(options.controlTerms);

  const rawBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const originalByteSize = rawBytes.byteLength;
  const rawScan = inspectRawPdfBytes(rawBytes, redactedTerms);
  const data = new Uint8Array(rawBytes);
  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
    isEvalSupported: false,
    ...(options.disableFontFace ? { disableFontFace: true } : {}),
  });
  const pdf = await loadingTask.promise;

  try {
    const pageCount = pdf.numPages;
    const pages = [];
    let totalChars = 0;
    let totalAnnotations = 0;

    for (let p = 1; p <= pageCount; p++) {
      const page = await pdf.getPage(p);
      const textContent = await page.getTextContent();
      const rawText = joinTextItems(textContent.items);
      const text = normalizeForSearch(rawText);
      totalChars += text.length;

      let annots = [];
      try {
        annots = collectAnnotationStrings(await page.getAnnotations());
      } catch {
        annots = [];
      }
      totalAnnotations += annots.length;
      pages.push({ pageNumber: p, charCount: text.length, text, annotations: annots });
    }

    let metadataEntries = [];
    try {
      metadataEntries = collectMetadataEntries(await pdf.getMetadata());
    } catch {
      metadataEntries = [];
    }

    let attachments = [];
    try {
      const rawAtt = await pdf.getAttachments();
      if (rawAtt && typeof rawAtt === "object") {
        attachments = Object.entries(rawAtt).map(([name, info]) => ({
          name: info?.filename || name,
          sizeBytes: info?.content?.length ?? 0,
        }));
      }
    } catch {
      attachments = [];
    }

    const searchAcrossLayers = (terms, includeRawBytes = false) =>
      terms.map((term) => {
        const hits = [];
        for (const page of pages) {
          const textSnippets = findMatchesInText(page.text, term);
          if (textSnippets.length) {
            hits.push({ layer: "text", page: page.pageNumber, snippets: textSnippets });
          }
          for (const an of page.annotations) {
            const aSnippets = findMatchesInText(an.value, term);
            if (aSnippets.length) {
              hits.push({
                layer: "annotation",
                page: page.pageNumber,
                detail: `${an.subtype}.${an.field}`,
                snippets: aSnippets,
              });
            }
          }
        }
        for (const meta of metadataEntries) {
          const mSnippets = findMatchesInText(meta.value, term);
          if (mSnippets.length) {
            hits.push({ layer: "metadata", detail: meta.key, snippets: mSnippets });
          }
        }
        for (const att of attachments) {
          if (findMatchesInText(att.name, term).length) {
            hits.push({ layer: "attachment", detail: att.name, snippets: [att.name] });
          }
        }
        if (includeRawBytes) {
          const rawHits = rawScan.hitsByTerm.get(term) || [];
          for (const rh of rawHits) {
            const detail = rawScan.hasIncrementalUpdates
              ? `${rh.encoding} · ${rawScan.revisionCount} %%EOF`
              : rh.encoding;
            hits.push({ layer: "raw_bytes", detail, snippets: rh.snippets });
          }
        }
        return { term, found: hits.length > 0, hits };
      });

    const redactedResults = searchAcrossLayers(redactedTerms, true);
    const controlResults = searchAcrossLayers(controlTerms, false);

    const redactedFoundCount = redactedResults.filter((r) => r.found).length;
    const controlFoundCount = controlResults.filter((r) => r.found).length;

    let status = "INSPECTED_NO_TERMS";
    if (redactedFoundCount > 0) {
      status = "LEAK_FOUND";
    } else if (totalChars === 0 || (controlTerms.length > 0 && controlFoundCount === 0)) {
      status = "INCONCLUSIVE_NO_TEXT";
    } else if (redactedTerms.length > 0) {
      status = "CLEAN_TEXT_LAYER";
    }

    return {
      status,
      byteSize: originalByteSize,
      pageCount,
      totalChars,
      totalAnnotations,
      metadataCount: metadataEntries.length,
      attachmentCount: attachments.length,
      revisionCount: rawScan.revisionCount,
      hasIncrementalUpdates: rawScan.hasIncrementalUpdates,
      metadataEntries,
      attachments,
      redacted: {
        total: redactedResults.length,
        found: redactedFoundCount,
        results: redactedResults,
      },
      control: {
        total: controlResults.length,
        found: controlFoundCount,
        results: controlResults,
      },
      pages: pages.map((p) => ({
        pageNumber: p.pageNumber,
        charCount: p.charCount,
        annotationCount: p.annotations.length,
        excerpt: p.text.slice(0, 180),
      })),
    };
  } finally {
    if (typeof pdf.destroy === "function") await pdf.destroy();
    else if (typeof loadingTask.destroy === "function") await loadingTask.destroy();
  }
}

/**
 * Generates a PII-free check receipt safe to share with colleagues.
 * Intentionally excludes raw sensitive search terms and matched snippets.
 */
export function formatAnonymizedReceipt(report, lang = "zh") {
  const kb = Math.max(1, Math.round(report.byteSize / 1024));
  const revs = report.revisionCount ?? 1;
  if (lang === "en") {
    const statusLabel = {
      LEAK_FOUND: "HIGH RISK — underlying text still extractable",
      INCONCLUSIVE_NO_TEXT: "INCONCLUSIVE — visible control word not found (0 hits cannot prove safe redaction)",
      CLEAN_TEXT_LAYER: "TEXT LAYER CLEAN — visible control word found; 0 redacted terms across 5 non-OCR layers",
      INSPECTED_NO_TERMS: "INSPECTED — add redacted + visible control words for a full check",
    }[report.status];
    const lines = [
      `PDF Redaction Local Check (0 bytes uploaded · 5 non-OCR layers)`,
      `Verdict: ${statusLabel}`,
      `File: ${report.pageCount} page(s), ${kb} KB | Extractable text: ${report.totalChars} chars | %%EOF revisions: ${revs}`,
      `Redacted terms matched: ${report.redacted.found}/${report.redacted.total} | Visible control matched: ${report.control.found}/${report.control.total}`,
      `Other layers: ${report.totalAnnotations} annotation(s), ${report.metadataCount} metadata field(s), ${report.attachmentCount} attachment(s)`,
    ];
    if (report.hasIncrementalUpdates) {
      lines.push(`Warning: ${revs} incremental %%EOF revisions detected — older compressed streams may still remain in file history.`);
    }
    lines.push(`Note: Client-side 5-layer inspection (no OCR, no orphaned Flate decompression). Verify visible pixels & history before sending.`);
    return lines.join("\n");
  }
  const statusLabel = {
    LEAK_FOUND: "高风险 · 黑框底下或文件字节中仍残留待脱敏文本",
    INCONCLUSIVE_NO_TEXT: "无法证明安全 · 连故意留下的可见对照词都未命中（纯图或无文本层）",
    CLEAN_TEXT_LAYER: "5 层非 OCR 未检出 · 可见对照词已命中，待脱敏词 0 命中",
    INSPECTED_NO_TERMS: "已完成结构扫描 · 建议填入待脱敏词与可见对照词做完整对照",
  }[report.status];
  const lines = [
    `PDF 涂黑泄密本机自检回执（纯浏览器本地运行 · 0 字节上传 · 不含敏感原文）`,
    `结论：${statusLabel}`,
    `文档概况：共 ${report.pageCount} 页 · ${kb} KB · 可提取文本 ${report.totalChars} 字符 · %%EOF 修订 ${revs} 次`,
    `对照结果：待脱敏词命中 ${report.redacted.found}/${report.redacted.total} · 可见对照词命中 ${report.control.found}/${report.control.total}`,
    `隐藏层核查：注释 ${report.totalAnnotations} 项 · 元数据 ${report.metadataCount} 项 · 附件 ${report.attachmentCount} 个`,
  ];
  if (report.hasIncrementalUpdates) {
    lines.push(`增量修订警告：检测到 ${revs} 个 %%EOF 历史修订，旧版本压缩流可能仍残留在文件字节内，建议重新导出单修订纯净副本。`);
  }
  lines.push(`边界说明：本工具核查 5 层非 OCR 数据（正文/注释/元数据/附件/原始字节与修订数），不做 OCR，发前仍建议人工复核图片像素。`);
  return lines.join("\n");
}
