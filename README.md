# PDF 涂黑泄密自检工具 · 纯本机零上传（Local PDF Redaction Checker）

![Local PDF Redaction Checker Preview](./og-card.png)

> **Live Zero-Upload Demo (Airplane Mode Safe)**: [tools.heycue.io/en/pdf](https://tools.heycue.io/en/pdf/) (EN) · [tools.heycue.io/pdf](https://tools.heycue.io/pdf/?lang=zh&compare=all) (中文) - 5 non-OCR layers + visible control word + self-hosted PDF.js worker pre-cached in RAM (`CSP connect-src 'self'`, 0 bytes uploaded).
> **English Summary**: Zero-upload in-browser PDF redaction verifier checking 5 non-OCR layers (text streams with NFKC normalization, annotations/forms, Info/XMP metadata, attachment names, and raw UTF-8/UTF-16BE/PDF hex `<FEFF...>` bytes + `%%EOF` revisions) alongside a visible control word so image-only PDFs return `INCONCLUSIVE_NO_TEXT` instead of a false safe stamp.

- **定位**：100% 浏览器端本地运行的开源免费 PDF 脱敏自检工具（支持 **中文 / EN** 一键切换），内置 **1080×1350 零隐私 PNG 脱敏回执图** 导出（绝不显示文件名与敏感词原文）。
- **核心差异化（5 层非 OCR + 防盲区对照）**：不只搜你涂黑的敏感词，同时强制核验一个**你故意留下的可见对照词**（如 `SAMPLE`）。5 层同时扫描正文文本流（含 NFKC 归一与插空格兜底）、注释与表单域、Info/XMP 元数据、内嵌附件名，以及原始 PDF 字节（UTF-8 / UTF-16BE / PDF 十六进制 `<FEFF...>` 编码串）与 `%%EOF` 增量修订次数。遇到纯图像/无文本层 PDF 时，如果连可见词都搜不到，工具直接提示「无法证明安全」，避免把假阴性当成已脱敏干净。
- **隐私硬保证**：`Content-Security-Policy` 锁死 `connect-src 'self'`，且全部 PDF 解析脚本（`vendor/pdf.min.mjs` + `vendor/pdf.worker.min.mjs`）随静态包自托管，零第三方 CDN、零追踪脚本、用户拖入的 PDF 全程仅留在浏览器内存里（0 字节上传）。

## 本地预览与测试

```bash
# 运行自动化真实 PDF 测试与真实 Chrome HTTP-CSP 端到端测试
npm install
node --test test.mjs
npm run build
node e2e-csp.mjs

# 启动本地静态预览
python3 -m http.server 8787
# 打开 http://localhost:8787/
```

## 上线部署（零后端 · 10 秒生成纯净 `dist/`）

```bash
# 生成不含 node_modules 的纯净部署目录 dist/（自带 Cloudflare Pages _headers 硬锁零外连 CSP）
# 强烈建议传入 --origin，自动把 og:image / twitter:image / canonical 写成绝对 HTTPS 地址，确保 X / 微信 / LinkedIn 卡片正常抓取
node build-dist.mjs --origin https://pdf-redaction-check.pages.dev

# 方案 A：Cloudflare Pages 直接发布
npx wrangler pages deploy dist --project-name pdf-redaction-check

# 方案 B：挂到 cueoffice.ai/tools/pdf-redaction-checker（把 --origin 换成完整子路径）
node build-dist.mjs --origin https://cueoffice.ai/tools/pdf-redaction-checker
```

## Local Trust Suite (5 Zero-Upload MIT Tools)

All five standalone tools run locally with zero cloud uploads (browser tools enforce strict HTTP + meta CSP and work offline in Airplane Mode):

| Tool | What It Checks Locally | Live Demo / Repo |
| :--- | :--- | :--- |
| **PDF 5-Layer Redaction Checker** | Text streams, annotations, metadata, attachments, raw bytes + `%%EOF` revisions & control word | [Live Demo](https://tools.heycue.io/en/pdf/) · [Repo](https://github.com/Sophon-LLC/pdf-redaction-checker) |
| **AI Meeting Notes Guard** | Flags tentative hedges & missing owner/date, auto-demotes to 3 buckets without dropping prose | [Live Demo](https://tools.heycue.io/en/meeting/) · [Repo](https://github.com/Sophon-LLC/meeting-notes-protocol) |
| **Invisible Unicode X-Ray** | Zero-width (`U+200B`), bidi overrides (`U+202E`), Unicode Tags (`U+E0020-E007E`); keeps Emoji ZWJ | [Live Demo](https://tools.heycue.io/en/unicode/) · [Repo](https://github.com/Sophon-LLC/unicode-invisible-scanner) |
| **Mac App Trust Check** | 5 read-only macOS checks (`spctl`, `codesign --entitlements`, App Sandbox, `Info.plist`) | [Repo](https://github.com/Sophon-LLC/mac-app-trust-check) |
| **Two Green Branches -> Broken Main** | Minimal zero-dep Git + Node repro: 2 green PRs, 0 conflicts, runtime `TypeError` on merge | [Repo](https://github.com/Sophon-LLC/two-green-branches-broken-main) |

Unified browser suite: [tools.heycue.io](https://tools.heycue.io/?lang=en)

## 在线版本与 Agent / CI 生态（Sophon LLC MIT 开源）

- **在线零上传安全工具中心（15 语种，`connect-src 'none'`）**：[cueoffice.ai/tools](https://cueoffice.ai/tools) · [PDF 脱敏检测器](https://cueoffice.ai/tools/pdf-redaction-checker) · [OOXML 与 PDF 综合安全检测器](https://cueoffice.ai/tools/ooxml-security-checker)
- **CLI / MCP Server / GitHub Action（`17` 工具、`12` Node+Python 零依赖 CLI 且 8/8 100% SARIF 2.1.0 对齐，MIT `v1.14.2`）**：[Sophon-LLC/sophon-mcp](https://github.com/Sophon-LLC/sophon-mcp)（官方 MCP Registry `io.github.Sophon-LLC/sophon-mcp` · 无状态远程 MCP：`https://mcp.cueoffice.ai/mcp?toolset=core` · Edge `llms.txt`：`https://mcp.cueoffice.ai/llms.txt`）
- **多端 Agent Skills 市场（`16` 个 MIT Skills，Claude Code / Codex / Cursor / Antigravity / Windsurf / OpenClaw，MIT `v1.14.2`）**：[Sophon-LLC/agent-plugins](https://github.com/Sophon-LLC/agent-plugins) · [Google Antigravity 官方插件（13 Skills + 114 KB SEP-1865 UI）](https://github.com/Sophon-LLC/cue-office-antigravity)
- **Cue Office 开发者与安全架构文档**：[cueoffice.ai/docs](https://cueoffice.ai/docs) · [安全架构与 CI/CD 门禁生成器](https://cueoffice.ai/docs/security)
