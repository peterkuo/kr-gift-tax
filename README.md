# KR 10-Yr Gift Tax Calc (증여세 10년 비과세 계산기)

A 100% local, offline-ready South Korea 10-Year Gift Tax Exemption & Progressive Bracket Calculator for phones, tablets, and desktop browsers.

- **Region**: South Korea (`KR`, Inheritance and Gift Tax Act — 상속세 및 증여세법, 2026 constants)
- **Public directory**: [App directory](https://peterkuo.github.io/webApps/)
- **Live site** (pending GH publisher release): `https://peterkuo.github.io/kr-gift-tax/`

## Features

- **10-Year Exemption Tracking (Art. 53)**: Spouse (₩600M), Adult Child / Descendant (₩50M), Minor Child / Descendant (₩20M), Parents / Lineal Ascendant (₩50M), Other Relatives (₩10M).
- **Marriage / Childbirth Extra Exemption (Art. 53-2)**: +₩100M lifetime limit for gifts from lineal ascendants (parents/grandparents) within ±2 years of marriage registration or within 2 years of childbirth/adoption.
- **10-Year Aggregation & Progressive Brackets (Art. 26)**: Combines prior 10-year gifts from the same donor group, computes 5-tier progressive gift tax (10%–50%), deducts prior-tax credit, and applies the optional **3% on-time filing credit (Art. 69)**.
- **Zero Upload & Shareable Hash State**: All calculations run locally; shareable links store parameters strictly in the URL `#` fragment.
- **Disclaimer**: For reference simulation only. Not formal legal or tax advice.

## Page views

On the official site, [GoatCounter](https://www.goatcounter.com/help/privacy) counts online page visits under the fixed path `/kr-gift-tax/`. The request uses a fixed title and a random cache buster, excluding URL parameters, fragments, user input, and actions. Local previews, offline launches, and downloaded files skip counting.

## Updates and offline use

Browser tabs check for a new release on load. An installed app keeps a separate copy; use **? → Check for updates and install** to upgrade. Press Ctrl+S, ⌘S, or **? → Download offline HTML** to save a standalone single-file copy.

Language defaults to Korean (`ko`) when the browser's primary language is Korean, and English (`en`) otherwise (with a language switcher inside **?**).

## Development

Use Node.js 22.15+ or 24+ and Git. Run from the project root:

```sh
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/preview.mjs
```

## Author and license

I write under the pen name TaiOne, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

[MIT License](LICENSE) · [Handoff](docs/HANDOFF.md)
