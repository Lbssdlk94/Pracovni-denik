# Pracovní deník 2.0

Společný zdroj existujícího pracovního deníku a oddělené centrální administrace. Neobsahuje provozní databáze ani tajné hodnoty.

- `apps/work-diary` – pracovní aplikace, jedna samostatná DB/R2/origin na firmu.
- `apps/super-admin` – registr firem, profese, platformové tarify a licence, TOTP a audit.
- `packages/platform` – společná pravidla modulů a šablony.
- `db`, `drizzle` – výhradně metadata Super Admina; pracovní schéma zůstává u pracovní aplikace.

Použití a hranice architektury: [docs/PLATFORMA-A-PROVOZ.md](docs/PLATFORMA-A-PROVOZ.md).

## iPhone a Apple Watch

Poslední ověřená IPA: [iPhone a Apple Watch 0.8.5 (14)](docs/IPHONE-0.8.5-2026-11-20.md), včetně všech změn 0.8.4 a [nového servisního protokolu](docs/IOS-SERVICE-PROTOCOL-2026-11-20.md). Úplné sestavení prošlo 135 jednotkovými a 52 UI testy; soubor, kontrolní součty a podmínky aktivace serveru jsou v dokumentu vydání.

## Vývoj

`npm ci`, `npm run check`, `npm test`, `npm run build`, `npm run build:tenant`, `npm run test:tenant`.

Skutečný izolovaný D1/R2: `npm run test:worker`, `node scripts/test-tenant-policy-worker.mjs`, pracovní `test:administrator-worker`, `test:planning-worker`, `test:operations-worker`.

Izolované prohlížečové testy vyžadují Playwright a Chromium: `node apps/super-admin/tests/admin-browser.cjs`. Testovací HTTP server je pouze na loopbacku a není součástí nasazeného Workeru. `npm run preview` rovněž spouští výhradně izolovaná testovací data.

Super Admin se publikuje z kořenového buildu podle kořenového `.openai/hosting.json`. Firemní aplikaci na tento projekt nepublikovat. Její instalační balíček vznikne přes `node scripts/prepare-company.mjs`; nová instalace musí získat vlastní Sites ID, DB/R2 a nové klíče. Existující migrace každé instalace zachovat.

Individuální měření dopravy/práce a člověkohodin na zakázkách, propojení s docházkou, opravy, oprávnění a offline fronta: [popis a bezpečné nasazení](docs/JOB-PERSON-HOURS-2026-11-19.md). iOS lze zkontrolovat ručním během `iphone.yml` s `checks_only=true` bez vytvoření IPA.

Odhad dokončení zakázek v procentech a barevný denní posun s výchozí hranicí 20 procentních bodů: [použití, nasazení a příprava SwiftUI bez IPA](docs/JOB-COMPLETION-2026-11-19.md).

## Graphify pro vývojáře a Codex

V kořeni repozitáře s Pythonem 3.12, Bashem a npm spusť při prvním použití

```bash
python3 -m venv .venv-graphify
source .venv-graphify/bin/activate
python -m pip install -r tools/graphify-requirements.txt
npm run graphify
graphify explain "jobs-ui.js"
```

V dalším terminálu stačí prostředí znovu aktivovat a mapu obnovit přes `npm run graphify`.
Otevři `graphify-out/graph.html` pro přehled skupin. Jednotlivé vazby najdeš přes CLI nad `graph.json`, souhrn v `GRAPH_REPORT.md`. Soubor `revision.txt` označuje výchozí commit, místní změny sleduj zvlášť.

Skript čte pracovní verze souborů evidovaných Gitem ve vybraných složkách webu, workerů, iOS, sdílených balíčků a databázových schémat. Nový soubor zahrne až po git add. Vynechává vybrané externí knihovny, testy i provozní data. Používá statickou analýzu bez účtu a bez volání jazykového modelu. Část vazeb odhaduje. Zejména u Swiftu může parser některé symboly vynechat.

GitHub Actions mapu znovu sestaví a zkontroluje při pull requestu do main a po každém zápisu do main. Výstupy ze serveru se nepublikují ani nearchivují. Lokální mapu obnov po stažení změn.
