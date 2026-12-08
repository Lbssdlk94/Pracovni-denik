# Pracovní deník web 0.8.4 – Ceníky a cenové hladiny

Stav: PR #53 sloučen do `main` jako `585f5fd132e9389222343186b231c3e91549a36a`. Kód 0.8.4 dokončen; živé integrace nadále neověřené. Cloudflare se nenasazuje. PR #52 (sklad 0.8.3) byl sloučen do main jako `9390f65e`. Produkční data ani iOS se nemění.

## Co existovalo

Katalog materiálu, prodejní/nákupní ceny a jejich revize, skladová evidence a offline fronta 0.8.3. Položkový ceník práce/dopravy ve formulářích a starší sazby protokolů pro vlastníka (započatá hodina a blok 30 km). Existující pravidla měny, fakturačních údajů a přístupů zůstávají zachována.

## Co přináší 0.8.4

- Sekce **Ceníky**: Materiál, Práce a služby, Doprava, Nářadí, Cenové hladiny, Historie změn. Materiál odkazuje na správu původního katalogu včetně jeho importu, cen a hromadných úprav. Nevzniká druhý katalog ani sklad.
- Editovatelné sazby s názvem, popisem, kategorií, jednotkou, firmou, platností od a archivací. Žádné skutečné ceny ani slevy se automaticky nezakládají.
- Doprava za jednotku/km, výjezd, vzdálenostní pásmo, blok km či schválenou individuální cenu. Nářadí a služby používají množství v hodinách, dnech, kusech nebo pevnou službu (množství 1). Použití nářadí nezapisuje skladové pohyby.
- Hladiny mají vlastní název, popis, firmu, platnost od/do a aktivaci. Samostatné procentní slevy na materiál, práci, služby, dopravu, nářadí a ostatní položky.
- **Zákazníci → detail → Cenová hladina**: samostatné přiřazení pro Závlahu a Garden; prázdné přiřazení znamená základní ceník. Spolehlivost zákazníka zůstává samostatná.
- **Ceníky → Individuální cena zakázky**: vedení vybere dostupnou zakázku a položku ceníku nebo materiál. Schválenou cenu lze nastavit i zrušit; změna má historii.
- Vyhledávání, filtr firmy, řazení, výběr více položek, procentní/pevná změna s náhledem, CSV a XLSX import/export.
- Existující výběr práce ve formulářích nabízí také služby a nářadí. Technik vybírá položku a množství; jednotková cena je uzamčená a znovu vypočtená na serveru. Samostatné pole dopravy zůstává oddělené.
- Nový materiál v protokolu i formuláři používá zákaznickou hladinu nebo individuální cenu. Starší hodinové/blokové sazby jsou nadále dostupné vlastníkovi i z Ceníků, mají vlastní existující revize a zachované zaokrouhlení.

## Pravidla výpočtu a historie

Všechny ceny jsou v celých haléřích, slevy v setinách procenta, množství nejvýše na tři desetinná místa. Nejprve se určí základní sazba a účtované množství (například počet bloků), potom jediná sleva na jednotku a zaokrouhlení na haléře. Výsledná částka je jednotková cena × účtované množství, zaokrouhlená na haléře. Individuální cena **nahrazuje** slevu, nekombinuje se s ní. Pásma vyžadují rostoucí hranice; vzdálenost za poslední hranicí je nutné řešit rozšířením ceníku.

Položky dokumentu obsahují cenový snímek: základ, hladinu, individuální cenu a výsledky. Opakované uložení mění množství, nikoli historickou cenu. Úprava ceníku či přiřazení hladiny automaticky nemění hotové zakázky. Archivovaný zdroj zůstává ve starém dokumentu. Nová sazba s budoucím datem začne platit od uvedeného dne; do té doby se použije předchozí platná revize.

Ve **formuláři v konceptu** může správce výslovně zaškrtnout „Aktualizovat ceny z platného ceníku při uložení“. Server to pracovníkovi ani předanému formuláři nepovolí. U materiálu se při této volbě načte aktuální revize katalogu. Změny samotných cen a slev nezapisují skladové množství; potvrzení spotřeby dále spravuje mechanismus 0.8.3.

Měna je CZK. Verze nepřidává ani neodhaduje sazby DPH a nepřepisuje dosavadní daňová pravidla či fakturační údaje. Vedení musí zadávat ceny ve stejné konvenci jako ve stávajícím katalogu.

## Úložiště, kompatibilita a oprávnění

Nová správa používá existující tabulku `settings`: `pricing:v1`, `pricing-customer:<id>:<firma>`, `pricing-job:<id>` a neměnné záznamy aplikace `pricing-audit:<uuid>`. Databázová migrace není potřeba. Zápis konfigurace a audit jsou v jedné D1 dávce, verze chrání souběžné editace.

Před prvním uložením nové správy se čtou dosavadní firemní `form-rates`. První uložení převezme jejich položky; staré hodnoty se nemažou, ale zdrojem dalších změn je už jen společná správa. Staré přímé úpravy tohoto ceníku jsou po převzetí odmítnuté a odkazují na Ceníky. Protokolové `work_rate_revisions` zůstávají kompatibilní. Starší formuláře bez cenového snímku zachovají původní uložené částky; pracovník nemůže nově vložit libovolnou ruční cenu.

Server kontroluje role a obory, dostupnost zakázky, přiřazení hladiny ke správné firmě a oprávnění k přecenění. Nákupní ceny nejsou součástí cenových odpovědí. Nové ceníky neomezují dosavadní přístup k prodejním cenám. Oprávnění čtenáře zůstává pouze ke čtení.

## Offline a příprava 0.8.5

Načtený formulář obsahuje nabídku cen své zakázky a používá existující IndexedDB frontu. Koncept i předání lze uložit bez internetu. Již uložené cenové snímky zůstávají zachované; **nové položky dostanou autoritativní cenu při synchronizaci**, takže při změně ceníku během odpojení může server vrátit novější částku. Správa ceníků a přiřazení vyžaduje internet. Opakované odeslání nepřidává další formulář ani další odpis.

Funkce `pricingContext`, `pricingCharges`, `pricingMaterials`, `pricingQuote` a sdílený model výpočtu jsou rozhraním pro 0.8.5. V této etapě se nepřepisuje docházka, výpočet času techniků, protokolové šablony ani celková rekapitulace zakázky.

## Import a export

Pro práci a služby, dopravu i nářadí používejte CSV nebo první list XLSX se sloupci exportu:

`id,name,description,kind,category,company,unit,priceMinor,validFrom,active,mode,blockSize,bands`

- `kind`: `labor`, `service`, `travel`, `tool`, `other`.
- `company`: `irrigation`, `garden`, `both`.
- `priceMinor`: celé haléře; `validFrom`: YYYY-MM-DD; `active`: true/false.
- `mode`: unit/fixed/band/block/individual. `bands` je JSON pole objektů s `to` a `priceMinor`.
- Prázdné ID vytvoří položku. Známé ID aktualizuje položku. Duplicitní ID a neplatné údaje import zablokují. Náhled rozlišuje nové a aktualizované položky. Import nic automaticky nemaže.
- Export respektuje aktuální kartu, vyhledávání, firmu a případný výběr položek. Import materiálu zůstává v katalogu 0.8.2.

## Otevřené body a praktické limity

- Cloudflare nasazení a živé integrace předchozích verzí nebyly ověřeny ani změněny.
- Skutečné ceníky, názvy zákaznických balíčků, slevy ani export dodavatele nebyly dodány. Screenshoty a testy používají výhradně označené QA údaje v izolované databázi.
- Konfigurace podporuje nejvýše 1000 účtovaných položek a 500 hladin; nejde o předdefinované balíčky. Import souboru je omezen existujícím parserem na 8 MB.
- Kompletní sjednocení servisních/předávacích protokolů s položkovým výkazem patří do 0.8.5. Stávající protokol pro práci a cestu stále používá původní hodinové/30km účtování; nové typy služeb, dopravy a nářadí se zadávají v existujícím položkovém formuláři. Není vhodné účtovat tentýž výkon současně v obou dokladech.
- iOS, Cloudflare větev a produkční data se nemění. Pravidelné vývojové kontroly nejsou založeny.

## Ověření

- Prošlo 43 různých cílených Node testů: ceny (9), sklad (15), původní účtování a dokumenty (4), firmy/výkazy (4), znovuotevření/formuláře (5), protokoly (2), novinky (2), Service Worker cache (2).
- Skutečný lokální Worker + D1/R2 + Chromium: šířky 360/390/430/768/1024/1440 px, bez horizontálního přetékání celé stránky. Široká tabulka se na telefonu posouvá uvnitř svého kontejneru.
- Přes webové formuláře ověřeno vytvoření položky a hladiny, hromadná změna s náhledem, CSV import a export, cs → ro → cs.
- Pracovník: skutečné přihlášení, mobilní komponenta existujícího formuláře, výběr položky, uzamčená cena, množství, výsledek uložený a ověřený serverem. Screenshot používá stejnou komponentu formuláře v izolovaném dialogu testovacího prostředí.
- Offline formulář byl uložen do existující fronty a po připojení synchronizován; opakovaná synchronizace nezměnila verzi dokladu.
- Ověřeno přiřazení hladiny zákazníkovi, schválená individuální cena, historický snímek a výslovné přecenění bez změny skladového množství.
- Prošlo vývojové sestavení i sestavení a izolovaná validace pro Cloudflare (přihlášení a chráněné API). Browserový test novinek ověřil role, přečtení, přepnutí účtu a ochranu rozepsané práce.
- Kompletní nesouvisející sada se neopakovala. Testy a screenshoty nepracovaly s produkční databází.

![Desktop Ceníky](images/web-0.8.4/pricing-desktop.png)
![Mobil Ceníky](images/web-0.8.4/pricing-mobile.png)
![Výběr pracovníka](images/web-0.8.4/pricing-worker.png)
