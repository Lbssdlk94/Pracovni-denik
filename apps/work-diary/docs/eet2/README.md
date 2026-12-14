# EET 2.0 – kontrola podkladů k platbě

V detailu zakázky otevřete Platby zakázky. Při zápisu skutečné úhrady lze u každé části uvést místní čas v ČR a u karty nebo převodu také kontakt se zákazníkem. Správce rozbalí **EET 2.0 · kontrola údajů**. Příklad ukazuje společný zápis hotovosti bez času a karty na místě.

[Telefon](job-payments-390.png) · [Počítač](job-payments-1440.png)

Deník zde pouze ukládá podklady. Neposuzuje daňovou povinnost, nevytváří podání, neodesílá tržby ani nepřijímá platby kartou. Zápis karty nadále vyžaduje terminál. Stávající postup evidence firmy musí zůstat zachovaný.

## Datový model

- POST /api/job-payments přijímá v payments[] volitelné paymentTime (HH:mm nebo HH:mm:ss) a pro card a bank také contactMode (onsite nebo remote). Neuvedený kontakt zůstává neznámý.
- Čas se vyhodnotí vůči date v Europe/Prague. Server odmítne budoucí, neexistující a dvojznačný čas. V office_records.data a události ukládá normalizovaný čas a odvozený paidAt v milisekundách UTC. receivedAt zůstává časem zápisu. Chybějící údaje se nedopočítávají ze starších plateb.
- Správce dostane u přístupných plateb odvozený objekt eet s mode=preview, time a contact. Jde o kontrolu údajů. Předání hotovosti, vystavení faktury ani uzávěrka netvoří další platbu. Bez migrace a bez citlivých klíčů.

## Technické podklady a testovací zpráva

Server vrací správci v přehledu plateb zakázky pole `eetDrafts`. Seskupuje části jedné operace podle `operation_id`. Pokud mají stejný ověřený čas přijetí a jde o hotovost nebo kartu či převod na místě, vytvoří návrh částky a času pro XML. Při chybějících údajích, různých časech, vzdálené platbě nebo překročení limitu částky vrací `candidate: null` a důvody v `issues`. Návrh nerozhoduje o daňovém režimu. Web tento nový výpočet zatím nezobrazuje.

### Izolované ověření

Z [oficiálních podkladů](https://eet.gov.cz/cs/pro-vyvojare/dokumenty-ke-stazeni) stáhněte CAEET_Playground_2026_v1.zip a EETXMLSchema.xsd mimo repozitář. Použijte Node 24 a Python 3 s lxml a cryptography. Nástroj kontroluje SHA-256 obou souborů a otisk veřejného testovacího certifikátu. Při změně podkladů nejprve ověřte novou verzi.

```sh
python scripts/check-eet-playground.py /tmp/CAEET_Playground_2026_v1.zip /tmp/EETXMLSchema.xsd
```

Přepínač `--playground` odešle pouze pevný syntetický příklad 100 Kč v hotovosti a 23,45 Kč kartou v ověřovacím režimu. Bez přepínače se test provádí lokálně. Testovací klíč prochází pamětí, není součástí aplikace. Nástroj nepřijímá adresu serveru ani reálná data. Kontroluje XSD, kanonikalizaci a podpis žádosti. U odpovědi porovnává UUID, schéma a kód, nevytváří záznam v Deníku a neověřuje důvěryhodnost podpisu odpovědi. Dne 14. 12. 2026 vrátil Playground kód 0 bez varování.

## Před spuštěním

Ověřit daňový subjekt, evidenční jednotku a pokladnu každé firmy, způsob určení okamžiku tržby a výjimky. Doplnit číslování, schválení pravidel pro kombinované platby, opravy, samostatnou frontu a obnovu po výpadku, správu certifikátů, produkční podpis XML, ověřování podpisu odpovědi a kontrolu potvrzení POK. Na Playgroundu otestovat také běžný režim a chybové odpovědi. Oddělit test a produkci.

Případnou platební bránu vést samostatně mimo terminálové uzávěrky. Uložit vazbu obchodníka, zakázky a transakce. Po oznámení z brány ověřit serverově stav, částku a měnu. Zaúčtovat jednou i při opakovaném oznámení. Návrat zákazníka z brány sám platbu nepotvrzuje.
