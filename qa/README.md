# Ověření Pracovního deníku

GitHub Actions spouští při změnách v hlavní větvi i při pull requestech simulaci firmy, prohlížeče a měření rychlosti. Z kořene v Node 24 lze stejnou sadu spustit příkazy

```bash
npm ci
npm ci --prefix apps/work-diary
npm run build:tenant
(cd apps/work-diary && node --test tests/virtual-company.test.js tests/service-worker-cache.test.js tests/local-auth.test.js && node scripts/test-company-month.mjs)
npx playwright install --with-deps chromium webkit
node qa/browser/startup.mjs
node qa/browser/virtual-company.mjs chromium
node qa/browser/virtual-company.mjs webkit
npm ci --prefix qa/lighthouse --ignore-scripts
npm test --prefix qa/lighthouse
```

Denní scénář pracuje s fiktivní posádkou, kontroluje čas i zásoby a porovnává PDF s přílohou zachycenou v paměti. Měsíční simulace má vlastní lokální Worker. Test prohlížeče přepíná mezi dvěma lokálními adresami s předem nastavenými rolemi. Přihlášení heslem ověřují samostatné testy local-auth. WebKit simuluje mobilní rozměry. Snímky chyb v Actions se mažou po pěti dnech.

Lighthouse měří třikrát vstupní stránku se simulovanou odpovědí nepřihlášeného uživatele. Souhrn obsahuje medián a rozdíl proti qa/lighthouse/baseline.json. Limity LCP a objemu stažených dat jsou závazné. Výsledky mobile.json zůstávají v Actions 30 dní.

## Cloudflare

Po úspěšném běhu na main, který změnil web nebo Worker, se ověří ještě Graphify a sestavení pro Cloudflare. Předání do existující větve migration/cloudflare-test-9e80f6c vyžaduje aktuální main a posun vpřed. Při změně databázových podkladů, wrangler.toml nebo instalačního buildu se automatické vydání zastaví. Workflow neprovádí vzdálené migrace. Ověří stav Workers Builds a poté odpověď API.

Proměnná CLOUDFLARE_AUTO_PUBLISH=false vypíná automatické vydání. Ručně lze po kontrole migrací spustit v Actions „Virtuální firma a výkon“ na main s volbou publish. Vydání mimo tento postup není blokováno.

## Dostupnost

Upptime na main kontroluje každých pět minut sdílený web a jeho API, Dr. Závlahu a Dr. Garden. Skutečný čas běhu řídí GitHub. Výsledky najdeš v souhrnu běhu Upptime. Při incidentu sleduj Issues. Změny v historii měření zůstávají v dočasné pracovní kopii. Volitelná ADMIN_MONITOR_URL sleduje jen vstupní bránu administrace bez přihlášení. Použij pouze adresu, která může být veřejná.
