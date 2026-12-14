# EET 2.0 v Pracovním deníku

[Telefon](eet-390.png) · [Počítač](eet-1440.png) · [Detail platby](job-payments-390.png)

[Nastavení na telefonu](eet-settings-390.png) · [Nastavení na počítači](eet-settings-1440.png)

## Pracovník

Pokladna umožňuje převzít částku z výkazu, zadat zálohu k zakázce, doplatek i kombinaci metod. Zkontrolujte zůstatek. U hotovosti lze spočítat částku k vrácení. PDF lze stáhnout nebo sdílet přes nabídku zařízení. E-mailový odkaz připraví pouze text, PDF přiložte přes sdílení.

U přijaté platby zadejte datum a skutečný čas v ČR, u karty nebo převodu také způsob kontaktu. Kombinovanou úhradu rozdělte do řádků stejné operace. Čas zápisu do deníku se nepoužívá jako náhradní čas přijetí. Zápis karty nadále předpokládá uskutečněnou platbu přes terminál.

Po potvrzení se požadavek nejprve uloží do IndexedDB pod účtem, instalací a pracovním prostorem. Bez připojení lze pokračovat v již dostupné zakázce, pokud tým dovoluje offline práci. Po návratu sítě se při synchronizaci aplikace opakuje stejný identifikátor operace. Nezadávejte tutéž platbu na jiném zařízení. Zařízení nemažte ani nečistěte data prohlížeče, dokud platba čeká. Do synchronizace je v dané zakázce na zařízení dostupný jediný čekající zápis. Při odmítnutí zkontrolujte historii na serveru před vyřazením místní kopie. Zavřený prohlížeč nemusí provést synchronizaci.

## Správce

Ve Financích otevřete EET 2.0. Přehled se řídí měsícem původní úhrady. Počítadlo problematických záznamů v hlavních Financích zahrnuje i ostatní měsíce. Zobrazují se jen platby zakázky dostupné přihlášenému správci. Pozastaveno znamená, že záznam čeká bez odeslání. Potvrzeno vyžaduje ověřený produkční POK.

- U přijaté platby se ve stejné transakci uloží podklad do eet_outbox. Starší úhrady se automaticky nedoplňují. Faktury bez úhrady, interní předání peněz a uzávěrky nejsou nové tržby.
- Automatický režim pokrývá běžnou přímou úhradu v Kč s úplným časem a kontaktem na místě nebo hotovostí. Společný čas všech částí je podmínkou automatického součtu. Platby na dálku, neznámý kontakt a chybějící údaje čekají na posouzení. Rozdílné časy a částky mimo rozsah zůstávají blokované. Před ručním odesláním ověřte, že má být evidována celá částka a že správně patří zvolenému subjektu. Formulář doplnění času používá časovou zónu zařízení.
- Akce Stornovat odešle opačnou částku. Opravit vytvoří storno a navazující kladnou částku. Druhá zpráva počká na potvrzení první. Po potvrzení lze navázat další opravou nebo částečným stornem do výše zbývající částky. Akce mění jen EET, nikoli fakturu, účetnictví nebo obsah pokladny. Důvod a identita správce se uchovají.
- Nepodporované případy zahrnují pověření k evidenci za jiné subjekty, poukazy a samostatný nulový doplatek. Pro takové případy nepovolujte plošnou automatiku.

Přehled obsahuje graf, rozpis po pracovnících a CSV. Denní a měsíční uzávěrky ukládají stav v okamžiku vytvoření. Při pozdějším doplnění lze uložit další verzi. Asistent čte údaje v rozsahu oprávnění přihlášeného uživatele.

Správcům s přístupem k financím se při zapnutých upozorněních na zakázky hlásí prodlevy, blokace, vyřízení fronty a konec platnosti certifikátu (30, 7 a 1 den). V nastavení ověřte dostupnost testovacího rozhraní a přiřaďte označení pokladen pracovníkům. Přiřazení se zachytí při zařazení tržby k odeslání. Kontrola dostupnosti sama neověří podepsanou tržbu.

## Comgate

1. Po migraci nastavte samostatně pro každý subjekt proměnné COMGATE_IRRIGATION_MODE nebo COMGATE_GARDEN_MODE na test. Doplňte odpovídající MERCHANT a SECRET se stejnou předponou (např. COMGATE_GARDEN_SECRET) jako tajné proměnné Workeru. Bez úplné konfigurace se brána nenabízí.
2. V [Comgate](https://apidoc.comgate.cz/api/rest/) nakonfigurujte JSON notifikace na HTTPS adresu dané instalace s cestou /api/comgate/notify. Povolte příchozí POST jen na této cestě i bez přihlášení. Ověřte omezení IP a návratové adresy obchodu.
3. Založte zkušební platbu, ověřte odkaz i QR, zrušení, potvrzení a opakované oznámení. Test nesmí vytvořit příjem ani podklad EET. Dokud je odkaz aktivní, nepřijímejte stejnou částku jinou cestou. Při výpadku oznámení použijte kontrolu stavu u zakázky.
4. Režim live povolte až po ověření obchodu. Před přepnutím vyřešte otevřené odkazy. Teprve potvrzený stav PAID z API po shodě údajů vytvoří příjem. Datum příjmu vychází z okamžiku ověření. Před evidencí zkontrolujte skutečný čas úhrady, zejména přes půlnoc. Storno EET nevrací peníze zákazníkovi.

## Nasazení a certifikáty

1. Zálohujte D1 a před spuštěním Workeru použijte migrace 0093, 0094 a 0095 v obecném schématu. Pro Cloudflare použijte odpovídající vygenerovanou řadu 0028, 0029 a 0030. Řady nekombinujte. Výchozí stav je vypnuto.
2. Pro každý subjekt ověřte EIČ, evidenční jednotku, vlastní jedinečné označení pokladny a datum zahájení. Připravte pokladní P12 a nezávisle ověřený veřejný certifikát produkčního podepisujícího serveru GFŘ. Před použitím ověřte řetězec a odvolání certifikátů. Klíče, hesla ani P12 nepatří do repozitáře, chatu, webu ani protokolů.
3. Na důvěryhodném počítači použijte Python 3.11+ s cryptography 42+ a skript níže. Heslo se zadává skrytě. Nahraďte ukázkové parametry. Bez přepínače --install proběhne pouze místní kontrola.

```sh
python scripts/prepare-eet-secret.py /secure/company.p12 /secure/trusted-gfr.cer \
  --installation INSTALACE --discipline irrigation --register PD01 \
  --unit 1 --from-date 2027-01-01T00:00:00+01:00
```

4. Po autorizaci přidejte --install JMENO_WORKERU. Skript předá obsah přes standardní vstup Wrangleru jako tajnou proměnnou EET_IRRIGATION nebo EET_GARDEN podle --discipline. Druhý obor používá garden. Ověřte správný účet a prostředí Wrangleru. Instalace může změnit nasazený Worker. Opakování nahradí profil. Ve Financích ověřte připravenost a expiraci. Zobrazuje se nejbližší konec platnosti obou certifikátů.
5. Teprve po schválení ostrého provozu použijte u profilu --enable a na příslušném Workeru nastavte EET_LIVE na 1. Přepínač --auto navíc povolí automatické řazení nových vhodných úhrad. Začněte ručním režimem. Dříve pozastavené položky se samy neuvolní. Produkční přenos nelze aktivovat před 1. lednem 2027 českého času.
6. Zkontrolujte minutový plán Workeru. Změna EET_LIVE na 0 pozastaví nové pokusy. Při rotaci zachovejte stejné identifikátory. Změna identity pokladny zablokuje staré čekající záznamy, dokud se neobnoví původní správné nastavení.

Odeslání probíhá po zápisu a opakovaně plánovačem. Po výpadku zůstává stejné číslo tržby a čas, každý pokus má nové UUID. Odpověď musí mít správný podpis, vazbu na tělo SOAP, časově platný certifikát s nastaveným otiskem, shodné UUID a produkční formát POK. Kontrola otiskem nenahrazuje správu důvěryhodných certifikátů ani kontrolu jejich odvolání. Sledujte odmítnutí, výpadky a výměny certifikátů. Chybná odpověď nikdy nevytvoří potvrzenou tržbu.

## Izolované ověření

Lokálně spusťte `node scripts/test-eet-company.mjs` pro syntetické tržby a výpadky, `node --test tests/comgate.test.js` pro simulované odpovědi brány a `node scripts/test-job-payments-browser.mjs` pro obnovu offline zápisu po opuštění stránky. Tyto testy nepoužívají obchodní účet.

Použijte Node 24, npm ci, Python s lxml a cryptography. Z [oficiálních podkladů](https://eet.gov.cz/cs/pro-vyvojare/dokumenty-ke-stazeni) stáhněte CAEET_Playground_2026_v1.zip a EETXMLSchema.xsd mimo repozitář. Nástroj kontroluje SHA-256 obou souborů a otisk veřejného testovacího certifikátu.

```sh
python scripts/check-eet-playground.py /tmp/CAEET_Playground_2026_v1.zip /tmp/EETXMLSchema.xsd --playground --receipt
```

Bez obou přepínačů se kontroluje pouze lokální XML. Samotné --playground vyžaduje diagnostiku s kódem 0. Kombinace s --receipt používá podepisování a ověření Workeru, vyžaduje testovací POK s koncovkou -ff, příznak test a odpovídající UUID. Testovací otisk vychází z první odpovědi Playgroundu přes HTTPS. Síťový test používá jen pevný syntetický příklad 123,45 Kč, nečte ani nemění firemní databázi. Modul eet-test-queue.js zůstává samostatnou testovací simulací. Produkční plánovač používá eet-service.js a tabulku eet_submissions.

## Rozšíření pokladny po PR #109

[Zkouška na mobilu](practice-390.png) · [Zkouška na počítači](practice-1440.png)

Před nasazením zálohujte D1. Po výše uvedených migracích použijte 0096_payment_followup (na Cloudflare pouze odpovídající 0031_payment_followup). Neměňte nastavení EET_LIVE ani proměnné Comgate. Tato změna nevyžaduje ostrý režim.

- **Cvičná pokladna** je ve Financích pod Pokladnou a platbami. Na zkoušku zadejte cenu, bezhotovostní část a bankovky převzaté od zákazníka. Výpočet běží pouze v otevřené stránce. Zkušební výtisk má označení TEST.
- **Tisk** je v historii plateb. Systémový dialog použijte i na telefonu s podporovanou síťovou tiskárnou. Tlačítko Bluetooth se nabízí jen v prohlížeči s Web Bluetooth. Přímý tisk očekává kompatibilní BLE tiskárnu s rozhraním ESC/POS, službou 18f0 a charakteristikou 2af1. Pro přímý tisk se odstraňuje diakritika. V Safari na iPhonu použijte systémový tisk nebo sdílení PDF.
- **Předání hotovosti** vyžaduje druhou osobu. Po potvrzení lze vytisknout předávací doklad s oběma jmény, částkou a časem. Tím nevzniká další příjem.
- **E-mail** se nabízí u zakázky s dostupným kontaktem zákazníka a nastaveným odesílatelem Resend. Před platbou zaškrtněte odeslání. Server po uložení skutečné úhrady odešle jedno textové potvrzení za celou operaci. Testovací Comgate e-maily nevytváří. Pokud se změní adresa nebo odesílatel, automatické odeslání se zastaví. Při chybě před ručním odesláním zkontrolujte záznam u poskytovatele. Stav odesláno znamená přijetí poskytovatelem. PDF je dostupné samostatně.
- **Párování** zapíná správce pro konkrétní platbu. Podmínkou je jediná otevřená vydaná příjmová faktura téže zakázky a firmy v Kč se shodným nedoplatkem. Při neshodě ověřte historii a použijte ruční přiřazení. Přednost má explicitní přiřazení, zálohy a zúčtování se automaticky nepárují.
- **Čekající platby** kontroluje plánovač každou minutu po dávkách. Ruční kontrola a ověřené oznámení zůstávají dostupné. Změna obchodníka nebo režimu zabrání zpracování starého odkazu.
- **Vrácení přes Comgate** může zahájit jen vedení u potvrzené platby v témže režimu a obchodě. Zadejte částku, důvod a ověřte referenci v potvrzení. [Comgate](https://apidoc.comgate.cz/api/rest/) může přijmout více žádostí se stejnou referencí. Při nejisté odpovědi aplikace zablokuje další žádosti. Ověřte výsledek u poskytovatele. Odblokování vyžaduje administrativní vyřešení záznamu. Přijetí žádosti nedokládá připsání peněz zákazníkovi. Zkontrolujte vrácení zvlášť v účetnictví a podle situace v EET.
- **Kontrola plateb** ve Financích pod EET srovnává celé operace s místní evidencí ověřených plateb Comgate a součtem potvrzených zpráv EET včetně oprav. Neuzavřené operace se počítají zvlášť. Kontrola nenahrazuje porovnání s bankovním výpisem nebo vyúčtováním poplatků.

Před aktivací ověřte doručení na vlastní testovací kontakt, tisk na konkrétním modelu a celý scénář s testovacím obchodem Comgate včetně refundace. Automatické testy používají simulaci poskytovatelů a tiskárny.
