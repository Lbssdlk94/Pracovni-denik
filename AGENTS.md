# Orientace v Pracovním deníku

Při změnách přes více modulů použij Graphify k dohledání závislostí. Postup instalace je v README. Pokud mapa chybí, změnil se HEAD oproti graphify-out/revision.txt nebo se změnily zdroje, spusť v aktivním prostředí z kořene `npm run graphify`. Zkus například `graphify explain "jobs-ui.js"`. Nalezené vazby ověř ve zdrojích, zejména u dynamických importů a Swiftu. Pokud nástroj není dostupný, pokračuj přímo v kódu.

Mapu a lokální prostředí ponech mimo Git i nasazení. Respektuj také pravidla v apps/work-diary/AGENTS.md.
