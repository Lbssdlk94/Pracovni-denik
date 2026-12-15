---
name: denik-cloudflare
description: Při úpravě sestavení nebo nasazení Pracovního deníku na Cloudflare Workers, vazeb D1/R2 nebo kontroly dostupnosti.
---

# Ověření Workers

Použij ponytail pro nejmenší úplnou změnu. Při zásahu do více modulů ověř vazby přes Graphify podle kořenového AGENTS.md.

Z kořene ověř cíl podle `.github/workflows/qa.yml`. Odděl platformu správce od konkrétní firmy. Porovnej vazby s `apps/work-diary/wrangler.toml` a vstupem `apps/work-diary/worker/api.js`. Nezapisuj hodnoty tajných klíčů do výstupů.

S Node 24 a závislostmi z obou lockfilů spusť izolovaný build:

```sh
npm run build:tenant
(cd apps/work-diary && node scripts/build-cloudflare-test.mjs)
```

U úprav startu ověř s nainstalovaným Chromiem `node qa/browser/startup.mjs`. Build neprokazuje funkčnost nasazení. Při požadovaném vydání zkontroluj správnou revizi, výsledek publish a dostupnost cílové služby. Vypiš odděleně výsledek sestavení, nasazení a kontroly zdraví.
