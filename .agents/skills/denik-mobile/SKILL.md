---
name: denik-mobile
description: Pro změny mobilního rozhraní deníku, responzivity, českých a rumunských textů nebo offline cache webu.
---

# Mobilní rozhraní

Použij ponytail pro nejmenší úplnou změnu. Při zásahu do více modulů ověř vazby přes Graphify podle kořenového AGENTS.md.

V `apps/work-diary` postupuj podle `AGENTS.md` a `docs/UI-RESPONSIVE-STANDARD.md`. Převezmi vzor Financí a tokeny z `web/design-tokens.css`. Ověř hlavní akci, 44px dotykové cíle a dostupnost potvrzení při otevřené klávesnici. Uživatelova data chraň přes `data-no-i18n`.

Aktualizuj verze změněných modulů až po vstupní HTML, CSS, importy, ASSETS i CACHE v `web/sw.js`. U viditelných změn aktualizuj novinky dle AGENTS.md.

Z kořene s Playwrightem a Chromiem:

```sh
npm run build:tenant
cd apps/work-diary
npm run check:i18n
node --test tests/service-worker-cache.test.js
node scripts/test-responsive-workspace-browser.mjs
```

Ověř reálný vstup, cs → ro → cs, offline obnovení, role i chybové stavy na 320, 390, 430, 768, 1440 a 1920 px. Přilož snímky mobilu a desktopu a vypiš chybějící ověření.
