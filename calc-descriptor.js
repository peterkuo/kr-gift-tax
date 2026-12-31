'use strict';
// Auto-generated calculator-kit descriptor payload for classic script & CommonJS adapters.
(function (root) {
  const descriptor = Object.freeze({
  "schemaVersion": "1.0.0",
  "id": "kr-gift-tax",
  "revision": "1.0.0",
  "mode": "production",
  "templates": [
    "A",
    "D"
  ],
  "crossPeriodPolicy": "eventDate",
  "LAW_META": {
    "region": "KR",
    "jurisdiction": "KR-National",
    "taxYear": "2024-2026",
    "effectiveFrom": "2024-01-01",
    "effectiveTo": "2026-12-31",
    "reviewDue": "2027-01-01",
    "authority": "National Tax Service (국세청) · Ministry of Government Legislation (국가법령정보센터)",
    "officialUrl": "https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?mi=2337&cntntsId=7728",
    "checkedAt": "2026-12-31",
    "timeZone": "Asia/Seoul",
    "sources": [
      "S1: NTS (국세청) 증여세 세율표 및 증여재산공제 — https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?mi=2337&cntntsId=7728",
      "S2: Inheritance and Gift Tax Act (상속세 및 증여세법) Art. 53, 53-2, 56 (applying Art. 26 progressive rates), 69 — https://www.law.go.kr/법령/상속세및증여세법",
      "Korean tax rounding convention: floor truncation below 1 KRW (원단위 미만 절사) on calculated tax and 3% filing credit."
    ],
    "exclusions": [
      "Excludes generation-skipping surcharges (세대생략 할증 30% / 40%), debt-encumbered gifts (부담부증여), and real-estate / unlisted-stock valuation rules.",
      "Does not apply the National Treasury Fund Management Act Art. 47 final 10-KRW payment truncation to sub-10-KRW simulations; outputs exact integer KRW."
    ],
    "assumptions": [
      "10-year cumulative taxable gift value from the same donor group (lineal ascendants such as father and mother combined as one group) in integer KRW.",
      "Marriage / Childbirth +100,000,000 KRW exemption (Art. 53-2) applies only to gifts from lineal ascendants (adult_child or minor_child recipient).",
      "Enum value 'other' maps to 'other_relative' in docs/LAW-SPEC.md to preserve compatibility with existing URL fragments and saved browser state."
    ]
  },
  "ruleSets": [
    {
      "id": "kr-gift-tax-2024-2026",
      "from": "2024-01-01",
      "toExclusive": "2027-01-01",
      "paramsRef": "kr2026"
    }
  ],
  "format": {
    "currency": "KRW",
    "moneyDigits": 0,
    "decimal": ".",
    "group": ",",
    "date": "YYYY-MM-DD",
    "rounding": "FLOOR"
  },
  "inputs": [
    {
      "id": "relationship",
      "type": "enum",
      "options": [
        "spouse",
        "adult_child",
        "minor_child",
        "parent",
        "other"
      ],
      "default": "adult_child",
      "privacy": "public",
      "required": true
    },
    {
      "id": "currentGiftWon",
      "type": "money",
      "min": "0",
      "max": "100000000000000",
      "default": "0",
      "allowGrouping": true,
      "privacy": "private",
      "required": true
    },
    {
      "id": "priorGiftsWon",
      "type": "money",
      "min": "0",
      "max": "100000000000000",
      "default": "0",
      "allowGrouping": true,
      "privacy": "private",
      "required": true
    },
    {
      "id": "marriageBirth",
      "type": "boolean",
      "default": false,
      "privacy": "private",
      "required": true
    },
    {
      "id": "filingCredit",
      "type": "boolean",
      "default": true,
      "privacy": "public",
      "required": true
    }
  ],
  "presets": [
    {
      "id": "marriage-gift-150m",
      "kind": "synthetic",
      "values": {
        "relationship": "adult_child",
        "currentGiftWon": "150000000",
        "priorGiftsWon": "0",
        "marriageBirth": true,
        "filingCredit": true
      }
    },
    {
      "id": "spouse-limit-600m",
      "kind": "synthetic",
      "values": {
        "relationship": "spouse",
        "currentGiftWon": "600000000",
        "priorGiftsWon": "0",
        "marriageBirth": false,
        "filingCredit": true
      }
    }
  ],
  "params": {
    "kr2026": {
      "maxWon": "100000000000000",
      "marriageBirthBonusWon": "100000000",
      "filingCreditRatePct": "3",
      "relationships": {
        "spouse": {
          "exemption": "600000000",
          "marriageBirthEligible": false
        },
        "adult_child": {
          "exemption": "50000000",
          "marriageBirthEligible": true
        },
        "minor_child": {
          "exemption": "20000000",
          "marriageBirthEligible": true
        },
        "parent": {
          "exemption": "50000000",
          "marriageBirthEligible": false
        },
        "other": {
          "exemption": "10000000",
          "marriageBirthEligible": false
        }
      },
      "progressiveTiers": [
        {
          "upTo": "100000000",
          "rateNum": "10"
        },
        {
          "upTo": "500000000",
          "rateNum": "20"
        },
        {
          "upTo": "1000000000",
          "rateNum": "30"
        },
        {
          "upTo": "3000000000",
          "rateNum": "40"
        },
        {
          "upTo": null,
          "rateNum": "50"
        }
      ],
      "deductionTable": [
        {
          "min": "0",
          "max": "100000000",
          "value": "0",
          "tierIndex": "0"
        },
        {
          "min": "100000001",
          "max": "500000000",
          "value": "10000000",
          "tierIndex": "1"
        },
        {
          "min": "500000001",
          "max": "1000000000",
          "value": "60000000",
          "tierIndex": "2"
        },
        {
          "min": "1000000001",
          "max": "3000000000",
          "value": "160000000",
          "tierIndex": "3"
        },
        {
          "min": "3000000001",
          "max": null,
          "value": "460000000",
          "tierIndex": "4"
        }
      ]
    }
  },
  "nodes": [
    {
      "id": "checkedCurrentWon",
      "op": "round.clamp",
      "args": [
        "$in.currentGiftWon"
      ],
      "hardMin": {
        "int": "0"
      },
      "hardMax": "$p.maxWon",
      "errorField": "currentGiftWon"
    },
    {
      "id": "checkedPriorWon",
      "op": "round.clamp",
      "args": [
        "$in.priorGiftsWon"
      ],
      "hardMin": {
        "int": "0"
      },
      "hardMax": "$p.maxWon",
      "errorField": "priorGiftsWon"
    },
    {
      "id": "baseExemption",
      "op": "lookup.exact",
      "args": [
        "$p.relationships",
        "$in.relationship"
      ],
      "field": "exemption",
      "errorField": "relationship"
    },
    {
      "id": "marriageBirthEligible",
      "op": "lookup.exact",
      "args": [
        "$p.relationships",
        "$in.relationship"
      ],
      "field": "marriageBirthEligible",
      "errorField": "relationship"
    },
    {
      "id": "marriageBirthApplied",
      "op": "logic.and",
      "args": [
        "$n.marriageBirthEligible",
        "$in.marriageBirth"
      ]
    },
    {
      "id": "marriageBirthExemption",
      "op": "logic.if",
      "args": [
        "$n.marriageBirthApplied",
        "$p.marriageBirthBonusWon",
        {
          "int": "0"
        }
      ]
    },
    {
      "id": "totalExemption",
      "op": "math.add",
      "args": [
        "$n.baseExemption",
        "$n.marriageBirthExemption"
      ]
    },
    {
      "id": "total10yGift",
      "op": "math.add",
      "args": [
        "$n.checkedPriorWon",
        "$n.checkedCurrentWon"
      ]
    },
    {
      "id": "rawRemainingBefore",
      "op": "math.sub",
      "args": [
        "$n.totalExemption",
        "$n.checkedPriorWon"
      ]
    },
    {
      "id": "remainingBefore",
      "op": "math.max",
      "args": [
        {
          "int": "0"
        },
        "$n.rawRemainingBefore"
      ]
    },
    {
      "id": "rawRemainingAfter",
      "op": "math.sub",
      "args": [
        "$n.totalExemption",
        "$n.total10yGift"
      ]
    },
    {
      "id": "remainingAfter",
      "op": "math.max",
      "args": [
        {
          "int": "0"
        },
        "$n.rawRemainingAfter"
      ]
    },
    {
      "id": "usedByPrior",
      "op": "math.min",
      "args": [
        "$n.checkedPriorWon",
        "$n.totalExemption"
      ]
    },
    {
      "id": "usedByCurrent",
      "op": "math.min",
      "args": [
        "$n.checkedCurrentWon",
        "$n.remainingBefore"
      ]
    },
    {
      "id": "totalUsedExemption",
      "op": "math.add",
      "args": [
        "$n.usedByPrior",
        "$n.usedByCurrent"
      ]
    },
    {
      "id": "rawTaxableTotal",
      "op": "math.sub",
      "args": [
        "$n.total10yGift",
        "$n.totalExemption"
      ]
    },
    {
      "id": "taxableTotal",
      "op": "math.max",
      "args": [
        {
          "int": "0"
        },
        "$n.rawTaxableTotal"
      ]
    },
    {
      "id": "rawTaxablePrior",
      "op": "math.sub",
      "args": [
        "$n.checkedPriorWon",
        "$n.totalExemption"
      ]
    },
    {
      "id": "taxablePrior",
      "op": "math.max",
      "args": [
        {
          "int": "0"
        },
        "$n.rawTaxablePrior"
      ]
    },
    {
      "id": "rawTaxableAdded",
      "op": "math.sub",
      "args": [
        "$n.taxableTotal",
        "$n.taxablePrior"
      ]
    },
    {
      "id": "taxableAdded",
      "op": "math.max",
      "args": [
        {
          "int": "0"
        },
        "$n.rawTaxableAdded"
      ]
    },
    {
      "id": "totalBracket",
      "op": "tier.progressive",
      "args": [
        "$n.taxableTotal",
        "$p.progressiveTiers"
      ],
      "rateDenominator": 100,
      "roundAt": "total",
      "rounding": "FLOOR"
    },
    {
      "id": "priorBracket",
      "op": "tier.progressive",
      "args": [
        "$n.taxablePrior",
        "$p.progressiveTiers"
      ],
      "rateDenominator": 100,
      "roundAt": "total",
      "rounding": "FLOOR"
    },
    {
      "id": "rawDeductionWon",
      "op": "lookup.range",
      "args": [
        "$p.deductionTable",
        "$n.taxableTotal"
      ],
      "field": "value"
    },
    {
      "id": "rawTierIndex",
      "op": "lookup.range",
      "args": [
        "$p.deductionTable",
        "$n.taxableTotal"
      ],
      "field": "tierIndex"
    },
    {
      "id": "hasCurrentGift",
      "op": "logic.gt",
      "args": [
        "$n.checkedCurrentWon",
        {
          "int": "0"
        }
      ]
    },
    {
      "id": "hasTaxableTotal",
      "op": "logic.gt",
      "args": [
        "$n.taxableTotal",
        {
          "int": "0"
        }
      ]
    },
    {
      "id": "hasActiveTax",
      "op": "logic.and",
      "args": [
        "$n.hasCurrentGift",
        "$n.hasTaxableTotal"
      ]
    },
    {
      "id": "totalCalculatedTax",
      "op": "logic.if",
      "args": [
        "$n.hasCurrentGift",
        "$n.totalBracket",
        {
          "int": "0"
        }
      ]
    },
    {
      "id": "priorTaxCredit",
      "op": "logic.if",
      "args": [
        "$n.hasCurrentGift",
        "$n.priorBracket",
        {
          "int": "0"
        }
      ]
    },
    {
      "id": "rawDiffTax",
      "op": "math.sub",
      "args": [
        "$n.totalBracket",
        "$n.priorBracket"
      ]
    },
    {
      "id": "posDiffTax",
      "op": "math.max",
      "args": [
        {
          "int": "0"
        },
        "$n.rawDiffTax"
      ]
    },
    {
      "id": "calculatedTax",
      "op": "logic.if",
      "args": [
        "$n.hasCurrentGift",
        "$n.posDiffTax",
        {
          "int": "0"
        }
      ]
    },
    {
      "id": "rawFilingCredit",
      "op": "math.mulDivRound",
      "args": [
        "$n.calculatedTax",
        "$p.filingCreditRatePct",
        {
          "int": "100"
        }
      ],
      "rounding": "FLOOR"
    },
    {
      "id": "filingCredit",
      "op": "logic.if",
      "args": [
        "$in.filingCredit",
        "$n.rawFilingCredit",
        {
          "int": "0"
        }
      ]
    },
    {
      "id": "rawFinalTax",
      "op": "math.sub",
      "args": [
        "$n.calculatedTax",
        "$n.filingCredit"
      ]
    },
    {
      "id": "finalTax",
      "op": "math.max",
      "args": [
        {
          "int": "0"
        },
        "$n.rawFinalTax"
      ]
    },
    {
      "id": "appliedRatePct",
      "op": "logic.if",
      "args": [
        "$n.hasActiveTax",
        "$n.totalBracket.marginalRateNum",
        {
          "int": "0"
        }
      ]
    },
    {
      "id": "progressiveDeduction",
      "op": "logic.if",
      "args": [
        "$n.hasActiveTax",
        "$n.rawDeductionWon",
        {
          "int": "0"
        }
      ]
    },
    {
      "id": "tierIndex",
      "op": "logic.if",
      "args": [
        "$n.hasActiveTax",
        "$n.rawTierIndex",
        {
          "int": "-1"
        }
      ]
    },
    {
      "id": "rawEffectiveRateBps",
      "op": "math.mulDivRound",
      "args": [
        "$n.finalTax",
        {
          "int": "10000"
        },
        "$n.checkedCurrentWon"
      ],
      "rounding": "HALF_UP"
    },
    {
      "id": "effectiveRateBps",
      "op": "logic.if",
      "args": [
        "$n.hasCurrentGift",
        "$n.rawEffectiveRateBps",
        {
          "int": "0"
        }
      ]
    }
  ],
  "outputs": [
    {
      "id": "currentGiftWon",
      "ref": "$n.checkedCurrentWon",
      "type": "money"
    },
    {
      "id": "priorGiftsWon",
      "ref": "$n.checkedPriorWon",
      "type": "money"
    },
    {
      "id": "total10yGift",
      "ref": "$n.total10yGift",
      "type": "money"
    },
    {
      "id": "marriageBirthEligible",
      "ref": "$n.marriageBirthEligible",
      "type": "boolean"
    },
    {
      "id": "marriageBirthApplied",
      "ref": "$n.marriageBirthApplied",
      "type": "boolean"
    },
    {
      "id": "baseExemption",
      "ref": "$n.baseExemption",
      "type": "money"
    },
    {
      "id": "marriageBirthExemption",
      "ref": "$n.marriageBirthExemption",
      "type": "money"
    },
    {
      "id": "totalExemption",
      "ref": "$n.totalExemption",
      "type": "money"
    },
    {
      "id": "remainingBefore",
      "ref": "$n.remainingBefore",
      "type": "money"
    },
    {
      "id": "remainingAfter",
      "ref": "$n.remainingAfter",
      "type": "money"
    },
    {
      "id": "usedByPrior",
      "ref": "$n.usedByPrior",
      "type": "money"
    },
    {
      "id": "usedByCurrent",
      "ref": "$n.usedByCurrent",
      "type": "money"
    },
    {
      "id": "totalUsedExemption",
      "ref": "$n.totalUsedExemption",
      "type": "money"
    },
    {
      "id": "taxableTotal",
      "ref": "$n.taxableTotal",
      "type": "money"
    },
    {
      "id": "taxablePrior",
      "ref": "$n.taxablePrior",
      "type": "money"
    },
    {
      "id": "taxableAdded",
      "ref": "$n.taxableAdded",
      "type": "money"
    },
    {
      "id": "appliedRatePct",
      "ref": "$n.appliedRatePct",
      "type": "integer",
      "unit": "%"
    },
    {
      "id": "progressiveDeduction",
      "ref": "$n.progressiveDeduction",
      "type": "money"
    },
    {
      "id": "tierIndex",
      "ref": "$n.tierIndex",
      "type": "integer"
    },
    {
      "id": "totalCalculatedTax",
      "ref": "$n.totalCalculatedTax",
      "type": "money"
    },
    {
      "id": "priorTaxCredit",
      "ref": "$n.priorTaxCredit",
      "type": "money"
    },
    {
      "id": "calculatedTax",
      "ref": "$n.calculatedTax",
      "type": "money"
    },
    {
      "id": "filingCredit",
      "ref": "$n.filingCredit",
      "type": "money"
    },
    {
      "id": "finalTax",
      "ref": "$n.finalTax",
      "type": "money"
    },
    {
      "id": "effectiveRateBps",
      "ref": "$n.effectiveRateBps",
      "type": "decimal",
      "scale": 2,
      "unit": "%"
    }
  ],
  "layout": {
    "blocks": [
      {
        "type": "header"
      },
      {
        "type": "kpi",
        "refs": [
          "remainingAfter",
          "finalTax"
        ]
      },
      {
        "type": "quickInputs"
      },
      {
        "type": "breakdown"
      },
      {
        "type": "actions"
      },
      {
        "type": "sources"
      }
    ],
    "mobileTabs": [
      "result",
      "input",
      "detail"
    ]
  },
  "privacy": {
    "storage": "optIn",
    "share": "none",
    "shareFields": [],
    "allowSensitiveShare": false
  },
  "oracles": {
    "manifest": "tools/oracles/index.json",
    "required": [
      "KR-GIFT-SPEC-C1-ADULT-150M-NOMB",
      "KR-GIFT-SPEC-C2-ADULT-150M-MB",
      "KR-GIFT-SPEC-C3-SPOUSE-600M-EXACT",
      "KR-GIFT-SPEC-C4-ADULT-350M-TIER2",
      "KR-GIFT-SPEC-C5-MINOR-20M-EXACT",
      "KR-GIFT-SPOUSE-700M-CREDIT",
      "KR-GIFT-MINOR-50M-NOCREDIT",
      "KR-GIFT-OTHER-20M-MB-IGNORED",
      "KR-GIFT-PARENT-150M-MB-IGNORED",
      "KR-GIFT-AGG-PRIOR-100M-CUR-100M",
      "KR-GIFT-BRACKET-500M-TIER2",
      "KR-GIFT-BRACKET-1B-TIER3",
      "KR-GIFT-BRACKET-3B-TIER4",
      "KR-GIFT-BRACKET-4B-TIER5",
      "KR-GIFT-FLOAT-FIX-57000"
    ]
  },
  "acceptance": {
    "capabilities": [
      "amount",
      "boundary",
      "field"
    ],
    "print": false,
    "offline": true
  }
});
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = descriptor;
  } else {
    root.CalculatorDescriptor = descriptor;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
