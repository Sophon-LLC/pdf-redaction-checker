# Local PDF Redaction Checker (Zero-Upload, 5 Non-OCR Layers)

![Local PDF Redaction Checker Preview](./og-card.png)

> **Live Zero-Upload Checkers**: 15-locale production checker at [cueoffice.ai/tools/pdf-redaction-checker](https://cueoffice.ai/tools/pdf-redaction-checker) · Standalone airplane-mode mirror at [tools.heycue.io/pdf](https://tools.heycue.io/pdf/?compare=all) (EN default · [中文](https://tools.heycue.io/pdf/?lang=zh&compare=all)) — 5 non-OCR layers + visible control word + self-hosted PDF.js worker pre-cached in RAM (`CSP connect-src 'self'`, 0 bytes uploaded).

- **100% In-Browser Privacy**: Runs strictly in local browser RAM with dual HTTP + `<meta>` `Content-Security-Policy: connect-src 'self'` and self-hosted PDF.js (`vendor/pdf.min.mjs` + `vendor/pdf.worker.min.mjs`). Turn on Airplane Mode after page load and drop any PDF to verify zero outbound network requests.
- **5 Non-OCR Layers + Visible Control Word**: Scans page text streams (with NFKC normalization), annotations/forms, Info/XMP metadata, embedded attachment names, and raw uncompressed PDF bytes (UTF-8 / UTF-16BE / PDF hex `<FEFF...>`) plus `%%EOF` incremental revision counts. Always checks a visible control word (like `SAMPLE`) alongside redacted terms so image-only PDFs return `INCONCLUSIVE_NO_TEXT` instead of a false "safe" pass.
- **Zero-PII Team Warning Card Export**: Generates an anonymized 1080×1350 PNG diagnostic card locally via `<canvas>` (never includes filenames, search terms, or matched snippets).
- **Bilingual UI**: Defaults to US English with instant `EN / 中文` switching and pure-English + CJK synthetic zero-PII test fixtures.

## Local Preview & Verification

```bash
# Run 15 real PDF unit tests + strict Chrome HTTP-CSP & Airplane-Mode E2E
npm install
node --test test.mjs
npm run build
node e2e-csp.mjs

# Local static preview
python3 -m http.server 8787
# Open http://localhost:8787/
```

## Zero-Backend Static Deploy (`dist/`)

```bash
# Build self-contained dist/ (zero node_modules + Cloudflare Pages _headers CSP)
node build-dist.mjs --origin https://tools.heycue.io/pdf

# Deploy directly to Cloudflare Pages
npx wrangler pages deploy dist --project-name pdf-redaction-check
```

## Local Trust Suite (5 Zero-Upload MIT Tools)

All five standalone tools run locally with zero cloud uploads (browser tools enforce strict HTTP + meta CSP and work offline in Airplane Mode):

| Tool | What It Checks Locally | Live Demo / Repo |
| :--- | :--- | :--- |
| **PDF 5-Layer Redaction Checker** | Text streams, annotations, metadata, attachments, raw bytes + `%%EOF` revisions & control word | [Live Demo](https://tools.heycue.io/pdf/?compare=all) · [Repo](https://github.com/Sophon-LLC/pdf-redaction-checker) |
| **AI Meeting Notes Guard** | Flags tentative hedges & missing owner/date, auto-demotes to 3 buckets without dropping prose | [Live Demo](https://tools.heycue.io/meeting/?demo=slippery) · [Repo](https://github.com/Sophon-LLC/meeting-notes-protocol) |
| **Invisible Unicode X-Ray** | Zero-width (`U+200B`), bidi overrides (`U+202E`), Unicode Tags (`U+E0020-E007E`); keeps Emoji ZWJ | [Live Demo](https://tools.heycue.io/unicode/?demo=all) · [Repo](https://github.com/Sophon-LLC/unicode-invisible-scanner) |
| **Mac App Trust Check** | 5 read-only macOS checks (`spctl`, `codesign --entitlements`, App Sandbox, `Info.plist`) | [Repo](https://github.com/Sophon-LLC/mac-app-trust-check) |
| **Two Green Branches -> Broken Main** | Minimal zero-dep Git + Node repro: 2 green PRs, 0 conflicts, runtime `TypeError` on merge | [Repo](https://github.com/Sophon-LLC/two-green-branches-broken-main) |

Unified browser suite: [tools.heycue.io](https://tools.heycue.io/) · Built by [Cue](https://heycue.io/)

## CLI, CI & MCP Integration (MIT)

- **Offline CLI, GitHub Action & MCP Server (`sophon-mcp`)**: Run deterministic PDF redaction and OOXML leak checks in pull requests, `pre-commit` hooks, or local MCP clients via [Sophon-LLC/sophon-mcp](https://github.com/Sophon-LLC/sophon-mcp) (OASIS SARIF 2.1.0 output).
- **25-Fixture Synthetic Diagnostic Corpus**: [Sophon-LLC/office-pdf-local-fidelity-benchmark](https://github.com/Sophon-LLC/office-pdf-local-fidelity-benchmark).
- **Maintainer**: Maintained by [Sophon LLC](https://sophoninc.com/) under the MIT License. Also available in the [Cue Office Tools Hub](https://cueoffice.ai/tools/pdf-redaction-checker).
