# Změny webové aplikace

## 0.9.19 – Evidence Rain Bird

- Ruční evidence závlahových jednotek Dr. Závlaha včetně propojení se zákazníky a jejich zakázkami.
- Ověřený vstup do portálu IQ4. Bez automatické synchronizace a vzdáleného ovládání.

## Připraveno k ověření – Moje směna
- Mobilní směna pracovníka, čtenářský přehled a volitelný přepínač pro správce.
- Osobní docházka, nezávislé posádky na stejné návštěvě a cesta pro materiál bez přestávky.
- Dokončení návštěvy zůstává navázané na existující výkaz. Viz [návod a omezení](docs/MOJE-SMENA-POSADKY.md).

## 2026-12-11 – Oprava návaznosti asistenta
- Přirozené oznámení plánovaného servisu připraví novou zakázku místo přesunu.
- Oprava návrhu odděluje zákazníka, pracovníka, den a čas; vyhledání záznamu zachová aktivní návrh.
- Neúplný čas zůstává v rozpracovaném zadání a asistent se zeptá na konec. Nahrazené potvrzení zneplatní.
- Cloudový model a produkční data beze změny.

## 2026-12-11 – Přirozenější pracovní asistent
- Rozšířené dotazy běžnou řečí; vytvoření jedné zakázky s datem, časem a přiřazením, následná změna návrhu bez uložení.
- Celý dostupný katalog včetně číselných specifikací a rozlišení ročníků; materiál ve společném rozepsaném výkazu bez potvrzení spotřeby.
- Aktuální finanční přehledy, povinnosti, kontrola dokumentů a ceny společného výkazu.
- Volitelná klasifikace dotazů Workers AI připravena, vypnutá do ověření bezplatného tarifu. Viz [návod](docs/ASSISTANT-NATURAL-LANGUAGE-2026-12-11.md).

## 2026-12-11 – Volitelné podrobné push náhledy
- V centru upozornění lze zapnout typ události, zákazníka, pracovníka nebo příslušný sklad/vozidlo. Náhled platí pro účet, je ve výchozím stavu zapnutý; výslovné vypnutí se respektuje.
- Web Push i existující serverový APNs používají stejné zpracování; bez cen, adres, kontaktů a obsahu dispečinku.
- Původní kontrola oprávnění, odběry, fronta a historie zachovány. Fyzické doručení na iPhone/Watch vyžaduje ověření uživatelem.

## 2026-12-11 – Sjednocené výkazy, protokoly a checklisty
- Automatický interní výkaz a čtyři hlavní volby dokumentu; typ zakázkového protokolu se vybere podle firmy a typu práce.
- PDF s cenami i bez cen z jednoho uloženého záznamu; historie, podpisy, schvalování a společná spotřeba zachovány.
- Checklisty mají vlastní sekci a skutečné odškrtávací kroky; nákupní seznam a další dokumenty jsou rozbalovací.
- Volitelný souhlas je oddělen od skladových pohybů. Viz [návod](docs/DOCUMENTS-SIMPLIFIED-2026-12-11.md).

## 2026-12-11 – Volitelný režim AI v prohlížeči
- Nastavení → Vzhled a jazyk → AI režim. Textový panel s jasnými názvy a rychlými přechody, primárně zakázky, materiál, sklad, docházka a zákazníci; přímé odkazy na existující ovladače a poslední zpráva o výsledku. Nová zakázka se otevře jako přehledný plný formulář místo průvodce, s původní validací. Vypnuto ve výchozím stavu.
- Pouze místní preference daného účtu/prohlížeče; žádné nové API, přístupová práva, automatické ukládání ani změny běžného rozhraní.

## 2026-12-11 – Jednotná lišta zakázek
- Všechny desktopové pohledy mají kompaktní rozbalovací výběr zobrazení podle Mapy, jednotné vyhledávání, filtry a výběr týmu. Původní funkce, ovládání konkrétního období a mobilní záložky zachovány.

## 2026-12-11 – Rozbalovací přehled dne na telefonu
- Dnešní zakázky, probíhající realizace, stav týmu, pozornost a povinnosti mají krátký náhled i na mobilu. Další řádky jsou dostupné jedním klepnutím; nejbližší zakázka, docházka a rychlé akce zůstávají přímo viditelné.
- Desktop, oprávnění a data beze změny.

## 2026-12-11 – Společná navigace pro desktop
- Vysouvací boční nabídka ve všech modulech a podstránkách, s připnutím i ovládáním klávesnicí.
- Jednoznačná vrstva neprůhledné navigace nad mapou a jednotné ohraničení všech položek.
- Větší využití šířky v docházce, přehledu dne, zahradách, poptávkách, výkazech, financích a správě týmu.
- Kompaktní jednotná tlačítka a formuláře desktopu podle mapy zakázek, dotykové ovládání tabletu.
- Mobilní navigace a oprávnění beze změny; bez databázové migrace.

## 0.9.18 – Detail materiálu a katalog podle roku
- Detail materiálu obsahuje fotografii, odkazy a skutečné PDF přílohy; QR a čárový kód otevře přímo detail.
- Rok katalogu 2026/2027; dosavadní položky bez roku jsou 2026, žádná data se nemažou.
- Import katalogu Meandr je samostatný úkol.
- Bez migrace schématu.

## 0.9.17 – Audit pracovních postupů, výkonu a synchronizace
- Mobilní převzetí, výjezd a dokončení, aktuální materiál přenesený z jednoho záznamu; přehled pracovního dne na PC bez schovávání návštěv.
- Kratší průvodce výkazy podle šablony, vyhledávání archivu a PDF i při nedostupném snímku.
- Zrychlené katalogy, seznamy a sklad, průběžné vyhledávání, načítání nezávislých finančních a docházkových přehledů; celá fotografie účtenky na jeden krok.
- Přehlednější pracovní akce, upozornění, upozornění na připojení a povolení zařízení. Úpravy uživatelského rozhraní nemění oprávnění.
- Offline operace pro výkazy, čas a formuláře mají samostatné klíče při ověření pracovního prostoru. Odstraněny zbytečné databázové zápisy firemních politik a opakovaných připomínek.
- Bez migrace schématu, importu dat nebo změny ikony. Produkční integrace a fyzický iPhone zůstávají samostatným ověřením.

## 0.9.16 – Sjednocení mobilního a desktopového vzhledu
- Finance jako vzor: karty, světlé segmenty, zelená hlavní akce a kompaktní sekundární akce.
- Sklady, materiál, ceníky, zakázky, evidence zákazníků, zahrad, poptávek, docházka, finance, tým, vozidla, výkazy, nastavení, asistent a komunikace dostaly cílené responzivní úpravy.
- PC využívá dostupnou šířku monitoru; tabulky a plánovací přehledy zachovány.
- Závazný standard v AGENTS.md, dokumentace a kontrolní prohlížečový test pro další vývoj. Ikona i oprávnění beze změny, bez migrací.

## 0.9.15 – Schválené znění souhlasu z webu
- Serverový příjem z Dr. Závlaha ukládá skutečný text potvrzeného souhlasu a čas přijetí, zachovává kontrolu oprávnění a opakovaného odeslání.
- Veřejný formulář deníku beze změny. Integrace zůstává neaktivní, bez nového tokenu a zásahu do produkce. Bez migrací.

## 0.9.14 – Oboustranné předání hotovosti
- Technik vidí částku k úhradě a může zapsat platbu.
- Předání hotovosti může zadat pracovník i vedení, vždy potvrzuje druhá strana.
- Nepotvrzená částka zůstává u technika; příjem se nezapočítává podruhé. Bez migrací.

## 0.9.13 – Úprava účtovaného času technikem
- Technik upravuje vlastní účtovaný čas s povinným důvodem, bez změny skutečného času a docházky.
- Vedení vidí změny v historii a upozornění s odkazem na výkaz; vlastní opravy také zanechají audit.
- Zachována revize podpisů, oprávnění, historické záznamy a předvyplnění. Bez migrací.

## 0.9.12 – Rozbalovací zakázky pro všechny role na mobilu
- V denním přehledu, seznamu a kalendáři jsou hotové a čekající zakázky sbalené pro všechny role pouze na telefonu.
- Desktop zachovává běžný seznam; oprávnění zůstávají beze změn.

## 0.9.11 – Mobilní výkaz a přehled zakázek
- Kompaktní přidávání materiálu, viditelný vyhledávač i při otevřené klávesnici, menší náhled skeneru.
- Jedna posuvná plocha, menší mezery a tlačítka, zachované role, ceny, sklady a předvyplnění výkazů.
- Pracovník vidí naplánované a probíhající zakázky napřed; hotové a čekající na schválení v samostatných sbalených sekcích s počtem. Další návštěvy, vrácené a znovu otevřené výkazy zůstávají viditelné.
- Beze změn rozhraní na počítači, bez databázových migrací.

## 0.9.10 – Převzetí zakázky jedním klepnutím
- Převzetí z aktuálního upozornění i přímo v detailu zakázky, velké zelené tlačítko.
- Každý přiřazený kolega potvrzuje sám za sebe, historie a kontrola verze zůstávají zachovány.
- Při otevření nebo přečtení upozornění se zakázka automaticky nepřebírá.
- Bez databázových migrací.

## 0.9.9 – Materiálové štítky a zjednodušení práce v terénu
- Malé černobílé štítky s názvem, interním kódem, QR a Code 128; PDF 50 × 30, 60 × 40, 62 × 45 mm nebo A4.
- Tisk jedné položky, vybraných položek nebo všech aktivních materiálů ve filtru. Stabilní kódy nezávislé na SKU, online ověření kolizí, čtení z offline katalogu.
- Mobilní pracovník nemusí při zahájení práce vybírat sám sebe; dokončená práce má automaticky 100 %. Povinné kroky rozlišují probíhající práci, čekání na schválení a chybějící podklady.
- Žádné změny katalogových cen, zásob, dodavatelských identifikátorů ani databázové migrace.
- [Návod a ověření štítků](docs/MATERIAL-LABELS.md). [Dokumentace vydání](docs/RELEASE-WEB-0.9.9.md).

## 0.9.8 – Mobilní materiál a bezpečné obnovení přihlášení
- Mobilní režim pracovníka dovoluje vybrat položku, zkontrolovat cenu a zadat množství před přidáním; správce a vlastník zachovávají dosavadní průchod, čtenář bez zápisu.
- Velké ovladače množství, rychlé metráže, přehledné karty položek a součet. Jedno uložení společného podkladu s návratem k zakázce.
- Zachované skenování, ruční výběr, oblíbené, poslední položky, sklad a ceny bez změn serverových pravidel.
- Vypršené přihlášení zablokuje místní data bez mazání rozpracovaných zápisů; původní účet se může bezpečně přihlásit znovu. Chybějící obnovovací klíč nezruší ochranu.
- [Dokumentace vydání](docs/RELEASE-WEB-0.9.8.md).

## 0.9.7 – Příprava napojení poptávek z Dr. Závlaha
- Samostatný zákaznický zdroj, filtry, konverze podle zdroje a kompatibilní zobrazení dřívějších textových hodnot.
- Příjem serverového formuláře podporuje chybějící e-mail a ulici; nové podání dokládá přesné znění souhlasu.
- Žádné nové databázové migrace ani aktivace živé integrace.
- [Dokumentace vydání](docs/RELEASE-WEB-0.9.7.md).

## 0.9.6 – Přehlednější schvalování zakázek a výkazů
- Přímý filtr a zvýrazněné akce pro vedení, čekající výkazy před historií.
- Schválení zeleně, vrácení k doplnění oranžově a kontrola modře.
- Schvalování dokumentu bez zbytečného hledání, zachování serverových kontrol.
- [Návod k vydání](docs/RELEASE-WEB-0.9.6.md).

## 0.9.5 – Jednodušší terénní průchod (9. 12. 2026)
- Přehled fáze zakázky a přímé akce v detailu pro materiál, fotografie, platby, účtenky a dokumentaci.
- Závěrečný výkaz nabízí stejné podklady přímo a zachovává rozepsané odpovědi při návratu; ostatní technici nejsou automaticky vybráni k ukončení.
- Po kontrole výkazu se znovu načte skutečný stav, oprávněný správce má přímou akci pro finální dokončení.
- Nepodepsaný výkaz bez ručních úprav standardně aktualizuje čas při uložení; podepsané revize zůstávají chráněné.
- Žádné změny produkčních dat, konfigurace povinných kroků ani integrací.
- [Dokumentace vydání](docs/RELEASE-WEB-0.9.5.md).

## 0.9.4 – Opravy oprávnění a vícedenního plánování

- Oprávnění polohy se po skutečném úspěšném ověření na iPhonu zbytečně nezobrazují znovu. Skutečné zamítnutí se nadále respektuje.
- Vícedenní realizace se zobrazuje ve všech svých plánovaných dnech s příslušnými časy a pracovníky.
- [Dokumentace opravy](docs/RELEASE-WEB-0.9.4.md).

## 0.9.3 – Ověřená etapa pracovních postupů

- Zakázky s nejednoznačnou cenou výkazů jsou viditelné k ručnímu ověření; nepočítají se jako nulová částka.
- Seznam poptávek zůstává dostupný i při výpadku doplňkových statistik.
- [Stav a omezení vydání 0.9.1–0.9.3](docs/RELEASE-WEB-0.9.3.md).

## 0.9.2 – Příprava Meta integrace

- Syntetický lokální náhled mapování poptávek, detekce duplicit a souhrnu podle kampaně. Živé napojení není aktivní.
- [Popis prototypu a zbývající podmínky](docs/RELEASE-WEB-0.9.2-DRAFT.md).

## 0.9.1 – První etapa AI asistenta 2.0

- Čtení skladového stavu a vlastních či firemních povinností podle oprávnění.
- Žádné automatické vytvoření skladových pohybů ani potvrzení změn.

## 0.9.0 – Sjednocení a optimalizace aplikace (nasazeno 9. 12. 2026)

- Úvodní přehled podle role, povinnosti ze stávajících záznamů a přímé akce technika.
- Propojené detaily zakázek a zákazníků, Dispečink, uspořádaná nastavení.
- Rychlejší načítání, viditelná offline fronta a zachované původní účetní/skladové transakce.
- [Dokumentace vydání](docs/RELEASE-WEB-0.9.0.md).

## 0.8.9 – QR a čárové kódy (PR #58 sloučen, nenasazeno)

- Správa více kódů materiálu a vlastní QR štítky.
- Skenování při výběru materiálu a ruční alternativa, vazba na stávající skladové pohyby.
- [Dokumentace a ověření](docs/RELEASE-WEB-0.8.9.md).

## 0.8.8 – Checklisty a povinné kroky (PR #57 sloučen, nenasazeno)

- Editovatelné checklisty obou firem s podmíněnými a povinnými poli, důkazy a historií šablon.
- Kontrola dokončení zakázky na serveru, postup a schválená výjimka s auditem; předání nedokončené práce a ukončení směny zůstávají dostupné.
- [Dokumentace a ověření](docs/RELEASE-WEB-0.8.8.md).

## 0.8.7 – Docházka a odměny (PR #56 sloučen, nenasazeno)

- Přehled měsíce, kontrola směn a žádostí, uzavření a řízené znovuotevření měsíce.
- Historické osobní sazby, odměny, schválené a čekající hodiny, export podkladů.
- [Dokumentace a ověření](docs/RELEASE-WEB-0.8.7.md).

## 0.8.6 – Finance, platby, pokladna a účtenky (PR #55 sloučen, nenasazeno)

- Evidence přijatých plateb s historií, kombinovanou a částečnou úhradou a vazbou na existující výkaz/fakturu.
- Hotovost techniků, potvrzené předání vedení a denní uzávěrky terminálů bez dvojího příjmu.
- Lokální úprava fotografií účtenek, způsoby plateb a stav papírových dokladů.
- [Dokumentace a ověření](docs/RELEASE-WEB-0.8.6.md).

## 0.8.5 – Výkazy, formuláře a protokoly (PR #54 sloučen, nenasazeno)

- Sedm šablon pro každý obor, společný podklad materiálu a archiv dokumentů.
- Skutečný a účtovaný čas jednotlivých techniků, nastavitelné zaokrouhlení a serverové ceny.
- Mobilní průvodce, podpisové revize, schvalování, PDF a explicitně schvalované e-mailové žádosti.
- Zachované historické dokumenty, docházka, mzdy a offline fronta.
- [Podrobný stav, ověření a omezení](docs/RELEASE-WEB-0.8.5.md).

## 0.8.4 – Ceníky a cenové hladiny (PR #53 sloučen, nenasazeno)

- Centrální správa práce, služeb, dopravy a nářadí; materiál využívá původní katalog.
- Zákaznické hladiny podle firmy, platnost a individuální ceny zakázek.
- Serverové výpočty bez dvojí slevy, historické cenové snímky a výslovné přecenění konceptu.
- Hromadné změny s náhledem, CSV/XLSX a audit změn.
- Zachované skladové pohyby, offline fronta, starší sazby protokolů a české/rumunské rozhraní.
- [Stav vydání, návody a omezení](docs/RELEASE-WEB-0.8.4.md).

## 0.8.3 – Skladové hospodářství (PR #52 sloučen, nenasazeno)

- Sklady, existující vozidla, odpovědní pracovníci, firmy, minimální zásoby a neomezené položky.
- Neměnná historie pohybů, konzistentní přesuny a inventury s potvrzením; záporné stavy práci neblokují.
- Spotřeba navázaná na existující protokol a výkaz; opakovaná synchronizace neodečítá znovu, opravy účtují rozdíl.
- Mobilní zásoby, žádosti o doplnění, deduplikovaná upozornění a CSV/XLSX export.
- Aditivní migrace 0084, offline cache stock-v083 a dokumentace rolí. [Stav vydání](docs/RELEASE-WEB-0.8.3.md).

## 0.8.2 – Katalog materiálu (PR #51 sloučen, nenasazeno)

- Rozšířen existující katalog o výrobce, variantu, nákupní cenu, příslušnost k firmě, poznámku, fotografii a metadata více identifikátorů.
- Společný přehled Závlaha/Garden/Obojí bez kopírování položek; serverová ochrana nákupních cen a zachování historických výkazů.
- CSV/XLSX import s mapováním, náhledem a bezpečnou aktualizací; export a prázdné šablony.
- Desktopová tabulka, hromadné změny s potvrzením, správa kategorií a návrhy kontroly Čerpací techniky.
- Oblíbené a naposledy použité položky ve stávajícím výběru materiálu, množství před přidáním.
- Aditivní migrace 0083, české/rumunské texty a cache catalog-v082. Sklad a skenování nejsou implementovány.
- PR #50 sloučen; živé integrace 0.8.1 zůstávají neověřené. Podrobnosti: [verze 0.8.2](docs/RELEASE-WEB-0.8.2.md).

## 0.8.1 – Kontakty a poptávky (PR #50 sloučen, nenasazeno)

- Bezpečné převzetí poptávky, odpovědná osoba, historie, důvod odmítnutí a služba v existujícím detailu.
- Mobilní rychlé akce, desktopová tabulka, filtrování a statistiky podle zdroje, firmy a správce.
- Nastavitelné připomínky a eskalace v existujícím notifikačním systému; ukončení po převzetí.
- Google kontakty bez chybného přiřazení oboru, explicitní identita při převodu a ochrana před přepisem cizích kontaktů.
- Zabezpečený serverový příjem z drzavlaha.cz s idempotencí a návodem; živý web se nemění.
- Aditivní migrace 0082, aktualizované české/rumunské texty a offline cache.
- Podrobnosti, omezení starších klientů a externí ověření: [verze 0.8.1](docs/RELEASE-WEB-0.8.1.md).

## 0.8.0 – 8. 12. 2026 – Stabilizace a sjednocení

Stav: PR #49 sloučen do main; finální webové vydání připraveno. Nasazení je schválené; publikování a sjednocení automaticky nasazované větve blokuje nemožnost ověřit skutečnou konfiguraci Cloudflare.

- Sjednocený zdroj webu z main a Cloudflare větve se zachováním používaných firem, rumunštiny, docházky, financí, kontaktů, Dispečinku a schváleného vzhledu.
- Dočasně vynucený světlý vzhled včetně Asistenta a barvy prohlížeče; tmavé styly jsou zachované pro budoucí obnovení.
- Sjednocena mezera mezi ikonami průhledné mobilní horní lišty na 8 px; zachovány společné kulaté křížky.
- Nová verze offline cache stability-v080 a stručné novinky pro správcovské role.
- Opraven test Web Push ve skutečném workerd runtime, aby používal současné modulové importy. Test rolí respektuje sdílený katalog materiálu a zákaz starých přihlašovacích odkazů; serverová oprávnění se nemění.
- Jednorázová kontrola vydání sestaví dev artefakt před testy, aby nemohla použít zbylý produkční balík.
- Doplněny návody pro pět skutečných rolí a dokumentace vydání/rollbacku.

Žádná nová produkční SQL migrace, nový funkční modul ani úprava nativní iOS aplikace oproti main. Stav ověření a nasazení: [dokumentace vydání](docs/releases/0.8.0.md).

### AI režim – jednostránkové pracoviště
- Volitelný textový panel s nezávisle rozbalitelnými dostupnými hlavními moduly a jejich původními podsekcemi. Načítání až po otevření; lze rozbalit nebo sbalit vše. Režim je dostupný výhradně vlastníkovi, administrátorovi a správci, nikoli v náhledu role.
- Bez nových API, oprávnění či databázových migrací; běžný režim a původní formuláře zůstávají, záznamy se mění jen standardním potvrzením.
