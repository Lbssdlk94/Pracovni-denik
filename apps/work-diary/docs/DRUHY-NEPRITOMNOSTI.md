# Druhy nepřítomnosti

V části **Docházka → Požádat o volno** vyberte dovolenou, nemocenskou, návštěvu
lékaře, ošetřování člena rodiny (OČR), osobní, neplacené nebo náhradní volno.
Pro ostatní situace je volba **Jiná nepřítomnost**.

- Nemocenská a OČR předvyplní **Celé dny**. Zadejte první a poslední den
  včetně. Při evidenci návštěvy lékaře jsou předvyplněné **Přesné hodiny**:
  zadejte jen skutečný interval. Časy odpovídají docházce v Praze.
- O vlastní volno mohou požádat všechny role: vlastník, vedoucí provozu, správce, pracovník i čtenář. Žádost se uloží ke schválení beze změny stávajících oprávnění. Schválená absence v plánovači blokuje jen svůj
  interval. U zdravotních typů se tam ukazuje jen **Nepřítomnost**.
- Formulář u zdravotních typů nepřijímá text o diagnóze. Typ vidí žadatel
  a oprávněné vedení v detailu žádosti, ne v přehledu plánování.
- Jde o evidenci a plánování, nikoli výpočet náhrady mzdy nebo odesílání
  podkladů na úřady. Stávající žádosti se nepřevádějí na nové typy.

Ověření v testovací kopii: sestavte Worker příkazem `node scripts/build.mjs`,
poté spusťte `node --test tests/absence-types.test.js tests/team-office.test.js
tests/planning-attendance-v2.test.js tests/attendance-month-control-v087.test.js`
a `node scripts/test-absence-types-browser.mjs dist/server/index.js --browser`.
Pro prohlížeč mimo standardní cestu nastavte `QA_CHROMIUM_PATH`.
