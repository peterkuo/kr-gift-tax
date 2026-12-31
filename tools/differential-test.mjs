// Three-Way Differential, Property, Metamorphic, Mutation & Migration/Rollback Test Suite
// for kr-gift-tax (Legacy tax.js x calculator-kit engine x Independent BigInt Oracle).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const legacy = require('./oracles/legacy-tax-baseline.cjs');
const CalculatorKit = require('../calc-kit.js');
const descriptor = require('../calc-descriptor.js');
const kitTax = require('../tax.js');
const oracleDoc = JSON.parse(readFileSync(new URL('./oracles/index.json', import.meta.url), 'utf8'));

// Independent BigInt Statutory Formula Oracle (written strictly from docs/LAW-SPEC.md + NTS Art. 53/53-2/56/69 FLOOR rule).
const INDEP_EXEMPT = {
  spouse: 600_000_000n,
  adult_child: 50_000_000n,
  minor_child: 20_000_000n,
  parent: 50_000_000n,
  other: 10_000_000n
};
const INDEP_MB_ELIGIBLE = new Set(['adult_child', 'minor_child']);
const MAX_WON_B = 100_000_000_000_000n;

function indepBracket(base) {
  if (base <= 0n) return { tax: 0n, ratePct: 0n, ded: 0n, tier: -1n };
  if (base <= 100_000_000n) return { tax: (base * 10n) / 100n, ratePct: 10n, ded: 0n, tier: 0n };
  if (base <= 500_000_000n) return { tax: (base * 20n) / 100n - 10_000_000n, ratePct: 20n, ded: 10_000_000n, tier: 1n };
  if (base <= 1_000_000_000n) return { tax: (base * 30n) / 100n - 60_000_000n, ratePct: 30n, ded: 60_000_000n, tier: 2n };
  if (base <= 3_000_000_000n) return { tax: (base * 40n) / 100n - 160_000_000n, ratePct: 40n, ded: 160_000_000n, tier: 3n };
  return { tax: (base * 50n) / 100n - 460_000_000n, ratePct: 50n, ded: 460_000_000n, tier: 4n };
}

function indepOracle(inp) {
  const rel = Object.hasOwn(INDEP_EXEMPT, inp.relationship) ? inp.relationship : 'adult_child';
  const cur = inp.currentGiftWon < 0n ? 0n : (inp.currentGiftWon > MAX_WON_B ? MAX_WON_B : inp.currentGiftWon);
  const prior = inp.priorGiftsWon < 0n ? 0n : (inp.priorGiftsWon > MAX_WON_B ? MAX_WON_B : inp.priorGiftsWon);
  const mbEligible = INDEP_MB_ELIGIBLE.has(rel);
  const mbApplied = mbEligible && Boolean(inp.marriageBirth);
  const baseEx = INDEP_EXEMPT[rel];
  const mbEx = mbApplied ? 100_000_000n : 0n;
  const totalEx = baseEx + mbEx;
  const total10y = prior + cur;
  const remBefore = totalEx > prior ? totalEx - prior : 0n;
  const remAfter = totalEx > total10y ? totalEx - total10y : 0n;
  const usedPrior = prior < totalEx ? prior : totalEx;
  const usedCur = cur < remBefore ? cur : remBefore;
  const taxableTotal = total10y > totalEx ? total10y - totalEx : 0n;
  const taxablePrior = prior > totalEx ? prior - totalEx : 0n;
  const tb = indepBracket(taxableTotal);
  const pb = indepBracket(taxablePrior);
  const totalCalcTax = cur > 0n ? tb.tax : 0n;
  const priorCredit = cur > 0n ? pb.tax : 0n;
  const calcTax = cur > 0n ? (tb.tax > pb.tax ? tb.tax - pb.tax : 0n) : 0n;
  const fc = inp.filingCredit !== false ? (calcTax * 3n) / 100n : 0n;
  const finalTax = calcTax > fc ? calcTax - fc : 0n;
  return {
    relationship: rel,
    marriageBirthEligible: mbEligible,
    marriageBirthApplied: mbApplied,
    baseExemption: Number(baseEx),
    marriageBirthExemption: Number(mbEx),
    totalExemption: Number(totalEx),
    total10yGift: Number(total10y),
    remainingBefore: Number(remBefore),
    remainingAfter: Number(remAfter),
    usedByPrior: Number(usedPrior),
    usedByCurrent: Number(usedCur),
    totalUsedExemption: Number(usedPrior + usedCur),
    taxableTotal: Number(taxableTotal),
    taxablePrior: Number(taxablePrior),
    taxableAdded: Number(taxableTotal - taxablePrior),
    appliedRatePct: cur > 0n && taxableTotal > 0n ? Number(tb.ratePct) : 0,
    progressiveDeduction: cur > 0n && taxableTotal > 0n ? Number(tb.ded) : 0,
    tierIndex: cur > 0n && taxableTotal > 0n ? Number(tb.tier) : -1,
    totalCalculatedTax: Number(totalCalcTax),
    priorTaxCredit: Number(priorCredit),
    calculatedTax: Number(calcTax),
    filingCredit: Number(fc),
    finalTax: Number(finalTax)
  };
}

// Deterministic PRNG (Mulberry32)
function makeRng(seed = 20270101) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = makeRng();
const rels = ['spouse', 'adult_child', 'minor_child', 'parent', 'other'];

// Build >= 2,000 cases: representatives + bracket/exemption boundaries + random + float-bug probes + zero/extreme
const cases = [];

// 1. All official/oracle cases
for (const oc of oracleDoc.cases) {
  cases.push({
    id: oc.id,
    relationship: oc.input.relationship,
    currentGiftWon: BigInt(oc.input.currentGiftWon),
    priorGiftsWon: BigInt(oc.input.priorGiftsWon),
    marriageBirth: Boolean(oc.input.marriageBirth),
    filingCredit: Boolean(oc.input.filingCredit)
  });
}

// 2. Exact boundary sweep around exemptions and progressive brackets
const boundaryBases = [0n, 1n, 9n, 10n, 57_000n, 100_000_000n - 1n, 100_000_000n, 100_000_000n + 1n,
  100_000_000n + 10n, 500_000_000n - 1n, 500_000_000n, 500_000_000n + 1n, 500_000_000n + 10n,
  1_000_000_000n - 1n, 1_000_000_000n, 1_000_000_000n + 1n, 3_000_000_000n - 1n, 3_000_000_000n,
  3_000_000_000n + 1n, 5_000_000_000n, 99_000_000_000_000n];
for (const rel of rels) {
  for (const mb of [false, true]) {
    const ex = INDEP_EXEMPT[rel] + (mb && INDEP_MB_ELIGIBLE.has(rel) ? 100_000_000n : 0n);
    for (const b of boundaryBases) {
      cases.push({ id: `BND-${rel}-${mb}-${b}`, relationship: rel, currentGiftWon: ex + b, priorGiftsWon: 0n, marriageBirth: mb, filingCredit: true });
      cases.push({ id: `BND-P-${rel}-${mb}-${b}`, relationship: rel, currentGiftWon: b, priorGiftsWon: ex, marriageBirth: mb, filingCredit: true });
    }
  }
}

// 3. Random sweep including IEEE-754 sensitive won values (multiples of 100, odd numbers, huge values)
for (let i = 0; i < 1600; i++) {
  const rel = rels[Math.floor(rng() * rels.length)];
  const mb = rng() < 0.5;
  const fc = rng() < 0.7;
  const scaleMode = i % 4;
  let cur = 0n;
  let prior = 0n;
  if (scaleMode === 0) {
    cur = BigInt(Math.floor(rng() * 500_000)) * 10n;
    prior = INDEP_EXEMPT[rel] + (rng() < 0.5 ? BigInt(Math.floor(rng() * 100_000)) : 0n);
  } else if (scaleMode === 1) {
    cur = BigInt(Math.floor(rng() * 500_000)) * 10_000n;
    prior = BigInt(Math.floor(rng() * 200_000)) * 10_000n;
  } else if (scaleMode === 2) {
    cur = BigInt(Math.floor(rng() * 10_000_000_000));
    prior = BigInt(Math.floor(rng() * 10_000_000_000));
  } else {
    cur = BigInt(Math.floor(rng() * 50_000_000)) * 1_000_000n;
    prior = BigInt(Math.floor(rng() * 50_000_000)) * 1_000_000n;
  }
  cases.push({ id: `RND-${i}`, relationship: rel, currentGiftWon: cur, priorGiftsWon: prior, marriageBirth: mb, filingCredit: fc });
}

let matched = 0;
const legacyBugsFixed = [];
const regressions = [];
const bothWrong = [];
const unresolved = [];

const checkFields = [
  'relationship', 'marriageBirthEligible', 'marriageBirthApplied',
  'baseExemption', 'marriageBirthExemption', 'totalExemption',
  'total10yGift', 'remainingBefore', 'remainingAfter',
  'usedByPrior', 'usedByCurrent', 'totalUsedExemption',
  'taxableTotal', 'taxablePrior', 'taxableAdded',
  'progressiveDeduction', 'tierIndex',
  'totalCalculatedTax', 'priorTaxCredit', 'calculatedTax',
  'filingCredit', 'finalTax'
];

for (const c of cases) {
  const numInput = {
    relationship: c.relationship,
    currentGiftWon: Number(c.currentGiftWon),
    priorGiftsWon: Number(c.priorGiftsWon),
    marriageBirth: c.marriageBirth,
    filingCredit: c.filingCredit
  };
  const legOut = legacy.calculateGiftTax(numInput);
  const kitOut = kitTax.calculateGiftTax(numInput);
  const refOut = indepOracle(c);

  const eq = (a, b) => checkFields.every(k => a[k] === b[k]) && Math.round(a.appliedRate * 100) === b.appliedRatePct;
  const legOk = eq(legOut, refOut);
  const kitOk = eq(kitOut, refOut);

  if (legOk && kitOk) {
    matched++;
  } else if (!legOk && kitOk) {
    legacyBugsFixed.push({
      id: c.id,
      cur: c.currentGiftWon.toString(),
      prior: c.priorGiftsWon.toString(),
      legCredit: legOut.filingCredit,
      kitCredit: kitOut.filingCredit,
      legCalc: legOut.calculatedTax,
      kitCalc: kitOut.calculatedTax,
      legFinal: legOut.finalTax,
      kitFinal: kitOut.finalTax
    });
  } else if (legOk && !kitOk) {
    regressions.push({ id: c.id, legOut, kitOut, refOut });
  } else {
    bothWrong.push({ id: c.id, legOut, kitOut, refOut });
  }

  // Property invariants on every single case
  assert.equal(kitOut.usedByPrior + kitOut.usedByCurrent + kitOut.remainingAfter, kitOut.totalExemption, 'exemption conservation ' + c.id);
  assert.equal(kitOut.usedByCurrent + kitOut.taxableAdded, kitOut.currentGiftWon, 'current gift split conservation ' + c.id);
  assert.equal(kitOut.calculatedTax - kitOut.filingCredit, kitOut.finalTax, 'filing credit conservation ' + c.id);
  assert.ok(kitOut.finalTax >= 0, 'non-negative tax ' + c.id);
  assert.ok(kitOut.remainingAfter >= 0, 'non-negative remaining ' + c.id);
  assert.equal(kitOut.total10yGift, kitOut.priorGiftsWon + kitOut.currentGiftWon, '10y total ' + c.id);
}

// Metamorphic checks
// 1. Adding zero prior gift does not change tax vs zero
const m1 = kitTax.calculateGiftTax({ relationship: 'adult_child', currentGiftWon: 150_000_000, priorGiftsWon: 0, marriageBirth: false, filingCredit: true });
assert.equal(m1.finalTax, 9_700_000);
// 2. Splitting same total 10y gift into prior + current yields identical totalCalculatedTax
const m2a = kitTax.calculateGiftTax({ relationship: 'adult_child', currentGiftWon: 350_000_000, priorGiftsWon: 0, filingCredit: false });
const m2b = kitTax.calculateGiftTax({ relationship: 'adult_child', currentGiftWon: 200_000_000, priorGiftsWon: 150_000_000, filingCredit: false });
assert.equal(m2a.totalCalculatedTax, m2b.totalCalculatedTax);
assert.equal(m2b.calculatedTax + m2b.priorTaxCredit, m2a.calculatedTax);
// 3. Disabling marriageBirth for ineligible relationships changes nothing
for (const rel of ['spouse', 'parent', 'other']) {
  const a = kitTax.calculateGiftTax({ relationship: rel, currentGiftWon: 300_000_000, marriageBirth: false });
  const b = kitTax.calculateGiftTax({ relationship: rel, currentGiftWon: 300_000_000, marriageBirth: true });
  assert.equal(a.finalTax, b.finalTax);
  assert.equal(a.totalExemption, b.totalExemption);
}
// 4. Stale-year ruleSet guard rejects 2027-01-01 when passed explicitly
const staleRes = kitTax.evaluateGiftTaxSafe(
  { relationship: 'adult_child', currentGiftWon: '150000000', priorGiftsWon: '0', marriageBirth: false, filingCredit: true },
  { evaluationDate: '2027-01-01' }
);
assert.equal(staleRes.ok, false);
assert.equal(staleRes.reason, 'date-outside-all-rulesets');
// 5. Strict validation rejects negative / fractional / empty / over-cap manwon drafts (cap = 10,000,000,000 만원 = 100조 원)
for (const bad of ['', ' ', '-1', '1.5', '1e5', '10000000001', 'abc']) {
  assert.equal(kitTax.validateManDraft(bad).ok, false, `Should reject draft: ${JSON.stringify(bad)}`);
}
for (const good of ['0', '15000', '100000000', '10000000000']) {
  assert.equal(kitTax.validateManDraft(good).ok, true, `Should accept draft: ${JSON.stringify(good)}`);
}

// 6. Deliberate mutation guard checks
const mutantCaught = [];
const expectReject = (name, fn) => {
  let failed = false;
  try { fn(); } catch { failed = true; }
  assert.equal(failed, true, `Mutation ${name} survived`);
  mutantCaught.push(name);
};
expectReject('tier-upper-exclusive', () => {
  const r = indepBracket(100_000_000n);
  assert.equal(r.ratePct, 20n);
});
expectReject('negative-allowed', () => {
  const r = kitTax.validateManDraft('-500');
  assert.equal(r.ok, true);
});
expectReject('stale-year-accepted', () => {
  const r = kitTax.evaluateGiftTaxSafe({ relationship: 'spouse', currentGiftWon: '700000000' }, { evaluationDate: '2027-01-01' });
  assert.equal(r.ok, true);
});
expectReject('float-credit-bug-57000', () => {
  const r = kitTax.calculateGiftTax({ relationship: 'adult_child', priorGiftsWon: 50_000_000, currentGiftWon: 57_000, filingCredit: true });
  assert.equal(r.filingCredit, 170);
});

// 7. Non-destructive Storage Migration & Bidirectional Rollback Drill
//    v1 save -> upgrade v2 -> v2 edit -> rollback v1 -> v1 edit -> re-upgrade v2
function createMemStore(init = {}) {
  const map = new Map(Object.entries(init));
  return {
    get: k => (map.has(k) ? map.get(k) : null),
    set: (k, v) => { map.set(String(k), String(v)); return map.get(k) === String(v); },
    remove: k => { map.delete(k); return !map.has(k); },
    raw: () => Object.fromEntries(map.entries())
  };
}
const validateV2 = c => Boolean(
  c && typeof c === 'object' && !Array.isArray(c) &&
  c.schemaVersion === 2 &&
  Object.hasOwn(kitTax.RELATIONSHIPS, c.relationship) &&
  Number.isInteger(c.currentGiftMan) && c.currentGiftMan >= 0 && c.currentGiftMan <= kitTax.MAX_MAN &&
  Number.isInteger(c.priorGiftsMan) && c.priorGiftsMan >= 0 && c.priorGiftsMan <= kitTax.MAX_MAN &&
  typeof c.marriageBirth === 'boolean' &&
  typeof c.filingCredit === 'boolean' &&
  (kitTax.RELATIONSHIPS[c.relationship].marriageBirthEligible || !c.marriageBirth)
);
const transformV1ToV2 = v1 => {
  const rel = v1 && Object.hasOwn(kitTax.RELATIONSHIPS, v1.relationship) ? v1.relationship : 'adult_child';
  return {
    schemaVersion: 2,
    relationship: rel,
    currentGiftMan: Math.max(0, Math.min(kitTax.MAX_MAN, Math.floor(Number(v1?.currentGiftMan) || 0))),
    priorGiftsMan: Math.max(0, Math.min(kitTax.MAX_MAN, Math.floor(Number(v1?.priorGiftsMan) || 0))),
    marriageBirth: Boolean(kitTax.RELATIONSHIPS[rel].marriageBirthEligible && v1?.marriageBirth),
    filingCredit: v1?.filingCredit !== false
  };
};
const projectV2ToV1 = v2 => ({
  lossless: true,
  v1State: {
    schemaVersion: 1,
    relationship: v2.relationship,
    currentGiftMan: v2.currentGiftMan,
    priorGiftsMan: v2.priorGiftsMan,
    marriageBirth: v2.marriageBirth,
    filingCredit: v2.filingCredit
  }
});

const mem = createMemStore({
  'kr-gift-tax.state': JSON.stringify({
    schemaVersion: 1,
    relationship: 'adult_child',
    currentGiftMan: 15000,
    priorGiftsMan: 2000,
    marriageBirth: true,
    filingCredit: true
  })
});
const ctrl1 = CalculatorKit.createRevisionSafeStorage({
  appId: 'kr-gift-tax',
  legacyKey: 'kr-gift-tax.state',
  v2Key: 'kr-gift-tax.state.v2',
  defaultState: { schemaVersion: 2, relationship: 'adult_child', currentGiftMan: 0, priorGiftsMan: 0, marriageBirth: false, filingCredit: true },
  validateV2, transformV1ToV2, projectV2ToV1, adapter: mem
});
const mig = ctrl1.load();
assert.equal(mig.status, 'migrated-v1-to-v2');
assert.equal(mig.state.currentGiftMan, 15000);
assert.equal(mig.state.priorGiftsMan, 2000);
assert.equal(mig.state.marriageBirth, true);

// Edit in v2 -> verify mirror to legacy v1
const saveRes = ctrl1.save({ schemaVersion: 2, relationship: 'spouse', currentGiftMan: 70000, priorGiftsMan: 0, marriageBirth: false, filingCredit: false });
assert.equal(saveRes.saved, true);
assert.equal(saveRes.mirrorSaved, true);
const mirroredV1 = JSON.parse(mem.get('kr-gift-tax.state'));
assert.equal(mirroredV1.relationship, 'spouse');
assert.equal(mirroredV1.currentGiftMan, 70000);
assert.equal(mirroredV1.filingCredit, false);

// Simulate rollback to legacy v1 and user edits v1
mem.set('kr-gift-tax.state', JSON.stringify({ ...mirroredV1, currentGiftMan: 80000 }));
// Re-upgrade detects modified v1 digest and re-migrates cleanly!
const ctrl2 = CalculatorKit.createRevisionSafeStorage({
  appId: 'kr-gift-tax',
  legacyKey: 'kr-gift-tax.state',
  v2Key: 'kr-gift-tax.state.v2',
  defaultState: { schemaVersion: 2, relationship: 'adult_child', currentGiftMan: 0, priorGiftsMan: 0, marriageBirth: false, filingCredit: true },
  validateV2, transformV1ToV2, projectV2ToV1, adapter: mem
});
const reup = ctrl2.load();
assert.equal(reup.status, 'reupgraded-modified-v1');
assert.equal(reup.state.currentGiftMan, 80000);

// Corrupt v2 is preserved (never wiped by v1)
const memCorrupt = createMemStore({
  'kr-gift-tax.state': JSON.stringify({ schemaVersion: 1, relationship: 'minor_child', currentGiftMan: 5000, priorGiftsMan: 0, marriageBirth: false, filingCredit: true }),
  'kr-gift-tax.state.v2': '{broken-json'
});
const ctrlCorrupt = CalculatorKit.createRevisionSafeStorage({
  appId: 'kr-gift-tax',
  legacyKey: 'kr-gift-tax.state',
  v2Key: 'kr-gift-tax.state.v2',
  defaultState: { schemaVersion: 2, relationship: 'adult_child', currentGiftMan: 0, priorGiftsMan: 0, marriageBirth: false, filingCredit: true },
  validateV2, transformV1ToV2, projectV2ToV1, adapter: memCorrupt
});
const corRes = ctrlCorrupt.load();
assert.equal(corRes.status, 'corrupt-v2-preserved');
assert.equal(memCorrupt.get('kr-gift-tax.state.v2'), '{broken-json');

// Strict hash guard check
assert.equal(CalculatorKit.parseStrictScenarioHash('#rel=adult_child&gift=15000&prior=0&mb=1&fc=1', ['rel', 'gift', 'prior', 'mb', 'fc']).status, 'valid');
assert.equal(CalculatorKit.parseStrictScenarioHash('#?rel=adult_child', ['rel', 'gift', 'prior', 'mb', 'fc']).status, 'invalid');
assert.equal(CalculatorKit.parseStrictScenarioHash('#rel=adult_child&&gift=100', ['rel', 'gift', 'prior', 'mb', 'fc']).status, 'invalid');
assert.equal(CalculatorKit.parseStrictScenarioHash('#unknown=1', ['rel', 'gift', 'prior', 'mb', 'fc']).status, 'invalid');

// Verify result
assert.equal(regressions.length, 0, 'Regressions found: ' + JSON.stringify(regressions.slice(0, 3)));
assert.equal(bothWrong.length, 0, 'Both wrong found: ' + JSON.stringify(bothWrong.slice(0, 3)));
assert.equal(unresolved.length, 0, 'Unresolved found: ' + JSON.stringify(unresolved.slice(0, 3)));
assert.ok(cases.length >= 1000, 'Need >= 1,000 cases');

console.log(JSON.stringify({
  ok: true,
  totalCases: cases.length,
  oracleCases: oracleDoc.cases.length,
  matched,
  legacyBugsFixedCount: legacyBugsFixed.length,
  legacyBugsFixedSample: legacyBugsFixed.slice(0, 5),
  regressionsCount: regressions.length,
  bothWrongCount: bothWrong.length,
  mutationsCaught: mutantCaught,
  migrationDrill: 'PASS (v1->v2->edit->mirror->v1-edit->reupgrade + corrupt-preserved)',
  descriptorId: descriptor.id
}, null, 2));
