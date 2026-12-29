// Standalone copy of the webapp-kit static server and stability gates for isolated CI.
import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { extname, relative, resolve, sep } from 'node:path';
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.data': 'application/octet-stream',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

export const DEFAULT_VIEWPORTS = Object.freeze([
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile-portrait', width: 390, height: 844 },
  { name: 'mobile-landscape', width: 844, height: 390 }
]);


export function startStaticServer(appDir) {
  const root = resolve(appDir);
  const server = createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    let pathname;
    try { pathname = decodeURIComponent(reqUrl.pathname); } catch {
      res.writeHead(400).end('Bad Request');
      return;
    }
    if (pathname.endsWith('/')) pathname += 'index.html';
    const rel = pathname.replace(/^\/+/, '');
    if (!rel || rel.split('/').some(seg => seg.startsWith('.') || seg === '..')) {
      res.writeHead(404).end('Not Found');
      return;
    }
    const full = resolve(root, rel);
    const check = relative(root, full);
    if (!check || check.startsWith('..') || check.includes('..' + sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    try {
      const st = statSync(full);
      if (!st.isFile()) { res.writeHead(404).end('Not Found'); return; }
      const ext = extname(full).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      res.end(readFileSync(full));
    } catch {
      res.writeHead(404).end('Not Found');
    }
  });
  return new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      res({
        server,
        url: `http://127.0.0.1:${addr.port}/`,
        close: () => new Promise(r => server.close(() => r()))
      });
    });
  });
}


export async function evalValue(client, expression) {
  const res = await client.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true
  });
  if (res?.exceptionDetails) {
    throw Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Evaluation failed');
  }
  return res?.result?.value;
}

export async function waitForLoad(client, url, timeoutMs = 15_000) {
  let loaded = false;
  const onLoad = () => { loaded = true; };
  client.on('Page.loadEventFired', onLoad);
  await client.send('Page.navigate', { url });
  const deadline = Date.now() + timeoutMs;
  while (!loaded && Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 50));
  }
  // Brief settle for deferred scripts and initial render
  await new Promise(r => setTimeout(r, 350));
}

export async function runSmokeGates(client, url, options = {}) {
  const viewports = options.viewports || DEFAULT_VIEWPORTS;
  const scoped=options.scoped===true;
  const metrics=vp=>({width:vp.width,height:vp.height,deviceScaleFactor:vp.dpr??1,mobile:vp.mobile??(vp.width<900)});
  const mainVp=scoped?viewports[0]:DEFAULT_VIEWPORTS[0];
  const origin = new URL(url).origin;
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];

  client.on('Runtime.consoleAPICalled', p => {
    if (p.type === 'error') {
      const text = (p.args || []).map(a => a.value ?? a.description ?? '').join(' ').trim();
      if (text) consoleErrors.push(text);
    }
  });
  client.on('Runtime.exceptionThrown', p => {
    const desc = p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'Uncaught exception';
    pageErrors.push(desc);
  });
  client.on('Network.responseReceived', p => {
    const resUrl = p.response?.url || '';
    const status = p.response?.status || 0;
    if (status >= 400 && resUrl.startsWith(origin)) {
      httpErrors.push(`HTTP ${status} ${resUrl}`);
    }
  });
  client.on('Page.javascriptDialogOpening', () => {
    client.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
  });

  await client.send('Page.enable');
  await client.send('Runtime.enable');
  await client.send('Network.enable');

  const gates = [];
  const clearErrors = () => { consoleErrors.length = 0; pageErrors.length = 0; httpErrors.length = 0; };

  // Gate 1: Clean load (0 console/page/404)
  clearErrors();
  await client.send('Emulation.setDeviceMetricsOverride', metrics(mainVp));
  await waitForLoad(client, url);
  const initialSummary = await evalValue(client, `(() => ({
    textLen: (document.body?.innerText || '').trim().length,
    children: document.body?.children.length || 0,
    keys: Object.keys(localStorage)
  }))()`);
  const g1Issues = [
    ...consoleErrors.map(e => 'console.error: ' + e),
    ...pageErrors.map(e => 'pageerror: ' + e),
    ...httpErrors
  ];
  if (!initialSummary || (!initialSummary.textLen && !initialSummary.children)) {
    g1Issues.push('Blank initial render');
  }
  gates.push({ gate: 'clean-load', ok: g1Issues.length === 0, issues: g1Issues });

  // Gate 2: Corrupt localStorage JSON self-heal (no white screen, no uncaught crash)
  clearErrors();
  const keysToCorrupt = [...new Set([...(initialSummary?.keys || []), '__smoke_corrupt_json'])];
  const poisonScript = `try { const ks = ${JSON.stringify(keysToCorrupt)}; for (const k of ks) localStorage.setItem(k, '{bad-json'); } catch {}`;
  const scriptReg = await client.send('Page.addScriptToEvaluateOnNewDocument', { source: poisonScript });
  await waitForLoad(client, url);
  if (scriptReg?.identifier) {
    await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptReg.identifier }).catch(() => {});
  }
  const healCheck = await evalValue(client, `(() => ({
    textLen: (document.body?.innerText || '').trim().length,
    children: document.body?.children.length || 0
  }))()`);
  await evalValue(client, `try { localStorage.clear(); } catch {}`);
  const g2Issues = [...pageErrors.map(e => 'pageerror: ' + e)];
  if (!healCheck || (!healCheck.textLen && !healCheck.children)) {
    g2Issues.push('White screen after corrupt localStorage injection');
  }
  gates.push({ gate: 'corrupt-storage', ok: g2Issues.length === 0, issues: g2Issues });

  // Gate 3: Three viewports zero horizontal overflow + mobile viewport stretch + visible/hidden internal overflow (R129/R157/R160)
  // Plus R152 mobile single-line <input> abnormal height warning (>96px).
  clearErrors();
  const g3Issues = [];
  const g3Warnings = [];
  for (const vp of viewports) {
    // R160: Isolate storage between viewport scenes (prevents desktop fit-to-view state polluting mobile).
    if (options.isolateViewports !== false) {
      await client.send('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage,session_storage,indexeddb' }).catch(() => {});
      await evalValue(client, `try { localStorage.clear(); sessionStorage.clear(); } catch {}`).catch(() => {});
    }
    await client.send('Emulation.setDeviceMetricsOverride', metrics(vp));
    await waitForLoad(client, url);
    await new Promise(r => setTimeout(r, 120));
    const metric = await evalValue(client, `(() => {
      const clipped = [];
      const overflowed = [];
      const tallInputs = [];
      const candidates = document.querySelectorAll('main section, main article, main form, main fieldset, .card, .panel, .result-card, .inputs-panel');
      for (const el of candidates) {
        if (!el || el.hidden || el.closest('dialog')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 80 || r.height < 24) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') continue;
        if (el.clientWidth < 40) continue;
        if (el.scrollWidth > el.clientWidth + 2) {
          const id = el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/)[0] : '');
          const label = id + ' (' + Math.round(el.scrollWidth) + '>' + Math.round(el.clientWidth) + ')';
          if (cs.overflowX === 'hidden' || cs.overflowX === 'clip') {
            if (clipped.length < 8) clipped.push(label);
          } else if (overflowed.length < 8) {
            overflowed.push(label);
          }
        }
      }
      if (${vp.width} <= 560) {
        const inputs = document.querySelectorAll('input');
        for (const inp of inputs) {
          const t = (inp.getAttribute('type') || 'text').toLowerCase();
          if (!['text', 'search', 'email', 'url', 'tel', 'number'].includes(t)) continue;
          if (inp.hidden || inp.closest('dialog')) continue;
          const cs = getComputedStyle(inp);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const r = inp.getBoundingClientRect();
          if (r.height > 96) {
            const id = inp.id ? '#' + inp.id : 'input[type=' + t + ']';
            tallInputs.push(id + ' (' + Math.round(r.height) + 'px)');
            if (tallInputs.length >= 6) break;
          }
        }
      }
      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        innerWidth: window.innerWidth,
        clipped,
        overflowed,
        tallInputs
      };
    })()`);
    if (metric) {
      // R157: Compare scrollWidth against target viewport width clamped by clientWidth, NOT stretched window.innerWidth.
      const effectiveWidth = Math.min(vp.width, metric.clientWidth || vp.width);
      if (metric.scrollWidth > effectiveWidth + 1) {
        g3Issues.push(`${vp.name} (${vp.width}x${vp.height}) overflow: scrollWidth=${metric.scrollWidth} > viewport=${effectiveWidth} (innerWidth=${metric.innerWidth})`);
      } else if (metric.innerWidth > vp.width + 1) {
        g3Issues.push(`${vp.name} (${vp.width}x${vp.height}) viewport-stretched: innerWidth=${metric.innerWidth} > target=${vp.width}`);
      }
      if (Array.isArray(metric.clipped) && metric.clipped.length > 0) {
        g3Issues.push(`${vp.name} (${vp.width}x${vp.height}) internal-clip: ${metric.clipped.join(', ')}`);
      }
      if (Array.isArray(metric.overflowed) && metric.overflowed.length > 0) {
        g3Issues.push(`${vp.name} (${vp.width}x${vp.height}) internal-overflow: ${metric.overflowed.join(', ')}`);
      }
      if (Array.isArray(metric.tallInputs) && metric.tallInputs.length > 0) {
        g3Warnings.push(`${vp.name} tall-input: ${metric.tallInputs.join(', ')}`);
      }
    }
  }
  gates.push({
    gate: 'viewports-overflow',
    ok: g3Issues.length === 0,
    issues: g3Issues,
    ...(g3Warnings.length ? { warnings: g3Warnings } : {})
  });

  // Gate 4 (R113/R150/R156): Mobile portrait major block overlap, non-interactive tick-label collision, and nested vs sibling buttons
  const mobileVp = scoped ? (viewports.find(v=>v.mobile&&v.height>=v.width)||viewports.find(v=>v.mobile)||mainVp)
    : viewports.find(vp => vp.name === 'mobile-portrait') || DEFAULT_VIEWPORTS[1];
  await client.send('Emulation.setDeviceMetricsOverride', metrics(mobileVp));
  await new Promise(r => setTimeout(r, 120));
  const overlapResult = await evalValue(client, `(() => {
    const isSkip = el => {
      if (!el || el.nodeType !== 1) return true;
      if (['SCRIPT', 'STYLE', 'TEMPLATE', 'DIALOG', 'LINK', 'META', 'NOSCRIPT'].includes(el.tagName)) return true;
      if (el.hidden || el.hasAttribute('popover')) return true;
      const role = el.getAttribute('role');
      if (role === 'dialog' || role === 'tooltip') return true;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return true;
      if (cs.position === 'fixed' || cs.position === 'sticky' || cs.pointerEvents === 'none') return true;
      return false;
    };
    const isClippedHidden = (el, r) => {
      let cur = el.parentElement;
      while (cur && cur !== document.documentElement) {
        const cs = getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden') return true;
        if (/(?:auto|scroll|hidden|clip)/.test(cs.overflowX + ' ' + cs.overflowY)) {
          const pr = cur.getBoundingClientRect();
          if (r.right <= pr.left + 1 || r.left >= pr.right - 1 || r.bottom <= pr.top + 1 || r.top >= pr.bottom - 1) return true;
        }
        cur = cur.parentElement;
      }
      return false;
    };
    const effectiveRect = el => {
      const base = el.getBoundingClientRect();
      let left = base.left, top = base.top, right = base.right, bottom = base.bottom;
      let hasArea = base.width > 0 && base.height > 0;
      const cs = getComputedStyle(el);
      const isBoardWrap = el.matches?.('.board-stage, .board-wrap, .board-area, .board-box, .board-frame, .board-container');
      const isClosedDetails = el.tagName === 'DETAILS' && !el.open;
      const allowUnion = isBoardWrap || base.height < 24 || !/(?:auto|scroll|hidden|clip)/.test(cs.overflowY);
      if (allowUnion && el.children.length > 0) {
        const targets = isBoardWrap
          ? el.querySelectorAll('#boardSvg, #boardCanvas, svg, canvas')
          : el.children;
        for (const ch of targets) {
          if (!ch || ch.nodeType !== 1 || ch.hidden || ch.hasAttribute('popover')) continue;
          if (isClosedDetails && (ch.tagName !== 'SUMMARY' || ch.parentElement !== el)) continue;
          if (['SCRIPT', 'STYLE', 'TEMPLATE', 'DIALOG', 'LINK', 'META', 'NOSCRIPT'].includes(ch.tagName)) continue;
          const ccs = getComputedStyle(ch);
          if (ccs.display === 'none' || ccs.visibility === 'hidden' || ccs.opacity === '0') continue;
          if (!isBoardWrap && (ccs.position === 'fixed' || ccs.position === 'sticky')) continue;
          const cr = ch.getBoundingClientRect();
          if (cr.width <= 0 || cr.height <= 0) continue;
          if (!hasArea) { left = cr.left; top = cr.top; right = cr.right; bottom = cr.bottom; hasArea = true; }
          else {
            left = Math.min(left, cr.left);
            top = Math.min(top, cr.top);
            right = Math.max(right, cr.right);
            bottom = Math.max(bottom, cr.bottom);
          }
        }
      }
      return hasArea ? { left, top, right, bottom, width: right - left, height: bottom - top } : base;
    };
    const expandPeers = container => {
      const out = [];
      for (const child of container.children) {
        if (!child || child.nodeType !== 1) continue;
        if (['SCRIPT', 'STYLE', 'TEMPLATE', 'DIALOG', 'LINK', 'META', 'NOSCRIPT'].includes(child.tagName)) continue;
        if (child.hidden || child.hasAttribute('popover')) continue;
        const cs = getComputedStyle(child);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        if (cs.display === 'contents') {
          out.push(...expandPeers(child));
          continue;
        }
        if (isSkip(child)) continue;
        // R164: Use effective rendered rect (including collapsed flex: 1 1 0 .board-stage wrapping #boardSvg/canvas).
        const r = effectiveRect(child);
        if (r.width >= 80 && r.height >= 24) out.push({ el: child, rect: r });
      }
      return out;
    };
    const labelOf = el => el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/)[0] : '');
    const containers = [];
    if (document.body) containers.push(document.body);
    for (const c of document.querySelectorAll('main, .workspace')) {
      if (!isSkip(c) && !containers.includes(c)) containers.push(c);
    }
    const found = [];
    const warnings = [];
    const seen = new Set();
    // R182: Exempt expected overlay of a floating higher-z-index HUD bar over a fullscreen absolute/fixed media stage (video/canvas).
    const vw = window.innerWidth || ${mobileVp.width};
    const vh = window.innerHeight || ${mobileVp.height};
    const parseStacking = cs => {
      const raw = (cs.zIndex || 'auto').trim();
      const isAuto = raw === 'auto' || raw === '';
      const n = isAuto ? 0 : parseInt(raw, 10);
      const val = Number.isFinite(n) ? n : 0;
      const createsContext = !isAuto || cs.isolation === 'isolate' ||
        (cs.transform && cs.transform !== 'none') ||
        (cs.filter && cs.filter !== 'none') ||
        (cs.backdropFilter && cs.backdropFilter !== 'none') ||
        (cs.position !== 'static' && parseFloat(cs.opacity) < 1);
      return { isAuto, val, createsContext };
    };
    const isFullscreenMediaStage = item => {
      const el = item.el, r = item.rect;
      if (r.width < vw * 0.9 || r.height < vh * 0.8) return false;
      const cs = getComputedStyle(el);
      if (cs.position !== 'absolute' && cs.position !== 'fixed') return false;
      if (el.matches?.('#boardSvg, #boardCanvas, .board-stage, .board-wrap, .board-area, .board-box, .board-frame, .board-container')) return false;
      if (el.querySelector?.('#boardSvg, #boardCanvas')) return false;
      const media = el.matches?.('video, canvas') ? [el] : [...el.querySelectorAll('video, canvas')];
      return media.some(m => {
        if (m.closest('dialog,[popover]')) return false;
        const mcs = getComputedStyle(m);
        if (mcs.display === 'none' || mcs.visibility === 'hidden') return false;
        const mr = m.getBoundingClientRect();
        return mr.width >= r.width * 0.5 && mr.height >= r.height * 0.5;
      });
    };
    const isFloatingHudOverlay = (hud, stage) => {
      if (hud.el.tagName === 'FORM' || hud.rect.height >= vh * 0.5) return false;
      const hcs = getComputedStyle(hud.el);
      if (hcs.position !== 'absolute' && hcs.position !== 'fixed') return false;
      const hz = parseStacking(hcs);
      const sz = parseStacking(getComputedStyle(stage.el));
      const above = hz.val > sz.val || (hz.val === sz.val && hz.createsContext && !sz.createsContext);
      if (!above) return false;
      return Boolean(
        hud.el.matches?.('#dock, .dock, .topbar, .toolbar, .hud, [role="toolbar"], header, nav') ||
        hud.el.querySelector?.('button, a[href], input, select, [role="button"]')
      );
    };
    const isExpectedMediaHudPair = (a, b) =>
      (isFullscreenMediaStage(a) && isFloatingHudOverlay(b, a)) ||
      (isFullscreenMediaStage(b) && isFloatingHudOverlay(a, b));
    for (const container of containers) {
      const peers = expandPeers(container);
      for (let i = 0; i < peers.length; i++) {
        for (let j = i + 1; j < peers.length; j++) {
          const a = peers[i], b = peers[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          const overlapX = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
          const overlapY = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
          if (overlapX > 24 && overlapY > 6) {
            if (isExpectedMediaHudPair(a, b)) continue;
            const key = labelOf(a.el) + '<>' + labelOf(b.el);
            if (!seen.has(key)) {
              seen.add(key);
              found.push(labelOf(a.el) + ' overlaps ' + labelOf(b.el) + ' (' + Math.round(overlapX) + 'x' + Math.round(overlapY) + 'px)');
            }
          }
        }
      }
    }
    // R164: Board-game 390x844 mobile hard gates (actual #boardSvg/canvas rect vs #turnControls/#moveLog/#playBar, .topbar <=56px, gap <=24px, action button 44-60px).
    const isVisibleEl = el => {
      if (!el || el.hidden || el.closest('dialog,[popover]')) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const boardEls = [...document.querySelectorAll('#boardSvg, #boardCanvas, .board-stage svg, .board-wrap svg, .board-stage canvas, .board-wrap canvas')]
      .filter(el => isVisibleEl(el) && el.getBoundingClientRect().width >= 80 && el.getBoundingClientRect().height >= 24);
    const boardCtrlEls = [...document.querySelectorAll('#turnControls, #moveLog, #playBar, .action-bar, .play-bar')].filter(isVisibleEl);
    for (const board of boardEls) {
      const br = board.getBoundingClientRect();
      for (const ctrl of boardCtrlEls) {
        if (board.contains(ctrl) || ctrl.contains(board)) continue;
        const cr = ctrl.getBoundingClientRect();
        const ox = Math.min(br.right, cr.right) - Math.max(br.left, cr.left);
        const oy = Math.min(br.bottom, cr.bottom) - Math.max(br.top, cr.top);
        if (ox > 24 && oy > 1) {
          const key = 'board:' + labelOf(board) + '<>' + labelOf(ctrl);
          if (!seen.has(key)) {
            seen.add(key);
            found.push('board-overlap: ' + labelOf(board) + ' overlaps ' + labelOf(ctrl) + ' (' + Math.round(ox) + 'x' + Math.round(oy) + 'px)');
          }
        }
      }
    }
    const actionBars = [...document.querySelectorAll('#playBar, .action-bar')].filter(isVisibleEl);
    if (boardEls.length > 0 && actionBars.length > 0) {
      const topbar = [...document.querySelectorAll('.topbar')].find(isVisibleEl);
      if (topbar) {
        const th = topbar.getBoundingClientRect().height;
        if (Math.round(th) > 56) {
          found.push('board-topbar-tall: .topbar height=' + Math.round(th) + 'px > 56px');
        }
      }
      const primaryBoard = boardEls[0];
      const pbr = primaryBoard.getBoundingClientRect();
      const statusEl = [...document.querySelectorAll('#turnControls, #statusBar, .status-bar')].find(el => isVisibleEl(el) && !primaryBoard.contains(el) && el.getBoundingClientRect().bottom <= pbr.top + 2);
      if (statusEl) {
        const statusBottom = statusEl.getBoundingClientRect().bottom;
        const boardTop = pbr.top;
        let gap = boardTop - statusBottom;
        // R173: Subtract valid gameplay trays/bars inside .board-stage above #boardSvg (e.g. shogi #komadaiTop, hand rows)
        // by merging occupied vertical intervals so only true blank gaps > 24px fail.
        if (Math.round(gap) > 24) {
          const stage = primaryBoard.closest('.board-stage') || primaryBoard.closest('.board-area, .board-box, .board-frame, .board-container') || primaryBoard.closest('.board-wrap');
          if (stage) {
            const intervals = [];
            for (const el of stage.querySelectorAll('*')) {
              if (el === primaryBoard || el.contains(primaryBoard) || primaryBoard.contains(el)) continue;
              if (el === statusEl || statusEl.contains(el) || el.contains(statusEl)) continue;
              if (['SCRIPT', 'STYLE', 'TEMPLATE', 'DIALOG', 'LINK', 'META', 'NOSCRIPT'].includes(el.tagName)) continue;
              if (!isVisibleEl(el)) continue;
              const cs = getComputedStyle(el);
              if (cs.position === 'fixed') continue;
              const r = el.getBoundingClientRect();
              const top = Math.max(statusBottom, r.top);
              const bottom = Math.min(boardTop, r.bottom);
              if (bottom - top < 8 || r.width < 24) continue;
              const hasBg = Boolean(cs.backgroundColor && !/^rgba?\\([^)]*,\\s*0(?:\\.0+)?\\)$|^transparent$/i.test(cs.backgroundColor.trim()));
              const hasBorder = (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none') ||
                (parseFloat(cs.borderBottomWidth) > 0 && cs.borderBottomStyle !== 'none');
              const isDirectLeafText = el.children.length === 0 && (el.textContent || '').trim().length > 0;
              const isNamedTray = el.matches?.('#komadaiTop, .komadai, .hand-bar, .hand-row, .capture-bar, .captured, .eval-bar, [data-piece], button, svg, canvas, img');
              if (!isNamedTray && !isDirectLeafText && !hasBg && !hasBorder) continue;
              intervals.push([top, bottom]);
            }
            if (intervals.length > 0) {
              intervals.sort((a, b) => a[0] - b[0]);
              let occupied = 0;
              let [curS, curE] = intervals[0];
              for (let i = 1; i < intervals.length; i++) {
                const [s, e] = intervals[i];
                if (s <= curE) curE = Math.max(curE, e);
                else { occupied += curE - curS; curS = s; curE = e; }
              }
              occupied += curE - curS;
              gap = Math.max(0, gap - occupied);
            }
          }
        }
        if (Math.round(gap) > 24) {
          found.push('board-status-gap: ' + labelOf(statusEl) + ' to ' + labelOf(primaryBoard) + ' gap=' + Math.round(gap) + 'px > 24px');
        }
      }
      for (const bar of actionBars) {
        for (const btn of bar.querySelectorAll('button')) {
          if (!isVisibleEl(btn)) continue;
          const bh = btn.getBoundingClientRect().height;
          if (Math.round(bh) > 60) {
            found.push('board-action-btn-tall: ' + labelOf(btn) + ' height=' + Math.round(bh) + 'px > 60px');
          } else if (Math.round(bh) < 44) {
            found.push('board-action-btn-small: ' + labelOf(btn) + ' height=' + Math.round(bh) + 'px < 44px');
          }
        }
      }
    }
    // R156: Distinguish NESTED_INTERACTIVE_HTML from SIBLING_ABS_OVERLAP
    for (const btn of document.querySelectorAll('button button, button a[href], a[href] button, a[href] a[href]')) {
      if (!btn.closest('dialog,[popover]')) found.push('NESTED_INTERACTIVE_HTML: ' + labelOf(btn));
    }
    const absBtns = [...document.querySelectorAll('button, a[href]')].filter(el => {
      if (el.hidden || el.closest('dialog,[popover]')) return false;
      const cs = getComputedStyle(el);
      return cs.position === 'absolute' && cs.display !== 'none' && cs.visibility !== 'hidden';
    });
    // R179: Skip intentional stacked solitaire/poker card cascades while still warning on real overlap bugs.
    const isIntentionalCardStackPair = (a, b, ar, sr) => {
      const stackA = a.closest('[data-card-stack]');
      if (stackA && stackA === b.closest('[data-card-stack]')) return true;
      const staggered = Math.abs(ar.top - sr.top) >= 6 || Math.abs(ar.left - sr.left) >= 6;
      if (!staggered) return false;
      if (a.matches('.ccard, .tcard, .scard') && b.matches('.ccard, .tcard, .scard')) return true;
      if (a.parentElement !== b.parentElement || a.tagName !== 'BUTTON' || b.tagName !== 'BUTTON') return false;
      const bcs = getComputedStyle(b);
      if (bcs.position !== 'absolute') return false;
      const sameCardSize = Math.abs(ar.width - sr.width) <= 4 && Math.abs(ar.height - sr.height) <= 4;
      const hasCardSemantics = el => el.hasAttribute('data-card') || el.hasAttribute('data-card-id') ||
        /\b(?:[cts]card|playing-card|stack-card)\b/i.test(typeof el.className === 'string' ? el.className : '');
      const hasPileParent = Boolean(a.parentElement?.matches?.('[data-pile],[data-tableau],[data-col]'));
      return sameCardSize && ((hasCardSemantics(a) && hasCardSemantics(b)) || hasPileParent);
    };
    for (const ab of absBtns) {
      const ar = ab.getBoundingClientRect();
      if (ar.width < 12 || ar.height < 12) continue;
      const parent = ab.parentElement;
      if (!parent) continue;
      for (const sib of parent.querySelectorAll('button, a[href]')) {
        if (sib === ab || sib.contains(ab) || ab.contains(sib) || sib.hidden) continue;
        const sr = sib.getBoundingClientRect();
        const ox = Math.min(ar.right, sr.right) - Math.max(ar.left, sr.left);
        const oy = Math.min(ar.bottom, sr.bottom) - Math.max(ar.top, sr.top);
        if (ox > 4 && oy > 4) {
          if (isIntentionalCardStackPair(ab, sib, ar, sr)) continue;
          warnings.push('SIBLING_ABS_OVERLAP: ' + labelOf(ab) + ' overlaps ' + labelOf(sib) + ' (' + Math.round(ox) + 'x' + Math.round(oy) + 'px)');
          if (warnings.length >= 8) break;
        }
      }
    }
    // R150: Non-interactive ruler/timeline/chart leaf tick-label pairwise collision check
    const tickHosts = document.querySelectorAll('[role="slider"], .ruler-track, svg');
    let tickWarns = 0;
    for (const host of tickHosts) {
      if (host.closest('dialog,[popover]') || host.hidden) continue;
      const labels = [...host.querySelectorAll('span, text')].filter(el => {
        if (el.children.length > 0) return false;
        const txt = (el.textContent || '').trim();
        if (!txt) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) return false;
        return !isClippedHidden(el, r);
      }).map(el => ({ txt: (el.textContent || '').trim(), rect: el.getBoundingClientRect() }));
      for (let i = 0; i < labels.length && tickWarns < 6; i++) {
        for (let j = i + 1; j < labels.length && tickWarns < 6; j++) {
          const a = labels[i], b = labels[j];
          const ox = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
          const oy = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
          if (ox > 2 && oy > 2) {
            warnings.push('tick-label-overlap: "' + a.txt.slice(0, 12) + '" <-> "' + b.txt.slice(0, 12) + '" (' + Math.round(ox) + 'x' + Math.round(oy) + 'px)');
            tickWarns++;
          }
        }
      }
    }
    return { issues: found, warnings };
  })()`);
  const gOverlapIssues = Array.isArray(overlapResult) ? overlapResult : (overlapResult?.issues || []);
  const gOverlapWarnings = Array.isArray(overlapResult?.warnings) ? overlapResult.warnings : [];
  gates.push({
    gate: 'mobile-vertical-overlap',
    ok: gOverlapIssues.length === 0,
    issues: gOverlapIssues,
    ...(gOverlapWarnings.length ? { warnings: gOverlapWarnings } : {})
  });

  // Gate 5 (R129/R133/R137/R153/R159/R183): Clip-aware fixed/sticky occlusion classifying SCROLL_UNDER_DOCK / SCROLL_UNDER_TOP_STICKY vs DEADLOCK_OCCLUSION
  const fixedOcclusions = [];
  const scrollUnderDockWarnings = [];
  const fixedInfos = [];
  const hitVps = scoped ? viewports : [
    viewports.find(vp => vp.name === 'desktop') || { name: 'desktop', width: 1280, height: 800 },
    mobileVp
  ];
  for (const vp of hitVps) {
    await client.send('Emulation.setDeviceMetricsOverride', metrics(vp));
    await new Promise(r => setTimeout(r, 100));
    const res = await evalValue(client, `(() => {
      const checkPhase = phase => {
        const isProxyOverlay = el => {
          if (!el || el.nodeType !== 1) return false;
          const tag = el.tagName;
          if (tag === 'INPUT' && ['color', 'file'].includes((el.getAttribute('type') || '').toLowerCase())) {
            const cs = getComputedStyle(el);
            return parseFloat(cs.opacity) <= 0.1;
          }
          if (tag === 'SELECT') {
            const cs = getComputedStyle(el);
            return parseFloat(cs.opacity) <= 0.1;
          }
          return false;
        };
        const isTopBar = b => {
          const bcs = getComputedStyle(b);
          const br = b.getBoundingClientRect();
          const distTop = br.top;
          const distBottom = window.innerHeight - br.bottom;
          if (bcs.position === 'sticky') {
            return bcs.top !== 'auto' && distTop <= window.innerHeight * 0.25 && distTop < distBottom;
          }
          if (bcs.position === 'fixed') {
            return distTop <= Math.min(80, window.innerHeight * 0.25) && distTop < distBottom;
          }
          return false;
        };
        const labelOf = el => el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/)[0] : '');
        const clippedCenter = (el, r) => {
          let left = Math.max(0, r.left), top = Math.max(0, r.top);
          let right = Math.min(window.innerWidth, r.right), bottom = Math.min(window.innerHeight, r.bottom);
          let cur = el.parentElement;
          while (cur && cur !== document.body && cur !== document.documentElement) {
            const cs = getComputedStyle(cur);
            if (/(?:auto|scroll|hidden|clip)/.test(cs.overflowX + ' ' + cs.overflowY)) {
              const pr = cur.getBoundingClientRect();
              left = Math.max(left, pr.left);
              top = Math.max(top, pr.top);
              right = Math.min(right, pr.right);
              bottom = Math.min(bottom, pr.bottom);
            }
            cur = cur.parentElement;
          }
          if (right <= left + 2 || bottom <= top + 2) return null;
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          // R159: Skip elements scrolled outside their ancestor scroll container's visible clipRect.
          if (cx < left || cx > right || cy < top || cy > bottom) return null;
          return { cx: Math.min(Math.max(cx, 1), window.innerWidth - 1), cy: Math.min(Math.max(cy, 1), window.innerHeight - 1) };
        };
        const fixedBars = [...document.querySelectorAll('*')].filter(el => {
          if (['SCRIPT', 'STYLE', 'DIALOG', 'TEMPLATE', 'HTML', 'BODY'].includes(el.tagName)) return false;
          if (el.hidden || el.hasAttribute('popover') || el.closest('dialog')) return false;
          const role = el.getAttribute('role');
          if (role === 'dialog' || role === 'tooltip' || role === 'status') return false;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0' || cs.pointerEvents === 'none') return false;
          if (cs.position !== 'fixed' && cs.position !== 'sticky') return false;
          const r = el.getBoundingClientRect();
          return r.width >= 32 && r.height >= 24 && r.height < window.innerHeight * 0.75;
        });
        if (!fixedBars.length) return { occ: [], proxy: [], keys: [], items: [], passedEls: [], occludedEls: [] };
        const occ = [];
        const proxy = [];
        const keys = [];
        const items = [];
        const passedEls = [];
        const occludedEls = [];
        const controls = [...document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, [role="button"]')];
        for (const el of controls) {
          if (el.disabled || el.hidden || el.closest('dialog,[popover]')) continue;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0' || cs.pointerEvents === 'none') continue;
          if (fixedBars.some(b => b.contains(el))) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 12 || r.height < 12) continue;
          const pt = clippedCenter(el, r);
          if (!pt) continue;
          const hit = document.elementFromPoint(pt.cx, pt.cy);
          if (!hit) continue;
          if (hit === el || el.contains(hit) || hit.contains(el)) {
            passedEls.push(el);
            continue;
          }
          if (isProxyOverlay(hit)) {
            proxy.push(labelOf(el) + ' covered by A11Y_PROXY_OVERLAY ' + labelOf(hit));
            continue;
          }
          const blocker = fixedBars.find(b => b === hit || b.contains(hit));
          if (blocker) {
            const key = labelOf(el) + ' occluded by ' + labelOf(blocker);
            const entry = phase + ': ' + key;
            keys.push(key);
            occ.push(entry);
            occludedEls.push(el);
            items.push({ key, entry, el, topSticky: isTopBar(blocker) });
            if (occ.length >= 8) break;
          }
        }
        return { occ, proxy, keys, items, passedEls, occludedEls };
      };
      const init = checkPhase('initial');
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const scrollables = [...document.querySelectorAll('*')].filter(el => {
        if (el === document.body || el === document.documentElement) return false;
        const cs = getComputedStyle(el);
        return /(?:auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 20;
      });
      const prevTops = scrollables.map(el => el.scrollTop);
      let bottom = { occ: [], proxy: [], keys: [], items: [], passedEls: [], occludedEls: [] };
      const scrollable = maxScroll > 20 || scrollables.length > 0;
      if (scrollable) {
        if (maxScroll > 20) window.scrollTo(0, maxScroll);
        for (const el of scrollables) el.scrollTop = el.scrollHeight;
        bottom = checkPhase('scrolled-bottom');
        scrollables.forEach((el, idx) => { el.scrollTop = prevTops[idx]; });
        window.scrollTo(0, 0);
      }
      // R153/R159/R183:
      // - Occluded initially but reachable at scroll-bottom => SCROLL_UNDER_DOCK (low-severity warning).
      // - Reachable at initial (passed Hit-Test) and only occluded at scroll-bottom by a top-anchored sticky/fixed bar => SCROLL_UNDER_TOP_STICKY (low-severity warning).
      // - Occluded at both phases, off-screen at initial and occluded at bottom, occluded by non-top fixed/sticky bar, or non-scrollable page => FAIL.
      const initPassedEls = new Set(init.passedEls || []);
      const initOccludedEls = new Set(init.occludedEls || []);
      const bottomKeySet = new Set(bottom.keys || []);
      const realOcc = [];
      const scrollUnderDock = [];
      if (scrollable) {
        for (const item of (bottom.items || [])) {
          if (!initOccludedEls.has(item.el) && initPassedEls.has(item.el) && item.topSticky) {
            scrollUnderDock.push('SCROLL_UNDER_TOP_STICKY: ' + item.key);
          } else {
            realOcc.push(item.entry);
          }
        }
        for (const entry of (init.occ || [])) {
          const k = entry.replace(/^initial:\s*/, '');
          if (bottomKeySet.has(k)) continue;
          scrollUnderDock.push('SCROLL_UNDER_DOCK: ' + k);
        }
      } else {
        realOcc.push(...(bottom.occ || []));
        for (const entry of (init.occ || [])) {
          realOcc.push('DEADLOCK_OCCLUSION ' + entry);
        }
      }
      return { occ: realOcc, scrollUnderDock, proxy: [...(init.proxy || []), ...(bottom.proxy || [])] };
    })()`);
    if (res && Array.isArray(res.occ)) {
      for (const o of res.occ) fixedOcclusions.push(`${vp.name} (${vp.width}x${vp.height}) ${o}`);
    }
    if (res && Array.isArray(res.scrollUnderDock)) {
      for (const s of res.scrollUnderDock) scrollUnderDockWarnings.push(`${vp.name} (${vp.width}x${vp.height}) ${s}`);
    }
    if (res && Array.isArray(res.proxy)) {
      for (const p of res.proxy) fixedInfos.push(`${vp.name} ${p}`);
    }
  }
  gates.push({
    gate: 'fixed-sticky-occlusion',
    ok: fixedOcclusions.length === 0,
    issues: fixedOcclusions,
    ...(scrollUnderDockWarnings.length ? { warnings: scrollUnderDockWarnings } : {}),
    detail: fixedInfos.length ? `A11Y_PROXY_OVERLAY:${fixedInfos.length}` : 'clean'
  });

  // Gate 6 (R128/R155): Naked {token} placeholder scan + header version/byline glued text check via innerText
  const appSlugMeta = String(options.slug || options.appName || '');
  const rawTokenHits = await evalValue(client, `(() => {
    const appMeta = (${JSON.stringify(appSlugMeta)} + ' ' + document.title + ' ' + location.pathname).toLowerCase();
    const hits = [];
    if (!/\\b(?:regex|json|template|format|yaml|markdown|md-studio|cron|code|sql|css|html|xpath|jq)\\b/.test(appMeta)) {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const parent = node.parentElement;
        if (!parent || parent.closest('script,style,code,pre,kbd,samp,var,textarea,input,noscript,[contenteditable],dialog')) continue;
        const cs = getComputedStyle(parent);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
        const txt = node.nodeValue || '';
        const m = /\\{[A-Za-z_]\\w*\\}/.exec(txt);
        if (m) {
          hits.push(m[0] + ' in ' + (parent.id ? '#' + parent.id : parent.tagName.toLowerCase()));
          if (hits.length >= 6) break;
        }
      }
    }
    // R155: Detect glued header version/byline text using rendered innerText (not textContent).
    const glued = [];
    for (const el of document.querySelectorAll('.meta-line, .version-line, header small, header .version')) {
      const rendered = (el.innerText || '').trim();
      if (rendered && /(?:Beta|v\\d{3,})by\\s+TaiOne/i.test(rendered)) {
        glued.push('glued-byline: "' + rendered.slice(0, 40) + '"');
      }
    }
    return { hits, glued };
  })()`);
  const gTokenIssues = Array.isArray(rawTokenHits) ? rawTokenHits : (rawTokenHits?.hits || []);
  const gGluedWarnings = Array.isArray(rawTokenHits?.glued) ? rawTokenHits.glued : [];
  gates.push({
    gate: 'unreplaced-placeholders',
    ok: gTokenIssues.length === 0,
    issues: gTokenIssues,
    ...(gGluedWarnings.length ? { warnings: gGluedWarnings } : {})
  });

  // Gate 7: Offline mode interaction
  clearErrors();
  await client.send('Emulation.setDeviceMetricsOverride', metrics(mainVp));
  await client.send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
  });
  let offlineInfo;
  try {
    offlineInfo = await evalValue(client, `(() => {
      const btn = [...document.querySelectorAll('main button, button')]
        .find(b => !b.disabled && b.offsetParent !== null && b.id !== 'help' && b.id !== 'close');
      if (btn) btn.click();
      return {
        clicked: btn ? (btn.id || btn.textContent?.trim().slice(0, 20) || 'button') : null,
        textLen: (document.body?.innerText || '').trim().length
      };
    })()`);
  } finally {
    await client.send('Network.emulateNetworkConditions', {
      offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1
    });
  }
  const g4Issues = [...pageErrors.map(e => 'pageerror: ' + e)];
  if (!offlineInfo || offlineInfo.textLen === 0) g4Issues.push('UI collapsed during offline operation');
  gates.push({ gate: 'offline-mode', ok: g4Issues.length === 0, issues: g4Issues, detail: offlineInfo?.clicked || 'no-button' });

  // Gate 8: Rapid-click debounce/resilience + runtime duplicate DOM IDs (R079) + modal close visibility (R094)
  clearErrors();
  const rapidInfo = await evalValue(client, `(async () => {
    const candidates = [...document.querySelectorAll('main button, button')]
      .filter(b => !b.disabled && b.offsetParent !== null && !b.closest('dialog') && b.id !== 'help' && b.id !== 'reset' && b.id !== 'close');
    candidates.sort((a, b) => {
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
      return (rb.width * rb.height) - (ra.width * ra.height);
    });
    const btn = candidates[0];
    let clicked = 0;
    if (btn) {
      for (let i = 0; i < 8; i++) {
        btn.click();
        clicked++;
        await new Promise(r => setTimeout(r, 20));
      }
    }
    const idCounts = new Map();
    for (const el of document.querySelectorAll('[id]')) {
      const id = el.id;
      if (id) idCounts.set(id, (idCounts.get(id) || 0) + 1);
    }
    const dupIds = [...idCounts.entries()].filter(([, c]) => c > 1).map(([id, c]) => id + '(x' + c + ')');
    const modalClipIssues = [];
    for (const d of document.querySelectorAll('dialog[open]')) {
      const closeBtn = d.querySelector('#close, [data-close], button[aria-label*="close" i], button[aria-label*="關閉"]');
      if (closeBtn) {
        const r = closeBtn.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.top < -1) {
          modalClipIssues.push('Modal close button clipped above viewport (y=' + Math.round(r.top) + ')');
        }
      }
      d.close();
    }
    return { clicked, target: btn ? (btn.id || btn.textContent?.trim().slice(0, 20) || 'button') : null, dupIds, modalClipIssues };
  })()`);
  const g5Issues = [...pageErrors.map(e => 'pageerror: ' + e)];
  if (rapidInfo?.dupIds?.length) g5Issues.push('Runtime duplicate DOM IDs (R079): ' + rapidInfo.dupIds.slice(0, 5).join(', '));
  if (rapidInfo?.modalClipIssues?.length) g5Issues.push(...rapidInfo.modalClipIssues);
  gates.push({
    gate: 'rapid-clicks',
    ok: g5Issues.length === 0,
    issues: g5Issues,
    detail: rapidInfo?.target ? `${rapidInfo.target} x${rapidInfo.clicked}` : 'no-button'
  });

  const failed = gates.filter(g => !g.ok);
  return { ok: failed.length === 0, passed: gates.length - failed.length, total: gates.length, gates };
}
