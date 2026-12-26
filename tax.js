'use strict';

// Korean Inheritance and Gift Tax Act (상속세 및 증여세법) 2026 statutory constants.
const RELATIONSHIPS = Object.freeze({
  spouse: Object.freeze({
    id: 'spouse',
    exemption: 600_000_000,
    marriageBirthEligible: false
  }),
  adult_child: Object.freeze({
    id: 'adult_child',
    exemption: 50_000_000,
    marriageBirthEligible: true
  }),
  minor_child: Object.freeze({
    id: 'minor_child',
    exemption: 20_000_000,
    marriageBirthEligible: true
  }),
  parent: Object.freeze({
    id: 'parent',
    exemption: 50_000_000,
    marriageBirthEligible: false
  }),
  other: Object.freeze({
    id: 'other',
    exemption: 10_000_000,
    marriageBirthEligible: false
  })
});

const MARRIAGE_BIRTH_EXEMPTION = 100_000_000;
const FILING_CREDIT_RATE = 0.03;
const MAX_WON = 100_000_000_000_000; // 100조 원 cap to prevent precision loss

const BRACKETS = Object.freeze([
  Object.freeze({ max: 100_000_000, rate: 0.10, deduction: 0 }),
  Object.freeze({ max: 500_000_000, rate: 0.20, deduction: 10_000_000 }),
  Object.freeze({ max: 1_000_000_000, rate: 0.30, deduction: 60_000_000 }),
  Object.freeze({ max: 3_000_000_000, rate: 0.40, deduction: 160_000_000 }),
  Object.freeze({ max: Infinity, rate: 0.50, deduction: 460_000_000 })
]);

function clampWon(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(MAX_WON, Math.round(num));
}

function bracketTax(taxableBase) {
  const base = clampWon(taxableBase);
  if (base <= 0) return { tax: 0, rate: 0, deduction: 0, tierIndex: -1 };
  for (let i = 0; i < BRACKETS.length; i++) {
    const b = BRACKETS[i];
    if (base <= b.max) {
      const tax = Math.max(0, Math.floor(base * b.rate - b.deduction));
      return { tax, rate: b.rate, deduction: b.deduction, tierIndex: i };
    }
  }
  const last = BRACKETS[BRACKETS.length - 1];
  return {
    tax: Math.max(0, Math.floor(base * last.rate - last.deduction)),
    rate: last.rate,
    deduction: last.deduction,
    tierIndex: BRACKETS.length - 1
  };
}

function calculateGiftTax(input = {}) {
  const relKey = Object.hasOwn(RELATIONSHIPS, input.relationship) ? input.relationship : 'adult_child';
  const rel = RELATIONSHIPS[relKey];
  const currentGiftWon = clampWon(input.currentGiftWon);
  const priorGiftsWon = clampWon(input.priorGiftsWon);
  const marriageBirthApplied = Boolean(rel.marriageBirthEligible && input.marriageBirth);
  const filingCreditApplied = input.filingCredit !== false;

  const baseExemption = rel.exemption;
  const marriageBirthExemption = marriageBirthApplied ? MARRIAGE_BIRTH_EXEMPTION : 0;
  const totalExemption = baseExemption + marriageBirthExemption;

  const total10yGift = priorGiftsWon + currentGiftWon;
  const remainingBefore = Math.max(0, totalExemption - priorGiftsWon);
  const remainingAfter = Math.max(0, totalExemption - total10yGift);

  const usedByPrior = Math.min(priorGiftsWon, totalExemption);
  const usedByCurrent = Math.min(currentGiftWon, remainingBefore);
  const totalUsedExemption = usedByPrior + usedByCurrent;

  const taxableTotal = Math.max(0, total10yGift - totalExemption);
  const taxablePrior = Math.max(0, priorGiftsWon - totalExemption);
  const taxableAdded = Math.max(0, taxableTotal - taxablePrior);

  const totalBracket = bracketTax(taxableTotal);
  const priorBracket = bracketTax(taxablePrior);

  const priorTaxCredit = currentGiftWon > 0 ? priorBracket.tax : 0;
  const calculatedTax = currentGiftWon > 0 ? Math.max(0, totalBracket.tax - priorBracket.tax) : 0;
  const filingCredit = filingCreditApplied ? Math.floor(calculatedTax * FILING_CREDIT_RATE) : 0;
  const finalTax = Math.max(0, calculatedTax - filingCredit);
  const effectiveRate = currentGiftWon > 0 ? finalTax / currentGiftWon : 0;

  return {
    relationship: relKey,
    marriageBirthEligible: rel.marriageBirthEligible,
    marriageBirthApplied,
    filingCreditApplied,
    currentGiftWon,
    priorGiftsWon,
    total10yGift,
    baseExemption,
    marriageBirthExemption,
    totalExemption,
    remainingBefore,
    remainingAfter,
    usedByPrior,
    usedByCurrent,
    totalUsedExemption,
    taxableTotal,
    taxablePrior,
    taxableAdded,
    appliedRate: taxableTotal > 0 && currentGiftWon > 0 ? totalBracket.rate : 0,
    progressiveDeduction: taxableTotal > 0 && currentGiftWon > 0 ? totalBracket.deduction : 0,
    tierIndex: currentGiftWon > 0 ? totalBracket.tierIndex : -1,
    totalCalculatedTax: currentGiftWon > 0 ? totalBracket.tax : 0,
    priorTaxCredit,
    calculatedTax,
    filingCredit,
    finalTax,
    effectiveRate
  };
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
    RELATIONSHIPS,
    MARRIAGE_BIRTH_EXEMPTION,
    FILING_CREDIT_RATE,
    BRACKETS,
    clampWon,
    bracketTax,
    calculateGiftTax,
    formatKoreanUnits,
    formatKRW,
    formatShortMan
  };
}
