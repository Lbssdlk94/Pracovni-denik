# Web 0.9.0 – Sjednocení a optimalizace celé aplikace

Výchozí stav: main `aca49dc333b6bc0fd2cc9e7fbb03bf84a1078d85`, PR #54–58 ověřeny jako sloučené. Nesouvisející otevřené PR, nativní aplikace a nasazovací větev nebyly změněny. Vydání pouze pro web.

## Pracovník (telefon)

- Na úvodní stránce Dnes je vlastní docházka, nejbližší návštěva, naplánované a probíhající zakázky, rozpracované povinnosti a nastavitelné rychlé akce.
- U aktuální nebo jednoznačné přidělené zakázky otevřete materiál ve stávajícím výkazu, účtenku, výkaz nebo průvodce dokončením. Pokud není právě vhodný výkaz, vyberte jej v seznamu; nevzniká duplicitní spotřeba ani platba pouhým otevřením.
- Vyplňte materiál a množství v jediném společném podkladu. Samostatné skladové operace a platby potvrzuje server online. Offline se uchovává rozpracovaný výkaz; nepotvrzená spotřeba a platby se nezapočtou.
- Stav připojení v horní liště otevře přehled čekajících změn, konfliktů a odkazy na zakázky. Nezahazujte lokální záznamy jen kvůli chybě připojení.
- Dispečink: vyhledání zpráv i s odlišnou diakritikou, náhledy obrazových příloh přímo v konverzaci, ostatní soubory na vyžádání, otevření přesné zprávy z upozornění. Pošlete zprávu až po kontrole příjemce.

## Vedení (vlastník, administrátor, správce)

- Přehled Celý tým přináší plán návštěv, aktivní práci, docházku, nevyřízené poptávky, dokumenty, sklad a finance. Přepnutím na Moje práce se zobrazí vlastní práce. Čtenář nemá akční ani citlivé finanční údaje.
- Povinnosti nejsou novým systémem úkolů: zobrazují aktuální stav z existujících poptávek, formulářů, checklistů, účtenek, pokladen, docházky, skladu a fakturace. Zvolte druh a otevřete příslušný záznam. Pokud je výsledek omezen stropem, součet znamená pouze nalezené položky, nikoli definitivní kompletní stav.
- Neuhrazené zakázky se odlišují od nevyfakturovaných; hotovost u techniků vychází ze skutečných plateb a potvrzených předání. Částky nejsou účetním ziskem.
- Detail zakázky zpřístupňuje stávající čas, materiál, dokumenty, checklisty, fotografie, platby a historii. Detail zákazníka má odloženě načítanou historii zakázek, poptávek, dostupných fotografií a oprávněných plateb/pohledávek. Přístupy se kontrolují na serveru.
- Nastavení je rozděleno do kategorií podle role. Odkazy vedou do existujících modulů; není druhá konfigurace. Tmavý režim nebyl nově aktivován.
- Na široké obrazovce jsou přehledy, tabulky, plánování a postranní ovládání rozšířené, bez kompletního redesignu. Dlouhé seznamy a tabulky mají vlastní prostor/posun; mobilní rozhraní zachovává navigaci jednou rukou.

## Výkon a bezpečný offline režim

- Povinnosti mají samostatný, opožděně načítaný read-only endpoint s horními limity. Přehled práce není blokován jeho výpočtem.
- Katalog a sklad slučují souběžné totožné čtecí požadavky v rámci ověřeného účtu, role, verze oprávnění a firmy. U katalogu a skladu se prvních 150 odpovídajících položek zobrazí ihned; další se přidávají tlačítkem. Celkové skladové množství se počítá jedním průchodem, ne pro každý řádek zvlášť.
- Stahování fotografií staršího modulu šachet je odloženo až na otevření evidence. Offline kopie zákazníků se nevytváří dříve, než je adresář potřebný. Katalog a sklad po aktualizaci načtěte jednou online, aby nová kopie vznikla s novým rozsahem oprávnění.
- Obrázkové přílohy se načítají v přístupné konverzaci, ostatní soubory až na vyžádání. Původní podpory fotek a offline outboxu zůstávají.
- Bez nových tabulek, bez dvojí evidence plateb či spotřeby. Dvě firmy a role zůstávají oddělené; historické cenové snímky, schválené podpisové revize, existující Google Kontakty, poptávky, AI a offline fronta zůstávají zachovány.
- Samostatné skladové pohyby a finanční potvrzení stále vyžadují online spojení. Stav hotovo není vydáván za serverově potvrzený, pokud čeká na synchronizaci.

## Ověření

- 158 cílených Node testů prošlo bez externích služeb: přehled, odvozené povinnosti a metriky, oprávnění, historie, Dispečink a upozornění, české/rumunské rozhraní, cenové snímky, QR, sklad, výkazy, checklisty, platby, docházka a bezpečný offline cache/outbox.
- End-to-end API: ruční poptávka → zákazník a zakázka → potvrzené plánování → měřený čas → materiál se zákaznickou slevou → dvě dokumentové revize nad jedním podkladem → povinné kroky → dokončení → přijatá hotovost → zákaznická historie. Opakované požadavky nevytvořily druhý kontakt, zakázku, skladový odpis ani příjem. Pracovník neviděl citlivé finanční údaje.
- Rumunská kontrola 9352 zdrojových textů a přepnutí cs ↔ ro v reálném prohlížeči.
- Skutečný izolovaný Worker + Chromium: 16 navigačních modulů na šířkách 320, 390, 768, 1024, 1440 a 1920 px, tři reálné dialogy, všech pět rolí, světlý vzhled, dlouhé posouvané seznamy bez vodorovného přetékání.
- Přehled vedení a technika, povinnosti, přímé otevření poptávky a materiálu; offline odstranění živé finanční/provozní projekce, žádné zbytečné stažení starých fotografií a kompletního adresáře při prvním přehledu.
- Dispečink: přeskočení na starou zprávu z upozornění, obrazový náhled, ostatní přílohy pouze na vyžádání, hledání s diakritikou a mobilní odeslání v simulované výšce klávesnice. Historie zákazníka a zakázky načtená až po otevření sekce, správné odkazy.
- Regrese 0.8.9: skutečný výkaz v mobilním prohlížeči, ruční EAN a Code128, desetinná metráž, offline známý kód, QR PDF, koncept inventury a odkaz na materiál. Novinky podle rolí/rozměrů a přesná offline cache prošly.
- Sestavení Sites i izolovaný Cloudflare TEST prošly, přihlášení přes Access a vlastní heslo ověřeno v testu. Žádné živé nasazení.
- [Screenshoty mobilu i desktopu](examples/web-0.9.0/README.md).

## Omezení před ostrým provozem

- Fyzický iPhone/Android, kamera/čtečka, podpis, reálné push doručování, Google Kontakty, e-mailové a další externí integrace vyžadují ověření v příslušné konfiguraci. Měřená rychlost v izolovaném prostředí není údaj o produkční síti.
- Povinnosti jsou omezené, pokud dostupný soubor výrazně přesáhne strop; v tomto případě se zobrazuje upozornění. U finanční metriky nelze neúplný výsledek zaměnit za nulu.
- Starší fotografie šachet se při skutečném otevření evidence nadále synchronizují pro offline práci. Jeden materiál ve společném výkazu má stále jeden zdrojový sklad; samostatné přesuny jsou existující skladová operace.
- Cloudflare nasazení, migrace skutečných dat a záloha jsou samostatný, dosud neschválený krok. V této verzi nejsou automaticky provedeny.
