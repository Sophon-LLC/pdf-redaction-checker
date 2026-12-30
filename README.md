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

## 在线版本与 Agent / CI 生态（Sophon LLC MIT 开源）

- **在线零上传安全工具中心（15 语种，`connect-src 'none'`）**：[cueoffice.ai/tools](https://cueoffice.ai/tools) · [PDF 脱敏检测器](https://cueoffice.ai/tools/pdf-redaction-checker) · [OOXML 与 PDF 综合安全检测器](https://cueoffice.ai/tools/ooxml-security-checker)
- **CLI / MCP Server / GitHub Action（`17` 工具、`12` Node+Python 零依赖 CLI 且 9/9 100% SARIF 2.1.0 对齐，MIT `v1.14.5`）**：[Sophon-LLC/sophon-mcp](https://github.com/Sophon-LLC/sophon-mcp)（官方 MCP Registry `io.github.Sophon-LLC/sophon-mcp` · 无状态远程 MCP：`https://mcp.cueoffice.ai/mcp?toolset=core` · Edge `llms.txt`：`https://mcp.cueoffice.ai/llms.txt`）
- **多端 Agent Skills 市场（`16` 个 MIT Skills，Claude Code / Codex / Cursor / Antigravity / Windsurf / OpenClaw，MIT `v1.14.5`）**：[Sophon-LLC/agent-plugins](https://github.com/Sophon-LLC/agent-plugins) · [Google Antigravity 官方插件（13 Skills + `<140 KiB` SEP-1865 UI）](https://github.com/Sophon-LLC/cue-office-antigravity)
- **Cue Office 开发者与安全架构文档**：[cueoffice.ai/docs](https://cueoffice.ai/docs) · [安全架构与 CI/CD 门禁生成器](https://cueoffice.ai/docs/security)
- **同厂桌面语音工作空间（Cue by Sophon）**：[heycue.io](https://heycue.io/) · [Google DeepMind Gemmaverse 案例（2026 年 5 月，早于 OpenAI Skydive 2026 年 12 月发布 7 个月）](https://deepmind.google/models/gemma/gemmaverse/cue-ai/) · [Cue vs OpenAI Skydive](https://heycue.io/vs-openai-skydive)
