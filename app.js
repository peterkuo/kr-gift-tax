'use strict';

const el = id => document.getElementById(id);
const langStorageKey = 'kr-gift-tax.language';
const stateStorageKey = 'kr-gift-tax.state';
const SCHEMA_VERSION = 1;

const language = el('language');
const dialog = document.querySelector('dialog');
const toast = el('toast');
const toastText = el('toastText');
const undoResetBtn = el('undoReset');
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
  schemaVersion: SCHEMA_VERSION,
  relationship: 'adult_child',
  currentGiftMan: 0,
  priorGiftsMan: 0,
  marriageBirth: false,
  filingCredit: true
});

function sanitizeMan(val) {
  const n = Math.floor(Number(val));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(100_000_000, n); // max 10,000억 (100조 원)
}

function loadInitialState() {
  let state = { ...DEFAULT_STATE };
  try {
    const raw = localStorage.getItem(stateStorageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (Object.hasOwn(RELATIONSHIPS, parsed.relationship)) state.relationship = parsed.relationship;
        state.currentGiftMan = sanitizeMan(parsed.currentGiftMan);
        state.priorGiftsMan = sanitizeMan(parsed.priorGiftsMan);
        state.marriageBirth = Boolean(parsed.marriageBirth);
        state.filingCredit = parsed.filingCredit !== false;
      }
    }
  } catch {}

  // URL fragment overrides (#rel=adult_child&gift=15000&prior=0&mb=1&fc=1)
  if (location.hash && location.hash.length > 1) {
    try {
      const params = new URLSearchParams(location.hash.slice(1));
      const rel = params.get('rel');
      if (rel && Object.hasOwn(RELATIONSHIPS, rel)) state.relationship = rel;
      if (params.has('gift')) state.currentGiftMan = sanitizeMan(params.get('gift'));
      if (params.has('prior')) state.priorGiftsMan = sanitizeMan(params.get('prior'));
      if (params.has('mb')) state.marriageBirth = params.get('mb') === '1';
      if (params.has('fc')) state.filingCredit = params.get('fc') !== '0';
    } catch {}
  }
  return state;
}

let state = loadInitialState();

function persistState() {
  try {
    localStorage.setItem(stateStorageKey, JSON.stringify({ ...state, schemaVersion: SCHEMA_VERSION }));
  } catch {}
}

function hasUnsavedWork() {
  return state.currentGiftMan > 0 || state.priorGiftsMan > 0;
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
  renderCalc();
}

function renderCalc() {
  const code = currentLang();
  const t = messages[code];
  const res = calculateGiftTax({
    relationship: state.relationship,
    currentGiftWon: state.currentGiftMan * 10_000,
    priorGiftsWon: state.priorGiftsMan * 10_000,
    marriageBirth: state.marriageBirth,
    filingCredit: state.filingCredit
  });

  // Update relationship pills
  for (const btn of document.querySelectorAll('.rel-btn')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.rel === res.relationship));
  }

  // Update inputs & readings
  const curInput = el('currentGiftInput');
  const priorInput = el('priorGiftsInput');
  if (document.activeElement !== curInput) curInput.value = String(state.currentGiftMan);
  if (document.activeElement !== priorInput) priorInput.value = String(state.priorGiftsMan);

  const curWon = res.currentGiftWon;
  const priorWon = res.priorGiftsWon;
  el('currentReading').textContent = code === 'ko'
    ? `${formatKoreanUnits(curWon)} (₩${curWon.toLocaleString('en-US')})`
    : `₩${curWon.toLocaleString('en-US')} (${formatKoreanUnits(curWon)})`;
  el('priorReading').textContent = code === 'ko'
    ? `${formatKoreanUnits(priorWon)} (₩${priorWon.toLocaleString('en-US')})`
    : `₩${priorWon.toLocaleString('en-US')} (${formatKoreanUnits(priorWon)})`;

  // Marriage/Birth toggle state
  const mbToggle = el('marriageBirthToggle');
  const mbRow = el('marriageBirthRow');
  const mbDesc = el('marriageBirthDesc');
  mbToggle.disabled = !res.marriageBirthEligible;
  mbToggle.checked = res.marriageBirthApplied;
  mbRow.classList.toggle('is-disabled', !res.marriageBirthEligible);
  mbDesc.textContent = res.marriageBirthEligible ? t.marriageBirthSub : t.marriageBirthDisabled;

  el('filingCreditToggle').checked = res.filingCreditApplied;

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
  el('bdRate').textContent = res.appliedRate > 0
    ? `${Math.round(res.appliedRate * 100)}% (−${formatShortMan(res.progressiveDeduction, code)})`
    : '—';
  el('bdCalcTax').textContent = res.priorTaxCredit > 0
    ? `${formatKRW(res.calculatedTax, code)} (−${formatShortMan(res.priorTaxCredit, code)})`
    : formatKRW(res.calculatedTax, code);
  el('bdCredit').textContent = res.filingCredit > 0 ? `−${formatKRW(res.filingCredit, code)}` : formatKRW(0, code);
  el('bdFinalTax').textContent = formatKRW(res.finalTax, code);
  el('bdEffRate').textContent = (res.effectiveRate * 100).toFixed(2) + '%';

  // Update progressive deduction formatting in table
  const deds = [0, 10_000_000, 60_000_000, 160_000_000, 460_000_000];
  for (let i = 0; i < deds.length; i++) {
    const cell = el('ded' + i);
    if (cell) cell.textContent = formatKRW(deds[i], code);
  }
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
  const code = currentLang();
  const t = messages[code];
  const res = calculateGiftTax({
    relationship: state.relationship,
    currentGiftWon: state.currentGiftMan * 10_000,
    priorGiftsWon: state.priorGiftsMan * 10_000,
    marriageBirth: state.marriageBirth,
    filingCredit: state.filingCredit
  });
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

el('help').onclick = () => dialog.showModal();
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

el('currentGiftInput').oninput = e => {
  state.currentGiftMan = sanitizeMan(e.target.value);
  persistState();
  renderCalc();
};

el('priorGiftsInput').oninput = e => {
  state.priorGiftsMan = sanitizeMan(e.target.value);
  persistState();
  renderCalc();
};

for (const chip of document.querySelectorAll('.chip-btn')) {
  chip.onclick = () => {
    const add = Number(chip.dataset.add) || 0;
    if (chip.dataset.target === 'current') {
      state.currentGiftMan = sanitizeMan(state.currentGiftMan + add);
      el('currentGiftInput').value = String(state.currentGiftMan);
    } else {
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
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      showToast(t.copiedToast);
      return;
    }
  } catch {}
  showToast(t.copyFallbackToast, 2400);
};

el('shareBtn').onclick = async () => {
  const t = messages[currentLang()];
  const text = buildSummaryText();
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: t.appTitle, text });
      showToast(t.sharedToast);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      showToast(t.copiedToast);
      return;
    }
  } catch {}
  showToast(t.copyFallbackToast, 2400);
};

el('sampleBtn').onclick = () => {
  state = {
    schemaVersion: SCHEMA_VERSION,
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
  if (state.currentGiftMan > 0 || state.priorGiftsMan > 0 || state.marriageBirth || state.relationship !== 'adult_child' || !state.filingCredit) {
    lastClearedSnapshot = { ...state };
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
  state = { ...lastClearedSnapshot };
  lastClearedSnapshot = null;
  el('currentGiftInput').value = String(state.currentGiftMan);
  el('priorGiftsInput').value = String(state.priorGiftsMan);
  persistState();
  renderCalc();
  hideToast();
};

translate();
