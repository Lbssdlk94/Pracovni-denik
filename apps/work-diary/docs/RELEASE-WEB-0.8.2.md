# Pracovní deník web 0.8.2 – Katalog materiálu

PR #51 sloučen do main, merge commit `72ec52d160a4817154d542fd0d8bd8e807b7f5e3`. Nasazení čeká; živé integrace nebyly tímto sloučením ověřeny. Vývojová větev `release/web-0.8.2`, základ main po sloučení PR #50 (`dbb94109d90387ea53b12d90a5550fc3a3a303f4`). Nasazení na Cloudflare se v této etapě neprovádí. Nativní iOS, produkční data a mWork365 se nemění.

## Stav před zahájením

Existoval katalog ve `worker/materials.js`, správa položek/kategorií v `web/materials-ui.js`, výpočty a identifikace v `web/material-model.js` a výběr do výkazů v `web/material-picker.js`. Existovaly prodejní ceny, SKU, jednotky včetně metrů a desetinného množství, archivace i výslovné smazání, kontrola podobných názvů, offline katalog a neměnné cenové revize pro historické výkazy.

Závlaha a Garden již měly dvě fyzické tabulky materiálu. Verze je neslučuje destruktivně a nevytváří třetí katalog. Společný přehled pracuje nad oběma a původní zapisovací mechanismus nadále vytváří revize.

## Doplněné funkce a umístění

| Funkce | Umístění |
|---|---|
| Tabulka, vyhledávání podle názvu/kódu/výrobce/varianty, řazení, filtr firmy | Materiál |
| Nákupní cena jen pro správce, výrobce, varianta, poznámka, firma, fotografie | Materiál → Upravit / Nový materiál |
| Nadřazená kategorie a návrhy kategorií obou firem | Materiál → Filtry a správa katalogu → Správa kategorií |
| Přesun kategorie, firma, procentní/pevná změna ceny, archivace/obnovení | Označit řádky na počítači → Hromadné úpravy → Náhled → Potvrdit |
| Mapování XLSX/CSV, náhled nových/existujících/duplicitních/chybných řádků | Materiál → Import |
| Export zobrazených nebo označených položek | Materiál → Export CSV / Export Excel |
| Prázdná šablona XLSX bez vymyšlených cen | Materiál → Šablona importu; též docs/templates/ |
| Návrhy opravy Čerpací techniky | Materiál → Filtry a správa katalogu → Prověřit Čerpací techniku |
| Oblíbené a naposledy použité, množství před přidáním | Stávající výběr materiálu přímo ve výkazu/protokolu |

Přidání doporučených kategorií vyžaduje výběr a potvrzení. Existující kategorie se automaticky nepřejmenovávají. Kontrola Čerpací techniky je vysvětlitelný návrh podle názvu, nikoli automatická klasifikace. Nad 29 výchozími položkami zdrojového repozitáře nebyl nalezen návrh na opravu; to není audit aktuální produkční databáze. Seznam pro skutečný katalog se vytvoří v aplikaci z jeho aktuálních dat.

## Identita, bezpečnost a historie

- ID ve společném webovém katalogu je `mc_i_<původní ID>` nebo `mc_g_<původní ID>`. Prefix určuje původní úložiště, nikoli současnou firmu položky. Identita se při změně firmy nebo kategorie nemění.
- Příslušnost `irrigation`, `garden`, `both` se kontroluje na serveru podle uživatele a aktivních licencí. Sdílený materiál není zkopírován do druhé tabulky. Při přesunu do kategorie druhého katalogu se ukládá ověřený odkaz na kategorii; původní FK a historické revize zůstávají zachované.
- Nákupní cena se vrací jen vlastníkovi, administrátorovi a správci. Není součástí výkazové revize. Offline cache je oddělená podle účtu, role a oborů; stará cache verze 0.8.1 se k tomuto účelu nepoužívá.
- Každá změna používá existující verzi položky. Staré výkazy ponechávají své původní cenové snapshoty, včetně archivovaných položek. Nové výběry archivované položky nenabízejí.
- Dávky se zapisují po jednotlivých položkách stávajícím zapisovačem, nikoli jednou transakcí přes celý soubor. Při konfliktu se zobrazí částečný výsledek; úspěšné položky se neopakují, nezapsané zůstávají k opravě. Jedinečné ID mWork365 chrání opakované importy i souběžné založení.
- Fotografie má limit 5 MB, JPEG/PNG, autorizované čtení a kontrolu verze. Odkazy fotografií obou katalogů jsou zahrnuté do systémové zálohy. Změna katalogu nemaže staré fotografie a dokumenty z výkazů.
- Původní API nativních klientů zůstává dostupné. Nové společné identifikátory a přesuny mezi katalogy obsluhuje nový webový endpoint. Nativní UI nové funkce nedostalo; nové pohledy nelze považovat za ověřené v neaktualizované iOS aplikaci.

## Migrace a příprava na sklad

Aditivní `0083_material_catalog.sql`: nákupní cena (NULL = nevyplněná), firma a produktová metadata do obou stávajících tabulek, rodič kategorie, jedinečné externí ID mWork365. Žádné mazání ani přepis stávajících kategorií či cen.

Metadata podporují více identifikátorů `{type: ean|qr|barcode|other, value}` pro jednu položku. V této verzi se nepřidává skener ani evidence zásob. [Návrh návaznosti skladu](MATERIAL-STOCK-DESIGN-0.8.2.md) počítá se stabilním klíčem položky, centrálním skladem, vozidly a účetní knihou pohybů.

## Externí závislosti a zbývající ověření

Není k dispozici skutečný export mWork365. Import je funkční se syntetickými CSV/XLSX a nezávisle vytvořeným XLSX; reálné názvy sloupců je nutné potvrdit na skutečném souboru. Nebyly vymyšleny ani zapsány skutečné produkty či ceny. Excel `.xls` se nepřijímá; převést na `.xlsx` nebo CSV. Vzorce je třeba exportovat jako hodnoty.

Neověřené živé integrace 0.8.1 zůstávají beze změny: Google účet, fyzický iPhone/push a aktivace formuláře drzavlaha.cz. Viz [0.8.1](RELEASE-WEB-0.8.1.md). Sloučení PR #50 neznamená jejich ověření ani nasazení.

## Ověření a screenshoty

Výsledky finální kontroly a screenshoty jsou uvedené v samostatném PR této verze. Veškeré browserové zápisy probíhají v izolovaném lokálním Workeru/D1/R2 se syntetickými údaji. Žádný testovací zápis do produkce.


### Výsledky jednorázového ověření

- 27 cílených automatických testů prošlo: materials (8), material-catalog (8), companies-reports (4), system-backups (3), release-notes (2), service-worker-cache (2). Ověřují role, firmy, verzování a částečný konflikt dávky, zachování historických cen, importní duplicity/varianty, fotografie a přístup k nákupním cenám.
- Skutečný lokální Worker/D1/R2 v Chromiu: editace metadat, potvrzení hromadné změny ceny, XLSX import přes mapování a náhled, množství/oblíbené/poslední v existujícím pickeru. Šířky 360, 390, 430, 1024 a 1440 px bez horizontálního přetékání stránky. Tabulka na širokém desktopu, karty na užším rozhraní.
- Pracovník a čtenář: žádná editace katalogu ani nákupní ceny; přepnutí cs → ro → cs bez změny názvů materiálu; skutečné offline obnovení katalogu s aktivním Service Workerem pro obě role.
- XLSX kompatibilita: načten soubor z openpyxl, zachovány úvodní nuly v SKU a desetinná cena; prázdnou exportní šablonu nezávisle načetl openpyxl.
- Skutečný Service Worker: aktualizace cache bez přepsání rozepsaného vstupu, následný offline reload a funkční zavírání.
- Browserová kontrola novinek: role, stav přečtení, přepnutí účtu, ochrana rozepsaného formuláře a responzivita.
- Sestavení dev artefaktu a izolovaná validace chráněného API prošly. Cloudflare balík byl sestaven a ověřen v izolovaném SQLite/R2: identita Access, přihlášení heslem bez Access, odmítnutí podvržených hlaviček a chráněné API. Balík nebyl nasazen. Kompletní nesouvisející testovací sada se neopakovala.

Screenshoty obsahují výhradně označené syntetické údaje izolovaného testu, nikoli nabídku skutečných produktů či cen.

![Desktopový katalog](images/web-0.8.2/catalog-desktop.png)
![Mobilní katalog správce](images/web-0.8.2/catalog-mobile.png)
![Mobilní katalog pracovníka](images/web-0.8.2/catalog-worker.png)
