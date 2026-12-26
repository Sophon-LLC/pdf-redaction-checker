#!/usr/bin/env node
/**
 * Real Chrome Headless E2E verification for `pdf-redaction-checker/dist/`
 * serving the EXACT HTTP headers parsed from `dist/_headers` (including strict
 * Cloudflare Pages Content-Security-Policy).
 *
 * Verifies:
 *   1. Zero external-origin network requests (strictly 127.0.0.1 only)
 *   2. Zero uncaught JS exceptions & zero CSP violation reports
 *   3. Sample 01 -> LEAK_FOUND (3/3 redacted, 1/1 visible SAMPLE) + rendered preview canvas
 *   4. EN toggle -> HIGH RISK + Save Zero-PII Receipt PNG succeeds cleanly under CSP
 *   5. Compare All 3 Samples -> 3-row matrix (LEAKED / LEAKED / BLIND SPOT)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, "dist");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function parseCloudflareHeaders(filePath) {
  const out = {};
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\s+([A-Za-z0-9-]+):\s*(.+)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

function createCdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const listeners = new Map();
    ws.addEventListener("open", () => {
      resolve({
        send(method, params = {}) {
          const reqId = ++id;
          return new Promise((res, rej) => {
            pending.set(reqId, { res, rej });
            ws.send(JSON.stringify({ id: reqId, method, params }));
          });
        },
        on(method, fn) {
          if (!listeners.has(method)) listeners.set(method, []);
          listeners.get(method).push(fn);
        },
        close() {
          try { ws.close(); } catch {}
        },
      });
    });
    ws.addEventListener("error", reject);
    ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
        else res(msg.result);
      } else if (msg.method && listeners.has(msg.method)) {
        for (const fn of listeners.get(msg.method)) fn(msg.params);
      }
    });
  });
}

async function waitForWsUrl(chromeProc, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for Chrome DevTools WS URL")), timeoutMs);
    let buf = "";
    const onData = (chunk) => {
      buf += chunk.toString("utf8");
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        chromeProc.stderr.off("data", onData);
        resolve(m[1]);
      }
    };
    chromeProc.stderr.on("data", onData);
    chromeProc.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early with code ${code}: ${buf.slice(-300)}`));
    });
  });
}

async function waitUntil(cdp, jsExpr, timeoutMs = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const r = await cdp.send("Runtime.evaluate", { expression: jsExpr, returnByValue: true });
    if (r?.result?.value) return r.result.value;
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timed out waiting for browser condition: ${jsExpr}`);
}

export async function runCspBrowserE2E() {
  assert.ok(fs.existsSync(CHROME), `Chrome not found at ${CHROME}`);
  const cfHeaders = parseCloudflareHeaders(path.join(DIST, "_headers"));
  assert.ok(cfHeaders["Content-Security-Policy"], "Missing CSP header in dist/_headers");

  const mime = {
    ".html": "text/html; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".pdf": "application/pdf",
    ".png": "image/png",
  };

  const server = http.createServer((req, res) => {
    const urlPath = new URL(req.url, "http://127.0.0.1").pathname;
    const rel = urlPath === "/" ? "index.html" : urlPath.slice(1);
    const full = path.join(DIST, rel);
    if (!fs.existsSync(full) || !full.startsWith(DIST)) {
      res.writeHead(404, cfHeaders);
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      ...cfHeaders,
      "Content-Type": mime[path.extname(full)] || "application/octet-stream",
    });
    fs.createReadStream(full).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "pdf-csp-e2e-"));
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${profileDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  let cdp;
  try {
    const browserWs = await waitForWsUrl(chrome);
    const debugPort = new URL(browserWs).port;
    const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    assert.ok(pageTarget, "No page target found in headless Chrome");

    cdp = await createCdpClient(pageTarget.webSocketDebuggerUrl);
    const externalRequests = [];
    const pageErrors = [];
    const cspErrors = [];

    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    await cdp.send("Log.enable");

    cdp.on("Network.requestWillBeSent", (p) => {
      const url = p.request?.url || "";
      if (/^https?:\/\//i.test(url) && !url.startsWith(origin)) {
        externalRequests.push(url);
      }
    });
    cdp.on("Runtime.exceptionThrown", (p) => {
      pageErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || "Runtime exception");
    });
    cdp.on("Log.entryAdded", (p) => {
      const txt = p.entry?.text || "";
      if (/Content Security Policy|CSP|Permissions-Policy/i.test(txt)) cspErrors.push(txt);
    });

    // 1. Navigate to dist/ served with exact Cloudflare _headers and wait for ES module bootstrap
    await cdp.send("Page.navigate", { url: `${origin}/` });
    await waitUntil(cdp, `document.documentElement.dataset.appReady === "1"`);

    // 2. Click Sample 01 -> verify LEAK_FOUND + metrics + preview canvas
    await cdp.send("Runtime.evaluate", {
      expression: `document.querySelector('[data-sample="01-fake-blackbox.pdf"]').click()`,
    });
    await waitUntil(
      cdp,
      `Boolean(document.querySelector('.verdict.LEAK_FOUND') && document.getElementById('pdf-preview').width > 100)`
    );
    const zhMetrics = await cdp.send("Runtime.evaluate", {
      expression: `Array.from(document.querySelectorAll('.metric strong')).map(e => e.textContent).join('|')`,
      returnByValue: true,
    });
    assert.match(zhMetrics.result.value, /^3 \/ 3\|1 \/ 1\|/);

    // 3. Switch to EN -> verify HIGH RISK + test Save Receipt PNG under strict CSP
    await cdp.send("Runtime.evaluate", { expression: `document.getElementById('btn-en').click()` });
    await waitUntil(cdp, `/HIGH RISK/.test(document.querySelector('.verdict-title')?.textContent || '')`);
    await cdp.send("Runtime.evaluate", { expression: `document.getElementById('save-png-btn').click()` });
    await waitUntil(cdp, `/Receipt PNG downloaded/.test(document.getElementById('save-png-btn')?.textContent || '')`);

    // 4. Click Compare All 3 Samples -> verify 3-row proof table + copy button + row drill-down
    await cdp.send("Runtime.evaluate", { expression: `document.getElementById('compare-all-btn').click()` });
    const rowSummary = await waitUntil(
      cdp,
      `(() => {
        const rows = Array.from(document.querySelectorAll('.compare-table tbody tr'));
        if (rows.length !== 3) return false;
        return rows.map(r => Array.from(r.querySelectorAll('td')).map(td => td.textContent.trim()).join(',')).join(' ; ');
      })()`
    );
    assert.match(rowSummary, /01-fake-blackbox\.pdf.*3\/3,1\/1,LEAKED/);
    assert.match(rowSummary, /02-vector-rewritten\.pdf.*3\/3,1\/1,LEAKED/);
    assert.match(rowSummary, /03-raster-redacted\.pdf.*0\/3,0\/1,BLIND SPOT/);
    const hasCompareCopy = await cdp.send("Runtime.evaluate", {
      expression: `Boolean(document.getElementById('copy-compare-btn'))`,
      returnByValue: true,
    });
    assert.equal(hasCompareCopy.result.value, true, "Expected Copy 3-Sample Proof button in compare mode");

    // 5. Drill down from Compare table into Sample 02 -> verify LEAK_FOUND + rendered canvas
    await cdp.send("Runtime.evaluate", {
      expression: `document.querySelector('[data-inspect-sample="02-vector-rewritten.pdf"]').click()`,
    });
    await waitUntil(
      cdp,
      `Boolean(document.querySelector('.verdict.LEAK_FOUND') && document.getElementById('file-pill').textContent.includes('02-vector-rewritten.pdf') && document.getElementById('pdf-preview').width > 100)`
    );

    // 6. True Airplane-Mode test: fresh bare load (zero clicks), wait for worker Blob pre-cache,
    //    switch browser to OFFLINE (emulateNetworkConditions offline:true), upload real PDF via DOM!
    await cdp.send("Page.navigate", { url: `${origin}/?lang=en` });
    await waitUntil(cdp, `document.documentElement.dataset.appReady === "1" && document.documentElement.dataset.workerCached === "1"`);
    await cdp.send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await cdp.send("Runtime.evaluate", {
      expression: `document.getElementById('redacted-input').value = 'Alex Rivera\\ndemo@example.invalid\\nDEMO-2026-0042'; document.getElementById('control-input').value = 'SAMPLE';`,
    });
    await cdp.send("DOM.enable");
    const doc = await cdp.send("DOM.getDocument", { depth: 1 });
    const fileNode = await cdp.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#file-input" });
    await cdp.send("DOM.setFileInputFiles", {
      nodeId: fileNode.nodeId,
      files: [path.join(DIST, "samples/01-fake-blackbox.pdf")],
    });
    await waitUntil(
      cdp,
      `Boolean(document.querySelector('.verdict.LEAK_FOUND') && document.getElementById('pdf-preview').width > 100)`
    );
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    assert.deepEqual(externalRequests, [], `External requests leaked: ${externalRequests.join(", ")}`);
    assert.deepEqual(pageErrors, [], `Uncaught browser errors: ${pageErrors.join(" | ")}`);
    assert.deepEqual(cspErrors, [], `CSP violations detected: ${cspErrors.join(" | ")}`);
    return { externalRequests: 0, pageErrors: 0, cspErrors: 0, rowSummary };
  } finally {
    cdp?.close();
    try { chrome.kill("SIGKILL"); } catch {}
    await new Promise((r) => {
      if (chrome.exitCode !== null) return r();
      const t = setTimeout(r, 800);
      chrome.once("exit", () => { clearTimeout(t); r(); });
    });
    server.closeAllConnections?.();
    server.close();
    try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } catch {}
  }
}

if (path.resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  const res = await runCspBrowserE2E();
  console.log(`E2E_CSP_CHROME_PASS: 0 external hosts, 0 JS errors, 0 CSP violations (${res.rowSummary})`);
}
