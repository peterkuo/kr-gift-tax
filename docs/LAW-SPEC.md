# LAW-SPEC: South Korea Gift Tax & 10-Year Exemption (`kr-gift-tax`)

## 1. Metadata & Effective Window
- **App Slug**: `kr-gift-tax`
- **Jurisdiction**: South Korea (KR)
- **Statute / Scheme**: Inheritance and Gift Tax Act (*상속세 및 증여세법*) Art. 53, 53-2 & 56 — 10-Year Gift Exemptions (Spouse ₩600M, Adult Child ₩50M, Minor ₩20M, Marriage/Childbirth +₩100M) & 5-Tier Progressive Rates (10%–50%)
- **Active Law Window**: `2024-01-01` to `2026-12-31`
- **Review Due (`reviewDue`)**: `2027-01-01`
- **Currency & Rounding**: KRW (₩); exact integer won (3% timely self-filing credit optional).
- **R0 Status**: `R0-VERIFIED`

## 2. Official Primary Sources
| ID | Authority | Document / Page | Official URL |
|---|---|---|---|
| S1 | National Tax Service (국세청 / NTS) | 증여세 세율표 및 증여재산공제 (배우자 6억, 성인자녀 5천만, 미성년 2천만, 혼인·출산 추가 1억) | https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?mi=2337&cntntsId=7728 |
| S2 | Ministry of Government Legislation (국가법령정보센터) | 상속세 및 증여세법 제53조·제53조의2·제56조 | https://www.law.go.kr/법령/상속세및증여세법 |

## 3. Statutory Parameters, Rules & Exact Formula

### 3.1 Input Fields & Cross-Field Guards
| Field | Type | Range / Enum | Default | Guard / Validation Rule |
|---|---|---|---|---|
| `giftAmountKrw` | integer | `>= 0` | `150000000` | Cumulative 10-year taxable gift value from same donor group in KRW. |
| `relationship` | enum | `spouse` \| `adult_child` \| `minor_child` \| `parent` \| `other_relative` | `adult_child` | Selects 10-year base exemption: `600M`, `50M`, `20M`, `50M`, or `10M`. |
| `marriageChildbirthEligible` | boolean | `true` \| `false` | `false` | Adds **`+₩100,000,000`** exemption (Art. 53-2) for gifts from lineal ascendants within ±2 years of marriage or +2 years of childbirth/adoption. |

### 3.2 Core Statutory Constants (2026)
1. **10-Year Gift Exemptions** (S1, S2):
   - Spouse: `₩600M`; Adult child: `₩50M`; Minor child: `₩20M`; Lineal ascendant: `₩50M`; Other relative: `₩10M`; Marriage/Childbirth add-on: **`+₩100M`**.
2. **5-Tier Progressive Tax Table on Tax Base (`max(0, gift - exemption)`)** (S1):
   - `<= ₩100M`: `10%` (deduction `₩0`).
   - `₩100M – ₩500M`: `20%` (deduction `₩10M`).
   - `₩500M – ₩1B`: `30%` (deduction `₩60M`).
   - `₩1B – ₩3B`: `40%` (deduction `₩160M`).
   - `> ₩3B`: `50%` (deduction `₩460M`).
3. **Self-Filing Credit**: `3%` off calculated tax when filed within 3 months of month-end of gift date.

### 3.3 Exact Calculation Algorithm
```text
EXEMPT = { spouse: 600e6, adult_child: 50e6, minor_child: 20e6, parent: 50e6, other_relative: 10e6 }
exemption = EXEMPT[relationship] + (marriageChildbirthEligible ? 100e6 : 0)
taxBase = max(0, giftAmountKrw - exemption)
if taxBase <= 100e6: tax = round0(taxBase * 0.10)
elif taxBase <= 500e6: tax = round0(taxBase * 0.20 - 10e6)
elif taxBase <= 1000e6: tax = round0(taxBase * 0.30 - 60e6)
elif taxBase <= 3000e6: tax = round0(taxBase * 0.40 - 160e6)
else: tax = round0(taxBase * 0.50 - 460e6)
```

## 4. Independent Ground-Truth Spot Checks (5 Cases)
1. **Case 1 (Adult child ₩150M without marriage credit -> base ₩100M -> 10% = ₩10,000,000)**: `giftAmountKrw=150000000, relationship=adult_child, marriageChildbirthEligible=false, exemption=50000000, taxBase=100000000, tax=10000000` (S1).
2. **Case 2 (Adult child ₩150M WITH marriage/childbirth credit -> exemption ₩150M -> ₩0 tax)**: `giftAmountKrw=150000000, relationship=adult_child, marriageChildbirthEligible=true, exemption=150000000, taxBase=0, tax=0` (S1).
3. **Case 3 (Spouse ₩600M exact -> ₩0 tax)**: `giftAmountKrw=600000000, relationship=spouse, marriageChildbirthEligible=false, exemption=600000000, taxBase=0, tax=0` (S1).
4. **Case 4 (Adult child ₩350M -> base ₩300M -> 20% - ₩10M = ₩50,000,000)**: `giftAmountKrw=350000000, relationship=adult_child, marriageChildbirthEligible=false, exemption=50000000, taxBase=300000000, tax=50000000` (S1).
5. **Case 5 (Minor child ₩20M exact -> ₩0 tax)**: `giftAmountKrw=20000000, relationship=minor_child, marriageChildbirthEligible=false, exemption=20000000, taxBase=0, tax=0` (S2).

## 5. Uncertainties & Open Questions
- None.

## 6. Change Verification Gate Log
| Date | Verified By | Status | Summary | Sources Checked |
|---|---|---|---|---|
| 2026-12-31 | codex-law-backfill | `verified-enacted-in-force` | Verified Korean Gift Tax 10-year exemptions (including Art. 53-2 ₩100M marriage/childbirth credit) and 5-tier progressive rates (10%–50%) across 5 independent spot checks before runtime audit. | S1, S2 |
| 2026-12-31 | R0 Auditor P2-T1-B6 | `verified-enacted-in-force` | Blind runtime audit of `tax.js` matched all 2026 exemptions, Art. 53-2 ₩100M credit, 5-tier brackets, 3% filing credit, and all 5 spot checks; upgraded to R0-VERIFIED. | S1, S2 |
