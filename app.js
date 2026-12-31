'use strict';

const el = id => document.getElementById(id);
const langStorageKey = STORAGE_KEYS.lang;
const legacyStateKey = STORAGE_KEYS.legacyState;
const stateV2Key = STORAGE_KEYS.stateV2;
const SCHEMA_VERSION_V2 = 2;

const language = el('language');
const dialog = document.querySelector('dialog');
const toast = el('toast');
const toastText = el('toastText');
const undoResetBtn = el('undoReset');
const manualCopyBox = el('manualCopyBox');
const manualCopyInput = el('manualCopyInput');
let toastTimer = 0;
let lastClearedSnapshot = null;

function hideToast() {
  clearTimeout(toastTimer);
  if (!toast) return;
  toast.classList.remove('show');
  if (typeof toast.hidePopover === 'function') {
    try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
  }
}

function showToast(message, durationMs = 1800, allowUndo = false) {
  if (!toast || !toastText) return;
  clearTimeout(toastTimer);
  toastText.textContent = String(message ?? '');
  if (undoResetBtn) undoResetBtn.hidden = !allowUndo;
  if (typeof toast.showPopover === 'function') {
    try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
    try { toast.showPopover(); } catch {}
  }
  toast.classList.add('show');
  toastTimer = setTimeout(() => {
    hideToast();
    if (!allowUndo) return;
    lastClearedSnapshot = null;
  }, durationMs);
}

let choice = matchLanguage(new URLSearchParams(location.search).get('lang'));
try { choice ||= matchLanguage(localStorage.getItem(langStorageKey)); } catch {}
el('version').textContent = RELEASE;
language.add(new Option('', 'auto'));
for (const [code, text] of Object.entries(messages)) language.add(new Option(text.name, code));

function currentLang() {
  return choice || detectLanguage(navigator.languages, navigator.language);
}

const DEFAULT_STATE = Object.freeze({
  schemaVersion: SCHEMA_VERSION_V2,
  relationship: 'adult_child',
  currentGiftMan: 0,
  priorGiftsMan: 0,
  marriageBirth: false,
  filingCredit: true
});

function isValidManInt(n) {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= MAX_MAN;
}

function isValidStateV2(candidate) {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
  if (candidate.schemaVersion !== SCHEMA_VERSION_V2) return false;
  if (!Object.hasOwn(RELATIONSHIPS, candidate.relationship)) return false;
  if (!isValidManInt(candidate.currentGiftMan)) return false;
  if (!isValidManInt(candidate.priorGiftsMan)) return false;
  if (typeof candidate.marriageBirth !== 'boolean') return false;
  if (typeof candidate.filingCredit !== 'boolean') return false;
  if (!RELATIONSHIPS[candidate.relationship].marriageBirthEligible && candidate.marriageBirth) return false;
  return true;
}

function sanitizeMan(val) {
  const n = Math.floor(Number(val));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(MAX_MAN, n);
}

function transformV1ToV2(v1) {
  const rel = v1 && Object.hasOwn(RELATIONSHIPS, v1.relationship) ? v1.relationship : 'adult_child';
  const eligible = RELATIONSHIPS[rel].marriageBirthEligible;
  return {
    schemaVersion: SCHEMA_VERSION_V2,
    relationship: rel,
    currentGiftMan: sanitizeMan(v1?.currentGiftMan),
    priorGiftsMan: sanitizeMan(v1?.priorGiftsMan),
    marriageBirth: Boolean(eligible && v1?.marriageBirth),
    filingCredit: v1?.filingCredit !== false
  };
}

function projectV2ToV1(v2) {
  return {
    lossless: true,
    v1State: {
      schemaVersion: 1,
      relationship: v2.relationship,
      currentGiftMan: v2.currentGiftMan,
      priorGiftsMan: v2.priorGiftsMan,
      marriageBirth: v2.marriageBirth,
      filingCredit: v2.filingCredit
    }
  };
}

const storageCtrl = CalculatorKit.createRevisionSafeStorage({
  appId: 'kr-gift-tax',
  legacyKey: legacyStateKey,
  v2Key: stateV2Key,
  targetSchemaVersion: SCHEMA_VERSION_V2,
  defaultState: DEFAULT_STATE,
  validateV2: isValidStateV2,
  transformV1ToV2,
  projectV2ToV1
});

function loadInitialState() {
  const loaded = storageCtrl.load();
  const base = loaded.state ? { ...loaded.state } : { ...DEFAULT_STATE };

  // Strict R053 URL fragment parsing (#rel=adult_child&gift=15000&prior=0&mb=1&fc=1)
  if (location.hash && location.hash.length > 1) {
    const parsedHash = CalculatorKit.parseStrictScenarioHash(location.hash, ['rel', 'gift', 'prior', 'mb', 'fc']);
    if (parsedHash.status === 'valid') {
      const p = parsedHash.params;
      if (Object.hasOwn(p, 'rel') && Object.hasOwn(RELATIONSHIPS, p.rel)) {
        base.relationship = p.rel;
      }
      if (Object.hasOwn(p, 'gift')) {
        const g = validateManDraft(p.gift);
        if (g.ok) base.currentGiftMan = g.value;
      }
      if (Object.hasOwn(p, 'prior')) {
        const pr = validateManDraft(p.prior);
        if (pr.ok) base.priorGiftsMan = pr.value;
      }
      if (Object.hasOwn(p, 'mb') && (p.mb === '0' || p.mb === '1')) {
        base.marriageBirth = p.mb === '1';
      }
      if (Object.hasOwn(p, 'fc') && (p.fc === '0' || p.fc === '1')) {
        base.filingCredit = p.fc !== '0';
      }
      if (!RELATIONSHIPS[base.relationship].marriageBirthEligible) {
        base.marriageBirth = false;
      }
    }
  }
  return base;
}

let state = loadInitialState();
const draftErrors = { current: false, prior: false };
let calcRevision = 0;

function persistState() {
  const normalized = {
    ...state,
    schemaVersion: SCHEMA_VERSION_V2,
    marriageBirth: Boolean(RELATIONSHIPS[state.relationship].marriageBirthEligible && state.marriageBirth)
  };
  return storageCtrl.save(normalized);
}

function hasUnsavedWork() {
  return state.currentGiftMan > 0 || state.priorGiftsMan > 0 || draftErrors.current || draftErrors.prior;
}

function renderFormattedText(node, raw) {
  const parts = String(raw ?? '').split(/(\*\*[^*]+\*\*)/g);
  node.textContent = '';
  for (const part of parts) {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const strong = document.createElement('strong');
      strong.textContent = part.slice(2, -2);
      node.appendChild(strong);
    } else {
      node.appendChild(document.createTextNode(part));
    }
  }
}

function updateReviewBanner() {
  const banner = el('reviewBanner');
  if (!banner) return;
  const notice = checkReviewDue(new Date());
  banner.hidden = !notice.due;
}

function translate() {
  const code = currentLang();
  const t = messages[code];
  document.documentElement.lang = code;
  document.documentElement.dir = 'ltr';
  document.title = t.appTitle;
  language.options[0].textContent = t.auto;
  language.value = choice || 'auto';
  for (const id of ['language', 'help', 'close']) el(id).setAttribute('aria-label', t[id]);
  for (const node of document.querySelectorAll('[data-text]')) {
    const val = t[node.dataset.text];
    if (typeof val === 'string' && val.includes('**')) renderFormattedText(node, val);
    else node.textContent = val;
  }
  const fb = el('feedback');
  if (fb) {
    const ver = typeof RELEASE === 'string' ? RELEASE : '';
    const params = new URLSearchParams({ app: 'kr-gift-tax', v: ver, lang: code });
    fb.setAttribute('href', 'https://peterkuo.github.io/webApps/feedback/?' + params.toString());
  }
  updateReviewBanner();
  renderCalc();
}

function setFieldInvalidUI(kind, isInvalid, t) {
  const isCurrent = kind === 'current';
  const input = el(isCurrent ? 'currentGiftInput' : 'priorGiftsInput');
  const wrap = el(isCurrent ? 'currentGiftWrap' : 'priorGiftsWrap');
  const alertEl = el(isCurrent ? 'currentDraftAlert' : 'priorDraftAlert');
  if (!input || !wrap || !alertEl) return;

  wrap.classList.toggle('is-invalid', isInvalid);
  alertEl.hidden = !isInvalid;
  if (isInvalid) {
    alertEl.textContent = '⚠ ' + t.invalidAmountHint;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-errormessage', alertEl.id);
  } else {
    alertEl.textContent = '';
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-errormessage');
  }
}

function renderRetracted(code, t) {
  CalculatorKit.retractDerivedOutputs([
    'remainingOut', 'taxOut',
    'bdCurrent', 'bdPrior', 'bdTotal10y', 'bdExemption',
    'bdTaxable', 'bdRate', 'bdCalcTax', 'bdCredit', 'bdFinalTax', 'bdEffRate'
  ], { placeholder: '—' });

  el('remainingOut').classList.add('is-retracted');
  el('taxOut').classList.remove('tax-due');
  el('taxOut').classList.add('is-retracted');

  const statusEl = el('heroStatus');
  statusEl.classList.remove('is-free', 'is-tax');
  statusEl.textContent = t.invalidAmountHint;

  for (const id of ['barPrior', 'barCurrent', 'barTaxable', 'barRemaining']) {
    el(id).style.width = '0%';
  }
  for (const row of document.querySelectorAll('.brackets-table tbody tr')) {
    row.classList.remove('is-active');
  }
  if (draftErrors.current) el('currentReading').textContent = '—';
  if (draftErrors.prior) el('priorReading').textContent = '—';

  el('copyBtn').disabled = true;
  el('shareBtn').disabled = true;
}

function renderCalc() {
  calcRevision += 1;
  const code = currentLang();
  const t = messages[code];

  setFieldInvalidUI('current', draftErrors.current, t);
  setFieldInvalidUI('prior', draftErrors.prior, t);

  // Sync relationship pills & checkboxes even during draft retraction
  const activeRel = Object.hasOwn(RELATIONSHIPS, state.relationship) ? RELATIONSHIPS[state.relationship] : RELATIONSHIPS.adult_child;
  for (const btn of document.querySelectorAll('.rel-btn')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.rel === activeRel.id));
  }
  const mbToggle = el('marriageBirthToggle');
  const mbRow = el('marriageBirthRow');
  const mbDesc = el('marriageBirthDesc');
  mbToggle.disabled = !activeRel.marriageBirthEligible;
  mbToggle.checked = Boolean(activeRel.marriageBirthEligible && state.marriageBirth);
  mbRow.classList.toggle('is-disabled', !activeRel.marriageBirthEligible);
  mbDesc.textContent = activeRel.marriageBirthEligible ? t.marriageBirthSub : t.marriageBirthDisabled;
  el('filingCreditToggle').checked = state.filingCredit !== false;

  const curInput = el('currentGiftInput');
  const priorInput = el('priorGiftsInput');
  if (document.activeElement !== curInput && !draftErrors.current) curInput.value = String(state.currentGiftMan);
  if (document.activeElement !== priorInput && !draftErrors.prior) priorInput.value = String(state.priorGiftsMan);

  // Update progressive deduction formatting in table
  const deds = BRACKETS.map(b => b.deduction);
  for (let i = 0; i < deds.length; i++) {
    const cell = el('ded' + i);
    if (cell) cell.textContent = formatKRW(deds[i], code);
  }

  if (draftErrors.current || draftErrors.prior) {
    renderRetracted(code, t);
    return;
  }

  const res = evaluateGiftTaxSafe({
    relationship: state.relationship,
    currentGiftWon: (BigInt(state.currentGiftMan) * 10_000n).toString(),
    priorGiftsWon: (BigInt(state.priorGiftsMan) * 10_000n).toString(),
    marriageBirth: state.marriageBirth,
    filingCredit: state.filingCredit
  });

  if (!res.ok) {
    renderRetracted(code, t);
    return;
  }

  el('copyBtn').disabled = false;
  el('shareBtn').disabled = false;
  el('remainingOut').classList.remove('is-retracted');
  el('taxOut').classList.remove('is-retracted');

  const curWon = res.currentGiftWon;
  const priorWon = res.priorGiftsWon;
  el('currentReading').textContent = code === 'ko'
    ? `${formatKoreanUnits(curWon)} (₩${curWon.toLocaleString('en-US')})`
    : `₩${curWon.toLocaleString('en-US')} (${formatKoreanUnits(curWon)})`;
  el('priorReading').textContent = code === 'ko'
    ? `${formatKoreanUnits(priorWon)} (₩${priorWon.toLocaleString('en-US')})`
    : `₩${priorWon.toLocaleString('en-US')} (${formatKoreanUnits(priorWon)})`;

  // Hero readouts
  el('remainingOut').textContent = formatKRW(res.remainingAfter, code);
  const taxOut = el('taxOut');
  taxOut.textContent = formatKRW(res.finalTax, code);
  taxOut.classList.toggle('tax-due', res.finalTax > 0);

  const statusEl = el('heroStatus');
  statusEl.classList.remove('is-free', 'is-tax');
  if (res.currentGiftWon === 0 && res.priorGiftsWon === 0) {
    statusEl.textContent = t.heroEmptyTag;
  } else if (res.taxableAdded <= 0 && res.finalTax === 0) {
    statusEl.textContent = t.heroTaxFreeTag;
    statusEl.classList.add('is-free');
  } else {
    statusEl.textContent = `${t.heroTaxDueTag}: ${formatKRW(res.taxableTotal, code)}`;
    statusEl.classList.add('is-tax');
  }

  // Bar widths
  const scale = Math.max(res.totalExemption, res.total10yGift, 1);
  el('barPrior').style.width = ((res.usedByPrior / scale) * 100).toFixed(2) + '%';
  el('barCurrent').style.width = ((res.usedByCurrent / scale) * 100).toFixed(2) + '%';
  el('barTaxable').style.width = ((res.taxableTotal / scale) * 100).toFixed(2) + '%';
  el('barRemaining').style.width = ((res.remainingAfter / scale) * 100).toFixed(2) + '%';

  // Ledger breakdown
  el('bdCurrent').textContent = formatKRW(res.currentGiftWon, code);
  el('bdPrior').textContent = formatKRW(res.priorGiftsWon, code);
  el('bdTotal10y').textContent = formatKRW(res.total10yGift, code);
  el('bdExemption').textContent = formatKRW(res.totalExemption, code);
  el('bdTaxable').textContent = formatKRW(res.taxableTotal, code);
  el('bdRate').textContent = res.appliedRatePct > 0
    ? `${res.appliedRatePct}% (−${formatShortMan(res.progressiveDeduction, code)})`
    : '—';
  el('bdCalcTax').textContent = res.priorTaxCredit > 0
    ? `${formatKRW(res.calculatedTax, code)} (−${formatShortMan(res.priorTaxCredit, code)})`
    : formatKRW(res.calculatedTax, code);
  el('bdCredit').textContent = res.filingCredit > 0 ? `−${formatKRW(res.filingCredit, code)}` : formatKRW(0, code);
  el('bdFinalTax').textContent = formatKRW(res.finalTax, code);
  el('bdEffRate').textContent = (res.effectiveRateBps / 100).toFixed(2) + '%';

  for (const row of document.querySelectorAll('.brackets-table tbody tr')) {
    row.classList.toggle('is-active', Number(row.dataset.tier) === res.tierIndex);
  }
}

function shareUrl() {
  const params = new URLSearchParams({
    rel: state.relationship,
    gift: String(state.currentGiftMan),
    prior: String(state.priorGiftsMan),
    mb: state.marriageBirth ? '1' : '0',
    fc: state.filingCredit ? '1' : '0'
  });
  const base = location.protocol === 'file:'
    ? 'https://peterkuo.github.io/kr-gift-tax/'
    : location.origin + location.pathname;
  return `${base}#${params.toString()}`;
}

function buildSummaryText() {
  if (draftErrors.current || draftErrors.prior) return '';
  const code = currentLang();
  const t = messages[code];
  const res = evaluateGiftTaxSafe({
    relationship: state.relationship,
    currentGiftWon: (BigInt(state.currentGiftMan) * 10_000n).toString(),
    priorGiftsWon: (BigInt(state.priorGiftsMan) * 10_000n).toString(),
    marriageBirth: state.marriageBirth,
    filingCredit: state.filingCredit
  });
  if (!res.ok) return '';
  const relName = t['rel_' + res.relationship];
  if (code === 'ko') {
    return [
      `[증여세 10년 비과세 계산 결과]`,
      `• 관계: ${relName}${res.marriageBirthApplied ? ' (혼인·출산 +1억 포함)' : ''}`,
      `• 이번 증여: ${formatKRW(res.currentGiftWon, 'ko')} / 10년 기증여: ${formatKRW(res.priorGiftsWon, 'ko')}`,
      `• 적용 공제 한도: ${formatKRW(res.totalExemption, 'ko')} (남은 한도: ${formatKRW(res.remainingAfter, 'ko')})`,
      `• 예상 납부세액: ${formatKRW(res.finalTax, 'ko')}${res.filingCreditApplied ? ' (신고공제 3% 반영)' : ''}`,
      shareUrl()
    ].join('\n');
  }
  return [
    `[KR 10-Yr Gift Tax Simulation]`,
    `• Relationship: ${relName}${res.marriageBirthApplied ? ' (+100M Marriage/Birth)' : ''}`,
    `• Current gift: ${formatKRW(res.currentGiftWon, 'en')} | Prior 10y: ${formatKRW(res.priorGiftsWon, 'en')}`,
    `• Exemption: ${formatKRW(res.totalExemption, 'en')} (Remaining: ${formatKRW(res.remainingAfter, 'en')})`,
    `• Estimated tax: ${formatKRW(res.finalTax, 'en')}${res.filingCreditApplied ? ' (3% credit incl.)' : ''}`,
    shareUrl()
  ].join('\n');
}

function clearCopyFallbackUi() {
  CalculatorKit.clearCopyFallback(manualCopyBox, manualCopyInput);
}

// Event bindings
language.onchange = () => {
  choice = matchLanguage(language.value);
  try {
    if (choice) localStorage.setItem(langStorageKey, choice);
    else localStorage.removeItem(langStorageKey);
  } catch {}
  if (location.protocol !== 'file:') {
    const url = new URL(location.href);
    url.searchParams.delete('lang');
    history.replaceState(null, '', url);
  }
  translate();
};
window.addEventListener('languagechange', () => { if (!choice) translate(); });

window.addEventListener('storage', e => {
  if (e.key === stateV2Key || e.key === legacyStateKey) {
    const reloaded = storageCtrl.reloadFromExternal();
    if (reloaded.state && !draftErrors.current && !draftErrors.prior) {
      state = { ...reloaded.state };
      renderCalc();
    }
  }
});

el('help').onclick = () => { hideToast(); dialog.showModal(); };
dialog.addEventListener('close', clearCopyFallbackUi);
document.addEventListener('keydown', e => {
  if (e.key === '?' && !e.ctrlKey && !e.metaKey && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
    if (!dialog.open) dialog.showModal();
  }
});

for (const btn of document.querySelectorAll('.rel-btn')) {
  btn.onclick = () => {
    state.relationship = btn.dataset.rel;
    if (!RELATIONSHIPS[state.relationship].marriageBirthEligible) state.marriageBirth = false;
    persistState();
    renderCalc();
  };
}

function handleManInput(kind, rawValue) {
  const checked = validateManDraft(rawValue);
  if (!checked.ok) {
    draftErrors[kind] = true;
    clearCopyFallbackUi();
    renderCalc();
    return;
  }
  draftErrors[kind] = false;
  if (kind === 'current') state.currentGiftMan = checked.value;
  else state.priorGiftsMan = checked.value;
  persistState();
  renderCalc();
}

el('currentGiftInput').oninput = e => handleManInput('current', e.target.value);
el('currentGiftInput').onchange = e => handleManInput('current', e.target.value);
el('priorGiftsInput').oninput = e => handleManInput('prior', e.target.value);
el('priorGiftsInput').onchange = e => handleManInput('prior', e.target.value);

for (const chip of document.querySelectorAll('.chip-btn')) {
  chip.onclick = () => {
    const add = Number(chip.dataset.add) || 0;
    if (chip.dataset.target === 'current') {
      draftErrors.current = false;
      state.currentGiftMan = sanitizeMan(state.currentGiftMan + add);
      el('currentGiftInput').value = String(state.currentGiftMan);
    } else {
      draftErrors.prior = false;
      state.priorGiftsMan = sanitizeMan(state.priorGiftsMan + add);
      el('priorGiftsInput').value = String(state.priorGiftsMan);
    }
    persistState();
    renderCalc();
  };
}

el('marriageBirthToggle').onchange = e => {
  state.marriageBirth = Boolean(e.target.checked);
  persistState();
  renderCalc();
};

el('filingCreditToggle').onchange = e => {
  state.filingCredit = Boolean(e.target.checked);
  persistState();
  renderCalc();
};

el('copyBtn').onclick = async () => {
  const t = messages[currentLang()];
  const text = buildSummaryText();
  if (!text) return;
  const revAtStart = calcRevision;
  const res = await CalculatorKit.copyTextWithFallback(text, {
    fallbackContainer: manualCopyBox,
    fallbackTextarea: manualCopyInput,
    isCurrentRevision: () => revAtStart === calcRevision && !draftErrors.current && !draftErrors.prior
  });
  if (res.method === 'stale-revision-aborted') return;
  if (res.ok) {
    showToast(t.copiedToast);
  } else {
    showToast(t.copyFallbackToast, 2400);
  }
};

el('shareBtn').onclick = async () => {
  const t = messages[currentLang()];
  const text = buildSummaryText();
  if (!text) return;
  const revAtStart = calcRevision;
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: t.appTitle, text });
      showToast(t.sharedToast);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  const res = await CalculatorKit.copyTextWithFallback(text, {
    fallbackContainer: manualCopyBox,
    fallbackTextarea: manualCopyInput,
    isCurrentRevision: () => revAtStart === calcRevision && !draftErrors.current && !draftErrors.prior
  });
  if (res.method === 'stale-revision-aborted') return;
  if (res.ok) {
    showToast(t.copiedToast);
  } else {
    showToast(t.copyFallbackToast, 2400);
  }
};

el('sampleBtn').onclick = () => {
  draftErrors.current = false;
  draftErrors.prior = false;
  clearCopyFallbackUi();
  state = {
    schemaVersion: SCHEMA_VERSION_V2,
    relationship: 'adult_child',
    currentGiftMan: 15000,
    priorGiftsMan: 0,
    marriageBirth: true,
    filingCredit: true
  };
  el('currentGiftInput').value = '15000';
  el('priorGiftsInput').value = '0';
  persistState();
  renderCalc();
  showToast(messages[currentLang()].sampleToast, 2200);
};

el('reset').onclick = () => {
  const t = messages[currentLang()];
  const hasChange = draftErrors.current || draftErrors.prior ||
    state.currentGiftMan > 0 || state.priorGiftsMan > 0 ||
    state.marriageBirth || state.relationship !== 'adult_child' || !state.filingCredit;
  clearCopyFallbackUi();
  if (hasChange) {
    lastClearedSnapshot = { ...state };
    draftErrors.current = false;
    draftErrors.prior = false;
    state = { ...DEFAULT_STATE };
    el('currentGiftInput').value = '0';
    el('priorGiftsInput').value = '0';
    persistState();
    renderCalc();
    showToast(t.clearedToast, 4000, true);
  } else {
    showToast(t.clearedToast, 1600, false);
  }
};

undoResetBtn.onclick = () => {
  if (!lastClearedSnapshot) return;
  draftErrors.current = false;
  draftErrors.prior = false;
  state = { ...lastClearedSnapshot };
  lastClearedSnapshot = null;
  el('currentGiftInput').value = String(state.currentGiftMan);
  el('priorGiftsInput').value = String(state.priorGiftsMan);
  persistState();
  renderCalc();
  hideToast();
};

translate();

;(() => {
  const b = typeof document !== 'undefined' && document.getElementById('helpShareApp');
  if (!b || b.dataset.boundShareApp) return;
  b.dataset.boundShareApp = '1';
  b.addEventListener('click', async () => {
    const u = (location.protocol === 'http:' || location.protocol === 'https:') ? (location.origin + location.pathname) : location.href;
    const title = document.title || '';
    try {
      if (navigator.share) { await navigator.share({ title, url: u }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(u); } catch { window.prompt('URL', u); }
  });
})();
