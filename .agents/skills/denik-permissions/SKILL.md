---
name: denik-permissions
description: Při změnách rolí, přihlášení, viditelnosti zakázek, cen a oprávnění k zápisu mezi firmami nebo odděleními.
---

# Rozsah přístupu

Použij ponytail pro nejmenší úplnou změnu. Při zásahu do více modulů ověř vazby přes Graphify podle kořenového AGENTS.md.

V `apps/work-diary` sleduj cestu z `worker/api.js` do konkrétní obsluhy a přes `worker/workspace-context.js` a `worker/workspace-policy.js`. Rozhodnutí musí platit na serveru i při přímém požadavku. Názvy SQL sloupců v predikátech vybírej pouze ze serverových konstant.

Sestav matici role × oddělení × přiřazení × čtení/zápis podle existující politiky. Pokryj vlastní i cizí záznam, režim pouze ke čtení, uživatele bez relace a neoprávněné změny skladů. Ověř, že zamítnutá operace nezmění data ani neodhalí cizí hodnoty. U klienta kontroluj i skryté údaje v odpovědi API.

```sh
node --test tests/local-auth.test.js tests/virtual-company.test.js
```

Doplň cílené testy dotčené obsluhy a výsledek popiš podle rolí.
