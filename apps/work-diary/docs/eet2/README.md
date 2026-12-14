# EET 2.0 v Pracovním deníku

[Telefon](eet-390.png) · [Počítač](eet-1440.png) · [Detail platby](job-payments-390.png)

## Pracovník

U přijaté platby zadejte datum a skutečný čas v ČR, u karty nebo převodu také způsob kontaktu. Kombinovanou úhradu rozdělte do řádků stejné operace. Čas zápisu do deníku se nepoužívá jako náhradní čas přijetí. Zápis karty nadále předpokládá uskutečněnou platbu přes terminál.

Po potvrzení se požadavek nejprve uloží do IndexedDB pod účtem, instalací a pracovním prostorem. Bez připojení lze pokračovat v již dostupné zakázce, pokud tým dovoluje offline práci. Po návratu sítě se při synchronizaci aplikace opakuje stejný identifikátor operace. Nezadávejte tutéž platbu na jiném zařízení. Zařízení nemažte ani nečistěte data prohlížeče, dokud platba čeká. Do synchronizace je v dané zakázce na zařízení dostupný jediný čekající zápis. Při odmítnutí zkontrolujte historii na serveru před vyřazením místní kopie. Zavřený prohlížeč nemusí provést synchronizaci.

## Správce

Ve Financích otevřete EET 2.0. Přehled se řídí měsícem původní úhrady. Počítadlo problematických záznamů v hlavních Financích zahrnuje i ostatní měsíce. Zobrazují se jen platby zakázky dostupné přihlášenému správci. Pozastaveno znamená, že záznam čeká bez odeslání. Potvrzeno vyžaduje ověřený produkční POK.

- U přijaté platby se ve stejné transakci uloží podklad do eet_outbox. Starší úhrady se automaticky nedoplňují. Faktury bez úhrady, interní předání peněz a uzávěrky nejsou nové tržby.
- Automatický režim pokrývá běžnou přímou úhradu v Kč s úplným časem a kontaktem na místě nebo hotovostí. Společný čas všech částí je podmínkou automatického součtu. Platby na dálku, neznámý kontakt a chybějící údaje čekají na posouzení. Rozdílné časy a částky mimo rozsah zůstávají blokované. Před ručním odesláním ověřte, že má být evidována celá částka a že správně patří zvolenému subjektu. Formulář doplnění času používá časovou zónu zařízení.
- Akce Stornovat odešle opačnou částku. Opravit vytvoří storno a navazující kladnou částku. Druhá zpráva počká na potvrzení první. Lze provést jednu takovou úpravu původní potvrzené tržby. Akce mění jen EET, nikoli fakturu, účetnictví nebo obsah pokladny. Důvod a identita správce se uchovají.
- Nepodporované případy zahrnují částečná storna, řetězené opravy, pověření k evidenci za jiné subjekty a následné čerpání nebo zúčtování. Pro takové případy nepovolujte plošnou automatiku.

## Nasazení a certifikáty

1. Zálohujte D1 a před spuštěním Workeru použijte migrace 0093 a 0094 v obecném schématu. Pro Cloudflare použijte odpovídající vygenerovanou řadu 0028 a 0029. Řady nekombinujte. Výchozí stav je vypnuto.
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

Použijte Node 24, npm ci, Python s lxml a cryptography. Z [oficiálních podkladů](https://eet.gov.cz/cs/pro-vyvojare/dokumenty-ke-stazeni) stáhněte CAEET_Playground_2026_v1.zip a EETXMLSchema.xsd mimo repozitář. Nástroj kontroluje SHA-256 obou souborů a otisk veřejného testovacího certifikátu.

```sh
python scripts/check-eet-playground.py /tmp/CAEET_Playground_2026_v1.zip /tmp/EETXMLSchema.xsd --playground --receipt
```

Bez obou přepínačů se kontroluje pouze lokální XML. Samotné --playground vyžaduje diagnostiku s kódem 0. Kombinace s --receipt používá podepisování a ověření Workeru, vyžaduje testovací POK s koncovkou -ff, příznak test a odpovídající UUID. Testovací otisk vychází z první odpovědi Playgroundu přes HTTPS. Síťový test používá jen pevný syntetický příklad 123,45 Kč, nečte ani nemění firemní databázi. Modul eet-test-queue.js zůstává samostatnou testovací simulací. Produkční plánovač používá eet-service.js a tabulku eet_submissions.
