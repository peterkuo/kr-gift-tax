'use strict';

// Single-engine calculator-kit adapter for kr-gift-tax.
// Source of truth: tools/calculator-kit/descriptor.json -> calc-kit.js + calc-descriptor.js.
// Preserves the legacy tax.js public API while executing all calculations in exact BigInt.
const _ck = (typeof module !== 'undefined' && module.exports)
  ? require('./calc-kit.js')
  : globalThis.CalculatorKit;
const _desc = (typeof module !== 'undefined' && module.exports)
  ? require('./calc-descriptor.js')
  : globalThis.CalculatorDescriptor;

if (!_ck || !_desc) {
  throw new Error('kr-gift-tax: calc-kit.js and calc-descriptor.js must load before tax.js');
}

const _engine = _ck.createCalculatorEngine(_desc);
const _ruleSet = _desc.ruleSets[0];
const _params = _desc.params[_ruleSet.paramsRef];

const LAW_META = Object.freeze({
  ruleSetId: _ruleSet.id,
  region: _desc.LAW_META.region,
  jurisdiction: _desc.LAW_META.jurisdiction,
  taxYear: _desc.LAW_META.taxYear,
  effectiveFrom: _desc.LAW_META.effectiveFrom,
  effectiveTo: _desc.LAW_META.effectiveTo,
  reviewDue: _desc.LAW_META.reviewDue,
  authority: _desc.LAW_META.authority,
  officialUrl: _desc.LAW_META.officialUrl,
  checkedAt: _desc.LAW_META.checkedAt,
  timeZone: _desc.LAW_META.timeZone,
  currency: _desc.format.currency
});

const STORAGE_KEYS = Object.freeze({
  legacyState: 'kr-gift-tax.state',
  stateV2: 'kr-gift-tax.state.v2',
  lang: 'kr-gift-tax.language'
});

// Active rule-set evaluation date inside the verified 2024-01-01 .. 2026-12-31 law window.
const DEFAULT_EVAL_DATE = LAW_META.effectiveTo;

const MAX_WON = Number(_params.maxWon);
const MAX_MAN = Math.floor(MAX_WON / 10_000);
const MARRIAGE_BIRTH_EXEMPTION = Number(_params.marriageBirthBonusWon);
const FILING_CREDIT_RATE = Number(_params.filingCreditRatePct) / 100;

const RELATIONSHIPS = Object.freeze(
  Object.fromEntries(
    Object.entries(_params.relationships).map(([id, cfg]) => [
      id,
      Object.freeze({
        id,
        exemption: Number(cfg.exemption),
        marriageBirthEligible: Boolean(cfg.marriageBirthEligible)
      })
    ])
  )
);

const BRACKETS = Object.freeze(
  _params.progressiveTiers.map((tier, idx) =>
    Object.freeze({
      max: tier.upTo === null ? Infinity : Number(tier.upTo),
      rate: Number(tier.rateNum) / 100,
      deduction: Number(_params.deductionTable[idx].value)
    })
  )
);

function clampWon(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(MAX_WON, Math.round(num));
}

function validateManDraft(raw) {
  if (typeof raw !== 'string') {
    if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 && raw <= MAX_MAN) {
      return { ok: true, value: raw, status: 'ok', reason: null };
    }
    return { ok: false, value: null, status: 'invalid', reason: 'invalid-characters' };
  }
  const parsed = _ck.parseStrictInputNumber(raw, {
    digits: 0,
    decimal: '.',
    group: ',',
    allowGrouping: true,
    signed: false,
    min: 0n,
    max: BigInt(MAX_MAN)
  });
  if (parsed.status !== 'ok') {
    return { ok: false, value: null, status: parsed.status, reason: parsed.reason };
  }
  return { ok: true, value: _ck.toSafeIntegerOrThrow(parsed.value), status: 'ok', reason: null };
}

function checkReviewDue(now = new Date()) {
  const dueInfo = _ck.checkLawReviewDue(LAW_META, now);
  const resolved = _ck.resolveUiEvaluationDate(_desc, undefined, now);
  return {
    due: Boolean(dueInfo.due || resolved.reviewDue),
    localDate: resolved.localDate || dueInfo.localDate,
    status: resolved.status,
    evaluationDate: resolved.evaluationDate,
    staleRuleFallback: Boolean(resolved.staleRuleFallback)
  };
}

function _toWonStr(v) {
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'string') return v.trim();
  return String(clampWon(v));
}

function evaluateGiftTaxSafe(input = {}, options = {}) {
  const evalDate = options.evaluationDate !== undefined ? options.evaluationDate : DEFAULT_EVAL_DATE;
  const relRaw = input.relationship !== undefined ? String(input.relationship) : 'adult_child';
  const curWonRaw = input.currentGiftWon !== undefined
    ? (typeof input.currentGiftWon === 'bigint' ? input.currentGiftWon.toString() : String(input.currentGiftWon))
    : '0';
  const priorWonRaw = input.priorGiftsWon !== undefined
    ? (typeof input.priorGiftsWon === 'bigint' ? input.priorGiftsWon.toString() : String(input.priorGiftsWon))
    : '0';

  const res = _engine.evaluate({
    relationship: relRaw,
    currentGiftWon: curWonRaw,
    priorGiftsWon: priorWonRaw,
    marriageBirth: Boolean(input.marriageBirth),
    filingCredit: input.filingCredit !== false
  }, { evaluationDate: evalDate });

  if (!res.actionsAllowed) {
    return {
      ok: false,
      status: res.status,
      errorField: res.errorField,
      reason: res.reason,
      reviewNotice: res.reviewNotice
    };
  }

  const o = res.snapshot.outputs;
  const curWonNum = _ck.toSafeIntegerOrThrow(o.currentGiftWon);
  const finalTaxNum = _ck.toSafeIntegerOrThrow(o.finalTax);
  return {
    ok: true,
    ruleSetId: res.snapshot.ruleSetId,
    evaluationDate: res.snapshot.evaluationDate,
    reviewNotice: res.snapshot.reviewNotice,
    relationship: relRaw,
    marriageBirthEligible: Boolean(o.marriageBirthEligible),
    marriageBirthApplied: Boolean(o.marriageBirthApplied),
    filingCreditApplied: input.filingCredit !== false,
    currentGiftWon: curWonNum,
    priorGiftsWon: _ck.toSafeIntegerOrThrow(o.priorGiftsWon),
    total10yGift: _ck.toSafeIntegerOrThrow(o.total10yGift),
    baseExemption: _ck.toSafeIntegerOrThrow(o.baseExemption),
    marriageBirthExemption: _ck.toSafeIntegerOrThrow(o.marriageBirthExemption),
    totalExemption: _ck.toSafeIntegerOrThrow(o.totalExemption),
    remainingBefore: _ck.toSafeIntegerOrThrow(o.remainingBefore),
    remainingAfter: _ck.toSafeIntegerOrThrow(o.remainingAfter),
    usedByPrior: _ck.toSafeIntegerOrThrow(o.usedByPrior),
    usedByCurrent: _ck.toSafeIntegerOrThrow(o.usedByCurrent),
    totalUsedExemption: _ck.toSafeIntegerOrThrow(o.totalUsedExemption),
    taxableTotal: _ck.toSafeIntegerOrThrow(o.taxableTotal),
    taxablePrior: _ck.toSafeIntegerOrThrow(o.taxablePrior),
    taxableAdded: _ck.toSafeIntegerOrThrow(o.taxableAdded),
    appliedRatePct: _ck.toSafeIntegerOrThrow(o.appliedRatePct),
    appliedRate: _ck.toSafeIntegerOrThrow(o.appliedRatePct) / 100,
    progressiveDeduction: _ck.toSafeIntegerOrThrow(o.progressiveDeduction),
    tierIndex: _ck.toSafeIntegerOrThrow(o.tierIndex),
    totalCalculatedTax: _ck.toSafeIntegerOrThrow(o.totalCalculatedTax),
    priorTaxCredit: _ck.toSafeIntegerOrThrow(o.priorTaxCredit),
    calculatedTax: _ck.toSafeIntegerOrThrow(o.calculatedTax),
    filingCredit: _ck.toSafeIntegerOrThrow(o.filingCredit),
    finalTax: finalTaxNum,
    effectiveRateBps: _ck.toSafeIntegerOrThrow(o.effectiveRateBps),
    effectiveRate: curWonNum > 0 ? finalTaxNum / curWonNum : 0,
    rawOutputs: o
  };
}

function bracketTax(taxableBase) {
  const base = clampWon(taxableBase);
  if (base <= 0) return { tax: 0, rate: 0, deduction: 0, tierIndex: -1 };
  // Reuse the single calculator-kit engine via adult_child with 50M prior to exhaust base exemption cleanly.
  const res = evaluateGiftTaxSafe({
    relationship: 'adult_child',
    priorGiftsWon: '50000000',
    currentGiftWon: _toWonStr(base),
    marriageBirth: false,
    filingCredit: false
  });
  return {
    tax: res.calculatedTax,
    rate: res.appliedRate,
    deduction: res.progressiveDeduction,
    tierIndex: res.tierIndex
  };
}

function calculateGiftTax(input = {}) {
  const relKey = Object.hasOwn(RELATIONSHIPS, input.relationship) ? input.relationship : 'adult_child';
  const curWon = clampWon(input.currentGiftWon);
  const priorWon = clampWon(input.priorGiftsWon);
  const res = evaluateGiftTaxSafe({
    relationship: relKey,
    currentGiftWon: String(curWon),
    priorGiftsWon: String(priorWon),
    marriageBirth: Boolean(input.marriageBirth),
    filingCredit: input.filingCredit !== false
  });
  if (!res.ok) {
    throw new Error('kr-gift-tax calculation failed: ' + (res.reason || res.status));
  }
  const {
    ok: _ok, ruleSetId: _rs, evaluationDate: _ed, reviewNotice: _rn,
    appliedRatePct: _arp, effectiveRateBps: _erb, rawOutputs: _ro,
    ...legacyShape
  } = res;
  return legacyShape;
}

function formatKoreanUnits(won) {
  const n = clampWon(won);
  if (n === 0) return '0원';
  const eok = Math.floor(n / 100_000_000);
  const man = Math.floor((n % 100_000_000) / 10_000);
  const rest = n % 10_000;
  const parts = [];
  if (eok > 0) parts.push(eok.toLocaleString('ko-KR') + '억');
  if (man > 0) parts.push(man.toLocaleString('ko-KR') + '만');
  if (rest > 0) parts.push(rest.toLocaleString('ko-KR'));
  return parts.join(' ') + '원';
}

function formatKRW(won, lang = 'ko') {
  const n = clampWon(won);
  if (lang === 'ko') return formatKoreanUnits(n);
  return '₩' + n.toLocaleString('en-US');
}

function formatShortMan(won, lang = 'ko') {
  const n = clampWon(won);
  if (lang === 'ko') return formatKoreanUnits(n);
  if (n === 0) return '₩0';
  if (n >= 100_000_000) {
    const m = n / 1_000_000;
    return '₩' + (Number.isInteger(m) ? m : m.toFixed(1)) + 'M';
  }
  return '₩' + (n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1) + 'M';
}

if (typeof module !== 'undefined') {
  module.exports = {
    LAW_META,
    STORAGE_KEYS,
    DEFAULT_EVAL_DATE,
    MAX_WON,
    MAX_MAN,
    RELATIONSHIPS,
    MARRIAGE_BIRTH_EXEMPTION,
    FILING_CREDIT_RATE,
    BRACKETS,
    clampWon,
    validateManDraft,
    checkReviewDue,
    evaluateGiftTaxSafe,
    bracketTax,
    calculateGiftTax,
    formatKoreanUnits,
    formatKRW,
    formatShortMan
  };
}
