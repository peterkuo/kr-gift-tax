import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { startStaticServer, runSmokeGates } from './smoke-gates.mjs';
import { fileURLToPath } from 'node:url';
// CI installs its own Chromium. Keep local Chrome discovery and explicit overrides.
const ciChrome = process.platform === 'linux' && process.env.GITHUB_ACTIONS === 'true'
  ? (await import('playwright')).chromium.executablePath() : null;

class Cdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws = null;
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? rej(Error(msg.error.message)) : res(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params || {});
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws?.close(); } catch {} }
}

async function launchCdp(executable) {
  const userDataDir = mkdtempSync(join(tmpdir(), 'kr-gift-smoke-'));
  const portFile = join(userDataDir, 'DevToolsActivePort');
  const proc = spawn(executable, [
    '--headless=new', ...(ciChrome ? ['--no-sandbox'] : []), '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-features=msEdgeStartupBoost',
    '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`, 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });

  const wsUrl = await new Promise((res, rej) => {
    let settled = false;
    const t = setTimeout(() => { if (!settled) { settled = true; rej(Error('CDP timeout')); } }, 15_000);
    const timer = setInterval(() => {
      if (!existsSync(portFile)) return;
      try {
        const lines = readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
        const p = Number(lines[0]);
        if (p > 0 && lines[1] && !settled) {
          settled = true; clearTimeout(t); clearInterval(timer);
          res(`ws://127.0.0.1:${p}${lines[1]}`);
        }
      } catch {}
    }, 80);
  });
  const baseHttp = wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/.*$/, '');
  let target = null;
  for (let i = 0; i < 30; i++) {
    try {
      const list = await (await fetch(baseHttp + '/json/list')).json();
      target = list.find(t => t.type === 'page') || list[0];
      if (target?.webSocketDebuggerUrl) break;
    } catch {}
    await new Promise(r => setTimeout(r, 80));
  }
  const client = new Cdp(target.webSocketDebuggerUrl);
  await client.connect();
  return {
    client,
    async dispose() {
      try { await client.send('Browser.close'); } catch {}
      client.close();
      try { proc.kill(); } catch {}
      await new Promise(r => setTimeout(r, 300));
      try { rmSync(userDataDir, { recursive: true, force: true, maxRetries: 3 }); } catch {}
    }
  };
}

async function evalJs(client, expr) {
  const res = await client.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (res?.exceptionDetails) throw Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
  return res?.result?.value;
}

const executable = process.env.WEBAPP_BROWSER || ciChrome || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
if (!executable) throw Error('No Chrome/Chromium binary found.');

const appDir = fileURLToPath(new URL('../', import.meta.url));
const srv = await startStaticServer(appDir);
const browser = await launchCdp(executable);

try {
  // 1. Run standard 5 stability gates
  const gates = await runSmokeGates(browser.client, srv.url);
  assert.equal(gates.ok, true, 'Stability smoke failed: ' + JSON.stringify(gates));

  // 2. Domain E2E flow: Sample -> Uncheck marriage/birth -> Clear -> Undo -> Switch to Korean -> Mobile hit-test -> Offline file://
  await browser.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await browser.client.send('Page.navigate', { url: srv.url });
  await new Promise(r => setTimeout(r, 400));

  const flow = await evalJs(browser.client, `(() => {
    const out = {};
    document.getElementById('sampleBtn').click();
    out.sampleTax = document.getElementById('taxOut').textContent;
    document.getElementById('marriageBirthToggle').click();
    out.noMbTax = document.getElementById('taxOut').textContent;
    document.getElementById('reset').click();
    out.afterReset = document.getElementById('taxOut').textContent;
    out.toastOpen = document.getElementById('toast').matches(':popover-open') || document.getElementById('toast').classList.contains('show');
    document.getElementById('undoReset').click();
    out.afterUndo = document.getElementById('taxOut').textContent;
    document.getElementById('help').click();
    const sel = document.getElementById('language');
    sel.value = 'ko';
    sel.dispatchEvent(new Event('change'));
    out.koLang = document.documentElement.lang;
    out.koTax = document.getElementById('taxOut').textContent;
    document.getElementById('close').click();
    return out;
  })()`);

  assert.equal(flow.sampleTax, '₩0');
  assert.equal(flow.noMbTax, '₩9,700,000');
  assert.equal(flow.afterReset, '₩0');
  assert.equal(flow.toastOpen, true);
  assert.equal(flow.afterUndo, '₩9,700,000');
  assert.equal(flow.koLang, 'ko');
  assert.equal(flow.koTax, '970만원');

  // 3. Mobile 390x844 elementFromPoint hit-test & touch target check
  await browser.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await new Promise(r => setTimeout(r, 200));
  const mobileIssues = await evalJs(browser.client, `(() => {
    const errs = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) {
      errs.push('mobile overflow: ' + document.documentElement.scrollWidth);
    }
    for (const el of document.querySelectorAll('button, select, input')) {
      if (el.disabled || el.closest('dialog:not([open])') || el.closest('#toast:not(:popover-open)')) continue;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      const r0 = el.getBoundingClientRect();
      if (!r0.width || !r0.height) continue;
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || (hit !== el && !el.contains(hit) && !hit.contains(el))) errs.push('occluded #' + el.id);
      if (el.tagName === 'BUTTON' && (r.width < 36 || r.height < 36)) errs.push('tiny #' + el.id);
    }
    return errs;
  })()`);
  assert.deepEqual(mobileIssues, [], 'Mobile layout issues: ' + mobileIssues.join('; '));

  // 4. file:// offline.html verification
  const offlineUrl = pathToFileURL(join(appDir, 'offline.html')).href;
  await browser.client.send('Page.navigate', { url: offlineUrl });
  await new Promise(r => setTimeout(r, 400));
  const offTax = await evalJs(browser.client, `(() => {
    document.getElementById('sampleBtn').click();
    return document.getElementById('taxOut').textContent;
  })()`);
  assert.ok(offTax === '₩0' || offTax === '0원', 'Unexpected offline tax: ' + offTax);

  console.log('PASS app-smoke: 5/5 stability gates + E2E flow + mobile 390x844 hit-test + file://offline ok');
} finally {
  await browser.dispose();
  await srv.close();
}
