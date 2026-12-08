# Pracovní deník web 0.8.5 – Výkazy, formuláře a protokoly

Vývojová větev `release/web-0.8.5`, samostatný PR. Bez nasazení na Cloudflare, zásahu do produkčních dat nebo nativní iOS aplikace. PR #53 (0.8.4) byl sloučen do main jako `585f5fd132e9389222343186b231c3e91549a36a`.

## Existující základ a změny

Používáme původní formuláře v `settings`, schvalování, soukromé fotografie, PDF knihovnu a font, offline frontu, katalog, cenové snímky 0.8.4 a neměnnou skladovou knihu 0.8.3. Nevzniká druhý katalog, sklad ani docházka.

- Sedm výchozích šablon pro každý obor: interní a pracovní výkaz, servisní a předávací protokol; Závlaha navíc zazimování, jarní spuštění a kontrola systému; Garden pravidelná údržba, kontrola zahrady a soupis prací. Otázky jsou upravitelné a Garden neobsahuje závlahářská pole.
- Předvyplnění zakázky, zákazníka, kontaktů, fakturace, pracovníků, času, materiálu, fotografií a cenové hladiny. Potvrzený dokument uchovává snímek údajů.
- Čas za jednotlivé techniky: skutečná práce, doprava a přestávky odděleně. Kladná práce minimálně hodina; přesah do nastavené hranice (výchozí 15 minut) půlhodina, vyšší přesah celá hodina. Nula se neúčtuje. Nastavení hodinové položky je volitelné, žádné skutečné ceny se nezakládají. Docházka a mzdy se nepřepočítávají.
- Ruční změna účtovaných minut pouze vedením s důvodem. Skutečné intervaly zůstávají nedotčené. Obnovení skutečného času a cen je výslovná volba.
- Jeden společný podklad spotřeby pro nové dokumenty zakázky. Další dokument stejný materiál znovu neodečítá. Úprava množství vytváří rozdílový pohyb. Historické samostatné spotřeby se neslučují automaticky; vedení vybere podklad, pokud existuje více kandidátů.
- Osmikrokový mobilní průvodce využívá původní formulář, výběr materiálu, účtovaných položek a fotografií. Rozepsané odpovědi včetně podpisových údajů a důvodů úprav času se uchovávají v zařízení.
- Jméno, čas a obsahový otisk podpisu; volitelné odmítnutí s důvodem podle šablony. Změna obsahu zneplatní původní podpis. Revize dokumentů i šablon se ukládají do historie.
- Rozpracováno → Čeká na podpis / Předáno ke schválení → Vráceno / Schváleno → Odesláno / Archivováno. Vedení může schválený dokument otevřít jako novou revizi. Odpovědný správce je volitelný.
- A4 PDF, český font, příslušná firma, číslo a revize, tabulky, podpisy, fotografie a stránkování. Zákaznická projekce odstraňuje interní otázky a nákupní/cenové interní údaje. Interní PDF je označeno.
- Přehled dokumentů ve **Výkazy a protokoly**, zakázce, zákazníkovi a zahradě. Filtry, vyhledávání, historie, náhled a ZIP vybraných PDF. Mobil používá karty, desktop tabulku.
- Schválené zákaznické dokumenty využívají stávající soukromou e-mailovou frontu. Odeslání je nadále pouze pro vlastníka a vyžaduje samostatné potvrzení adresáta a PDF. Nic se neodesílá při běžném uložení výkazu.

## Nastavení a postup

1. Vedení zkontroluje **Ceníky**, případně zákaznickou hladinu a individuální ceny zakázky.
2. **Výkazy a protokoly → Zaokrouhlování a sazba práce**: nastaví hranici minut a existující hodinovou položku. Lze nahrát vlastní PNG/JPEG logo firmy. Nastavení je oddělené podle oboru.
3. **Správa šablon**: vybere firmu, účel, druh práce, povinná/podmíněná pole, podpisy, fotografie a pořadí. Původní dokumenty změna šablony neovlivní.
4. Technik otevře **Zakázka → Formuláře a protokoly**, vybere dokument a zkontroluje předvyplněné údaje. Materiál má sklad/vozidlo z existující spotřeby.
5. Uloží koncept, případně podepíše a předá ke schválení. Při změně cen nebo času během podpisu server vyžádá nové potvrzení obsahu.
6. Vedení zkontroluje dokument, vrátí s důvodem nebo schválí. Z náhledu lze stáhnout PDF; vlastník může připravit a samostatně schválit e-mail.

## Bezpečnost a offline

Server kontroluje pracovníka, přístup k zakázce a oboru, verzi dokumentu i společného podkladu. Souběžná změna vrací konflikt, nikoli tiché přepsání. Offline operace mají stabilní ID a používají existující IndexedDB frontu. Opakovaná synchronizace nevytvoří druhý skladový výdej.

Nová offline položka získá definitivní cenu na serveru. Podpis nad jinou cenou server nepřijme; je nutné uložit aktuální obsah a znovu podepsat. Schvalování, správa šablon, centrální archiv a nové vytvoření dokumentu vyžadují online přístup. Dříve otevřené formuláře lze vyplňovat offline v mezích stávajícího oprávnění a platnosti cache.

Migrace `0085_document_emails` přidává pouze volitelný klíč formuláře k existující e-mailové frontě. Neobsahuje mazání ani přepočet dat. Cloudflare builder ji mapuje do skutečné migrační řady; migrace se v této práci neaplikovala na produkci.

## Ověření a artefakty

- **47 cílených Node testů prošlo** (dokumenty, ceny, sklad, formuláře, původní protokol/e-mail, novinky a cache). Cílené scénáře: zaokrouhlení včetně všech příkladů, dva technici, původní docházka, změna účtovaných hodin, společná spotřeba tří dokumentů, konflikty, podpisové revize, ochrana interních údajů, role, historie šablon a e-mail s mock poskytovatelem.
- Regrese původních formulářů, skladu a servisního/e-mailového procesu.
- Skutečný sestavený Worker s izolovanými D1/R2 daty v Chromium: sedm šířek 320–1440 px, české/rumunské rozhraní, náhled PDF, offline IndexedDB a opakovaná synchronizace.
- Podpis byl ověřen skutečným tahem ukazatele v Chromium; otevření editoru šablony prošlo. Samostatný browserový test novinek a ochrany rozepsané práce prošel.
- Osm PDF má strojově ověřenou českou diakritiku a nepřítomnost interní poznámky v zákaznických dokumentech.
- [Ukázkové dokumenty a screenshoty](examples/web-0.8.5/) obsahují výhradně označená testovací data, nikoli skutečné zásoby, podpisy nebo ceny.

## Otevřené ověření a omezení

- Živé Google kontakty, Drive, push na iPhonu, skutečné doručení e-mailu a produkční konfigurace Cloudflare nebyly ověřeny. Navazují na otevřený stav předchozích verzí.
- Pro Dr. Garden je bez dodaného loga použito textové označení. Vedení může vlastní logo nahrát v nastavení dokumentů.
- Historické servisní protokoly a denní výkazy zůstávají v původních detailech a zachovávají původní ceny; nebyly hromadně převáděny do nového archivu formulářů. Centrální archiv zahrnuje dokumenty existujícího systému formulářů, nikoli zpětnou migraci všech historických typů evidence.
- Skutečné chování podpisu prstem a mobilní klávesnice na fyzickém iPhonu vyžaduje následné zařízení; Chromium ověřuje rozhraní a vstup ukazatelem.
- Neproběhlo žádné nasazení. Verze 0.8.6 nebyla zahájena.
