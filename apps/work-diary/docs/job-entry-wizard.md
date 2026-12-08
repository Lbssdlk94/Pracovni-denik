# Zadávání nové zakázky po krocích

Nová zakázka používá šest kroků: zákazník, adresa výjezdu, kontaktní osoba,
zadání a podklady, naplánování, kontrola. Zpět přesouvá pohled, nikoli hodnoty
formuláře. Přepnutí na původní formulář zobrazí všechny skupiny najednou.
Úprava existující zakázky zůstává v dosavadním formuláři.

Používá se stejný formulář, ukládání, kontrola oprávnění, rozpracované lokální
kopie a konflikty plánování. Nové kontaktní údaje a požadavek zákazníka se
při vytvoření skládají do stávajícího zadání (nejvýše 4 000 znaků); technik je
vidí v dosavadním detailu. Nejde o nový záznam v adresáři. Další adresa se
zadává pro konkrétní zakázku; adresář zákazníka se nezmění.

Naplánovat později vyprázdní termín, explicitní plán práce, příjezd a přiřazení.
Původní časové údaje případné předlohy zůstávají zachované.

## Přílohy

Tato změna přidává krok zadání, nikoli úložiště příloh. Formulář výslovně
uvádí, že přílohy k zadání zatím nelze nahrávat. Následná implementace musí
zajistit soukromé úložiště, oprávnění a dohledatelný stav nahrávání.

## Ověření a návrat

- `npm --prefix apps/work-diary test`
- `npm --prefix apps/work-diary run check`
- `npm run build:tenant`
- Prohlížečový scénář: `tests/job-entry-wizard-browser.cjs` (Playwright;
  volitelná cesta k Chromiu v `QA_CHROMIUM`).
- DOM integrační kontrola obou composerů ověřila návrat s uchováním údajů,
  přepnutí režimu, vlastní adresu, kontakt, kontrolu a odložené plánování.

Nasazení je samostatný krok. Nejsou nutné migrace dat. Návrat celé změny
lze provést revertem tohoto commitu a znovunasazením předchozí verze.

## Provozní větev Cloudflare

Přenos do `migration/cloudflare-test-9e80f6c` zachovává provozní funkce,
vícedenní termíny, připojení DB/R2, Access i sestavovací postup. Rozsah zakázky
je v kroku Naplánování. Odložené plánování přepne rozsah na jednodenní, aby
se rozpracovaný harmonogram omylem neodeslal.

Prošla prohlížečová zkouška v šířkách 1440 a 390 px: validace zákazníka,
ruční i známý zákazník, předvyplněná jediná adresa a kontakt, další adresa,
návrat mezi kroky, přepnutí formuláře, vícedenní termíny a odložení plánování,
kontrola a skutečné uložení do izolované testovací DB. Prošlo 12 cílených
testů zakázek, adres, typů a offline souborů. Sestavení pro Cloudflare bylo
ověřeno v izolované DB/R2.
