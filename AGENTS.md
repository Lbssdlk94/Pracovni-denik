# Orientace v Pracovním deníku

Při změnách přes více modulů použij Graphify k dohledání závislostí. Postup instalace je v README. Pokud mapa chybí, změnil se HEAD oproti graphify-out/revision.txt nebo se změnily zdroje, spusť v aktivním prostředí z kořene `npm run graphify`. Zkus například `graphify explain "jobs-ui.js"`. Nalezené vazby ověř ve zdrojích, zejména u dynamických importů a Swiftu. Pokud nástroj není dostupný, pokračuj přímo v kódu.

Mapu a lokální prostředí ponech mimo Git i nasazení. Respektuj také pravidla v apps/work-diary/AGENTS.md.

## Agent Skills

Při programování použij $ponytail a podle úlohy načti příslušný SKILL.md z .agents/skills. Zachovej požadovaný rozsah, ověření, oprávnění a pravidla nejbližšího AGENTS.md. Pro přehled importů použij Graphify podle postupu výše.

$denik-cloudflare pro Workers, $denik-mobile pro rozhraní, $denik-database pro data, $denik-company pro simulaci firmy a $denik-permissions pro oprávnění.

Pro stručný výsledek všech testů deníku spusť z kořene `(cd apps/work-diary && python3 ../../tools/skills/summary.py tests/*.test.js)`. Při chybě nebo přeskočeném testu zůstává celý výpis. Při diagnostice používej plné výstupy. Pokud stačí krátká ID a názvy změn, použij `git log -5 --oneline`.
