# Pracovní deník – místní kandidáty 0.9.1 / 0.9.2 / 0.9.3

9. 12. 2026. Základ: `Lbssdlk94/Pracovni-denik`, `main` na `64793859355512959819074c83c1762b031503ac` (web 0.9.0). **Schválená první etapa webových verzí 0.9.1–0.9.3; nejde o dokončení celého plánovaného rozsahu.** Bez nové migrace, změny nativní aplikace, reálných SMS/e-mailů nebo aktivace externího API.

## 0.9.1 – Asistent 2.0: první ověřená etapa

- Asistent umí odpovědět na konkrétní skladové dotazy z existujícího katalogu a skladové evidence. Rozliší skutečně evidovanou nulu, neznámé množství, záporný a neomezený stav. Odpověď nepředstírá fyzicky zjištěný stav.
- Přidána vlastní a firemní centrální evidence povinností. Firemní režim je dostupný jen oprávněným rolím. Asistent nezakládá skladové pohyby ani skutečné zápisy; původní potvrzování změn se zachovává. Při offline a neúplných údajích nic nevymýšlí.
- Nové příkazy a odpovědi česky a rumunsky; aktualizována offline mezipaměť. Dynamické víceřádkové texty ještě vyžadují vizuální kontrolu překladů.
- Ukázky: „Je hadice 32 mm skladem?“, „Ukaž moje povinnosti.“
- 109/109 samostatných cílených testů prošlo (včetně 5 nových); development build a kontrola překladů prošly.
- Zbývá propojit ostatní nově přidané moduly po jednotlivých případech užití (výkazy, ceníky, účtenky, další finance a checklistové detaily). Změny mají i nadále vyžadovat jednoznačný výběr a potvrzení a nesmí míchat skutečný a fakturovaný čas.

## 0.9.2 – Meta a externí integrace: neaktivovaný prototyp

- Připraven pouze lokální náhled převodu dat z fiktivního Meta formuláře. Výslovné přiřazení Page/Form na firmu a typ služby, validace kontaktu a souhlasu, zdrojové ID, deduplikace, konflikty a souhrn podle firmy/kampaně.
- Funguje bez databáze, bez sítě a bez tokenů; neexistuje živý webhook ani automatický zápis. Nejde o ověření skutečného formátu Meta nebo skutečných reklamních statistik.
- Dávka syntetických údajů: 1 návrh, 1 duplicita, 2 k ověření. 17/17 cílených testů prošlo. Návod v samostatném dokumentu zahrnutém v záplatě.
- Zbývá potvrdit Meta Business účty a formuláře obou firem, skutečné rozhraní, právní text a rozsahy dat; v izolaci ověřit API integraci, odolnost při opakovaném doručení a skutečné reklamní statistiky. Teprve potom lze samostatně schválit aktivaci.

## 0.9.3 – Pracovní postupy a přehledy: první ověřená etapa

- Zakázka s více schválenými výkazy, u které chybí jednoznačná cena, již nemá neviditelně zmizet z fronty fakturace. Zobrazuje se jako samostatná položka pro ověření ceny v kanceláři a v centrálních povinnostech. Nejednoznačné či chybějící částky se nezahrnují jako nula ani automaticky nesčítají, dokud vedení výslovně nepotvrdí cenu.
- Poptávky mohou zobrazit dostupný seznam nezávisle na doplňkových statistikách a připomínkách; při chybě vedlejšího načtení nemusí fungující seznam zmizet. Zastaralé odpovědi se nepřenesou mezi účty/firmami.
- Zachována současná evidence plateb, cenové historie, dokumenty, české/rumunské rozhraní a offline cache. Bez migrace databáze.
- Zbývající P1/P2 z auditu nejsou tímto vyřešeny: zejména úplné stránkování poptávek nad 200, historické PDF fotografie, sjednocení schválených hodin, velké katalogy, zrychlení importu, delší historie, plánování návštěv, zařízení a samostatné zákaznické PDF varianty. Budoucí přehledy vedení rozšiřovat nad již existujícími moduly; nevytvářet duplicitní evidenci.

## Kumulativní ověření

- V místní kombinované kopii prošlo 171/171 cílených testů (asistent, Meta mock, povinnosti, poptávky, finance, sklad, průchozí workflow a offline cache); kontrola syntaxe, development build a izolovaná validace prošly. Rumunská kontrola 9 380 textů.
- Izolovaný skutečný Worker/D1/Chromium ověřil 0.9.3 na mobilu (320/390 px) a desktopu (1440 px): fronta k ověření ceny, výpadek statistik poptávek, zachovaný seznam.
- Záplaty 01–03 byly skutečně aplikovány ve druhé čisté kopii přesného výchozího commitu.

- Po integračním ověření byl doplněn chybějící modul do ručního bundleru Workeru. Následně prošel test přímo nad kompilovaným Workerem i reálný izolovaný prohlížeč pro skladový dotaz a povinnosti. Žádné potvrzení zápisu ani nový skladový pohyb.
- Kumulativní sestavení pro Cloudflare TEST prošlo v druhé čisté kopii po aplikaci záplat, včetně validace. Počet migrací zůstává 24; žádné nasazení.

- Konečný společný běh **893/893 testů prošel**, včetně regresního testu kompilovaného asistenta a délky návštěvy v reálném Chromium. V testovacím souboru byl dočasně upraven jediný lokální parametr cesty k prohlížeči `/tmp/chromium`; po běhu byla původní cesta obnovena a tato změna není součástí záplat. Stejná finální kombinace navíc prošla samostatnými prohlížečovými scénáři 0.9.1 a 0.9.3.
