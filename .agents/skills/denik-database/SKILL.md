---
name: denik-database
description: Při změně databázového schématu Drizzle, migrací SQLite/D1, transakcí nebo výkonu SQL v Pracovním deníku.
---

# Změna firemní databáze

Použij ponytail pro nejmenší úplnou změnu. Při zásahu do více modulů ověř vazby přes Graphify podle kořenového AGENTS.md.

V `apps/work-diary` porovnej `db/schema.js`, `drizzle.config.js`, poslední SQL migraci a dotčené dotazy ve workeru. Jen u změny schématu spusť `npm run db:generate`. Prověř rozdíl SQL, journalu a snapshotu. Změny přidávej aditivně. Historické migrace ponech beze změny.

Na izolované SQLite připrav prázdnou databázi i předchozí verzi se syntetickými řádky. Ověř instalaci od začátku i přechod s daty, indexy, zachování hodnot a odmítnutí zastaralého zápisu. U hromadných dotazů měř počet dotazů i parametrů.

```sh
node --test tests/performance-audit.test.js tests/virtual-company.test.js
```

Přidej test změněného dotazu. Popiš očekávaný dopad migrace a plán obnovy. Pro test nepoužívej živou D1.
