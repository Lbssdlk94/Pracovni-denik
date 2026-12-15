---
name: denik-company
description: Při simulaci virtuální firmy, směn, výjezdů, zásob, měsíční uzávěrky a opakovaných offline požadavků v deníku.
---

# Virtuální firma

Použij ponytail pro nejmenší úplnou změnu. Při zásahu do více modulů ověř vazby přes Graphify podle kořenového AGENTS.md.

Použij pouze izolovaná data z `apps/work-diary/tests/fixtures.mjs`. Pracuj s lokálním Workerem a náhradami poskytovatelů. S Node 24, Playwrightem a oběma prohlížeči spusť z kořene:

```sh
npm run build:tenant
(cd apps/work-diary && node --test tests/virtual-company.test.js tests/service-worker-cache.test.js tests/local-auth.test.js && node scripts/test-company-month.mjs)
node qa/browser/virtual-company.mjs chromium
node qa/browser/virtual-company.mjs webkit
```

Při přidání scénáře uveď roli a výchozí stav. Po zápisu zopakuj požadavek s původním ID i se změněným obsahem. Ověř odpověď, počet záznamů, zůstatky a verzi po konfliktu. U měsíce prověř blokaci nevyřízenou opravou i dvojí uzavření. Shrň zvlášť denní, měsíční a prohlížečové výsledky.
