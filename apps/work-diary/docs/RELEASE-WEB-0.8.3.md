# Pracovní deník web 0.8.3 – Skladové hospodářství

Vývojová větev `release/web-0.8.3` vychází z main po sloučení PR #51 (`72ec52d160a4817154d542fd0d8bd8e807b7f5e3`). Cloudflare se v této etapě nenasazuje. Produkční data ani nativní iOS se nemění.

Stav: implementace a cílené ověření dokončeny, připraveno k revizi v samostatném PR. Nasazení ani živé integrace nejsou ověřeny.

## Výchozí stav

Verze 0.8.2 již obsahovala katalog, společné identifikátory `mc_i_…` / `mc_g_…`, firmy, jednotky, cenové revize, CSV/XLSX a výběr materiálu do výkazu. Existovala evidence vozidel a řidičů, notifikace, lokální koncepty a offline fronta protokolů. Návrh skladu ještě neobsahoval skladová data.

## Nově implementováno

- Samostatná sekce **Sklad**: zásoby, sklady, pohyby, inventury, nedostatky a žádosti o doplnění. Tabulky na počítači, karty zásob na telefonu, filtrování skladem a hledání, CSV/XLSX export.
- Centrální, vozidlové a další sklady. Vozidlo se vybírá z existující evidence; jedinečná vazba brání druhému skladu stejného vozidla. Odpovědný pracovník, firma, archivace/obnovení.
- Minimum, umístění a režim sledování u dvojice sklad–materiál. Neomezené položky se neodepisují a nemají fiktivní množství. Jejich případná historická zásoba zůstává v historii. Přepnutí režimu nevrací starou potvrzenou spotřebu: nový režim platí pro nově přidané množství. Při snížení se nejdříve ruší neodepisovaná část, vratka nikdy nepřevýší dříve skutečně odepsané množství.
- Příjem, výdej, přesun více položek, spotřeba/vratka na zakázce, inventurní rozdíl, poškození a opravný pohyb. Záporný stav je povolen bez blokování technika.
- Rozepsané a potvrzené inventury. Potvrzení kontroluje současný evidovaný stav; při změně zásob je nutné nové porovnání. Oprava vytvoří opačný pohyb, nikoli odstranění historie.
- Výběr skladu přímo v existujícím pickeru. Potvrzení protokolu nebo předání pracovního výkazu potvrzuje spotřebu; nákupní seznam ji nepotvrzuje. Změny zapisují rozdíl proti potvrzenému stavu, zrušení potvrzení vratku. Historické ceny se nemění.
- Spotřeba bez určeného skladu nezablokuje zápis, ale vedení vidí upozornění a položku k dořešení. Pozdější určení skladu odečte spotřebu právě jednou.
- Žádosti o doplnění, záporné/podlimitní stavy, rozpracované inventury a chybějící sklady využívají stávající notifikace. Jedna trvající situace má jednu epizodu upozornění. Nevzniká nový plánovač vývoje ani automatická kontrola repozitáře.

## Konzistence, oprávnění a offline režim

Pohyb je neměnná operace s více podepsanými řádky. Přesun zapisuje výdej i příjem v jedné D1 transakci. Množství jsou celá tisícinná čísla (100 m → spotřeba 35 m → 65 m); aktuální stav je součet historie. Všechny skladové změny používají idempotentní klíč a kontrolu souběhu. Skladový zápis a potvrzený výkaz jsou ve stejné databázové dávce. Zásoby se nenastavují znovu při každém uložení.

Vedoucí role spravují dostupné sklady. Pracovník používá přidělený sklad nebo sklad vozidla, ke kterému má aktuální přiřazení řidiče, a své přístupné zakázky. Čtenář pouze čte přidělené sklady. Server znovu ověřuje role, obory, aktuální přiřazení a dostupnost materiálu. Skladové odpovědi a exporty neobsahují nákupní ceny. U pohybu navázaného na nepřístupnou zakázku server skryje odkaz na zakázku i poznámku.

Protokoly i formuláře používají existující IndexedDB `serviceWork` a stejný synchronizační mechanismus. Offline zápis je označený jako čekající; množství z cache je poslední známý serverový stav. Katalog a sklady mají časově omezenou kopii oddělenou podle účtu, role a oborů. Administrativní změny, inventury a žádosti o doplnění vyžadují internet. Konfliktní formulář nelze potichu přepsat: serverovou verzi lze znovu načíst po výslovném zahození neodeslané změny.

Různé samostatné výkazy představují různé spotřeby. Tentýž skutečně použitý materiál nevykazujte současně v protokolu i druhém interním výkazu. Opakování téhož potvrzení je bezpečné; automatické slučování různých dokladů by mohlo odstranit skutečnou spotřebu.

## Migrace a další verze

Aditivní migrace `0084_stock.sql` vytváří skladové tabulky, součtový pohled a ochranu historie. Nevkládá sklady, vozidla ani skutečné zásoby. Stav musí zadat oprávněné vedení příjmem nebo inventurou podle reality.

Model obsahuje volitelný `lot_ref` pro budoucí role/balení, kódy skladů a přihrádek, existující více identifikátorů materiálu včetně EAN, QR a Code128. Skenování a tisk štítků nejsou implementovány (0.8.9). Neimplementuje se ocenění zásob, ceníky ani cenové hladiny 0.8.4.

## Omezení a otevřené závislosti

- Přehled pohybů načítá historii po 1000 řádcích; tlačítkem načtete starší pohyby. Online export projde i zbývající stránky a respektuje filtry. Inventura má nejvýše 500 položek, jednotlivý přesun 100 položek.
- Živé Cloudflare nasazení, Google kontakty, fyzický iPhone/push a firemní formulář z předchozích verzí zůstávají otevřené. Lokální test push infrastruktury neslibuje doručení na fyzickém iPhonu.
- Skutečné stavy a export mWork365 nebyly dostupné. Testovací data jsou pouze izolované a označené QA příklady.
- Nativní iOS nemá skladové obrazovky. Starší klient nepotvrzuje nové spotřeby bez explicitního skladu a rozhodnutí nového webového rozhraní.

## Výsledky ověření

- 15 nových skladových testů: záporné stavy a tisícinná množství, atomické přesuny, replay, opravné pohyby, inventura/konflikt, role/firmy/vozidla, neomezené položky a přechod režimů, původní ceny, potvrzení/vrácení protokolů a formulářů, deduplikace upozornění, přesun 100 položek a stránkování 1002 pohybových řádků. Vše prošlo.
- Regrese katalogu (16), upozornění (6), oborů/výkazů (4), záloh (3), znovuotevření formulářů a servisních protokolů (7), novinek (2) a cache (2) prošly. Celkem prošlo 55 různých cílených automatizovaných testů. Kompletní nesouvisející testovací sada se neopakovala.
- Skutečný lokální Worker + D1/R2 + Chromium: šest šířek 360/390/430/768/1024/1440 px, vizuální kontrola desktopu a mobilu, bez horizontálního přetékání stránky. Přesun, potvrzení inventury, CSV export a žádost technika prošly přes reálné webové formuláře.
- Pracovník a čtenář: pouze přidělené sklady, bez nákupních cen, cs → ro → cs, offline obnovení skladu. Protokol i formulář uložené offline se po připojení promítly jednou; opakovaná synchronizace stav nezměnila.
- Opraven zjištěný souběh totožného formuláře: každá transakce má vlastní bránu, opakovaný klient dostane již uložený výsledek místo chyby auditního klíče.
- Opraveno obnovení první instalace Service Workeru přerušené odpojením. Při návratu internetu se registrace opakuje; připravenost znamená dokončenou aktivaci. Prošla aktualizace cache bez přepsání rozepsaného vstupu a následný offline reload.
- Browserová kontrola novinek pro správce prošla. Kontrola rumunských textů ověřila 8393 zdrojových textů.

- Finální sestavení pro Cloudflare a izolované ověření přihlášení/chráněného API prošly. Samostatný test skutečného workerd ověřil desetinný záporný pohyb, opakované odeslání a SQL skladových upozornění.

Všechny zápisy testů proběhly v izolované databázi se syntetickými údaji; nejde o skutečné skladové zásoby.

![Desktop](images/web-0.8.3/stock-desktop.png)
![Mobil pracovníka](images/web-0.8.3/stock-worker.png)
![Mobil čtenáře](images/web-0.8.3/stock-reader.png)
