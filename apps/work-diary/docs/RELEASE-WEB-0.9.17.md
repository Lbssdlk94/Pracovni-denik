# Web 0.9.17 – komplexní audit pracovních postupů a spolehlivosti

Výchozí stav: 0.9.16, main `5408044a98c4c2188225d20505d57d3142839327`. Záměr: 98 % práce technika na mobilu, při práci vedení využít monitor; jeden zápis údaje napříč moduly. Zásady vzhledu 0.9.16 zůstávají. Ikona aplikace, čeština a rumunština, světlý režim, oprávnění a existující integrace se nemění. Bez nových migrací a importu skutečných dat.

## Co bylo dobré již v 0.9.16

- Technické a řídicí role, existující jednoduchý pracovní průchod a oddělené schválení; docházka může běžet nezávisle na práci na zakázce.
- Mobilní karty, sbalená historie, rychlé akce; desktopové tabulky, kalendář, mapa, backlog a plánovač po pracovnících.
- Společný materiálový zdroj, řízený odpis skladu, offline fronta s identifikátory operací, potvrzování plateb a hotovosti dvěma stranami, neměnné revize dokumentů.
- Zákaznické a servisní záznamy, dostupné protokoly, notifikace s odkazy. Původní oprávnění a evidence historických změn zachovány.

## Opravené pozorované problémy

| Oblast | Nález a změna |
|---|---|
| Zakázka | Při rychlém převzetí z cache mohl zůstat výjezd trvale neaktivní; čeká na aktuální detail a nabízí bezpečné obnovení. Ukončení práce nepřepisuje rozpracované procento při přepnutí Hotovo/Pokračujeme a neztrácí označení technika. Materiál se načte ze společného zdroje, jeho doplnění z dokončení se vrací přímo zpět. |
| Plánovač | Čekající výkaz z prvního dne neschová další skutečně naplánovanou návštěvu. Nový výchozí přehled pracovní doby 07–18 se vejde na monitor a rozšiřuje se podle skutečných návštěv; dosavadní volby měřítka zůstávají. |
| Výkazy | Pracovní výkaz 6 namísto 8 kroků, bez prázdných sekcí; podmíněné kroky podle šablony, zachované podpisy a schvalování. Archiv vyhledává při psaní bez přerušení klávesnice, i bez diakritiky. Historické PDF načítá stále dostupné původní fotografie, dlouhé tabulky se stránkují a nedostupná fotografie má výslovné upozornění místo zablokovaného PDF. |
| Materiál a sklad | Sklad nečeká na celý katalog. Rychlé hledání připraví index jen jednou, řádky při psaní nestrhávají fokus. Při opakovaném přidání se použije nové množství. Reset filtrů je úplný. Individuální ceny fungují i bez předem otevřeného katalogu. |
| Adresáře | Detail zákazníka a historie zůstávají otevřené při obnově. Stránkování zahrad a závad a hledání bez diakritiky, poptávky mají stabilní stránkování a převzetí nečeká na vedlejší statistiky. Předplatné se vykreslí bez čekání na doprovodné údaje. |
| Vedení a technici | Přehled firmy/osobní práce nahoře, pracovní akce před dlouhým seznamem. Upozornění zachová již načtenou historii, při chybě označení přečtení stále umožní otevřít záznam. Dispečink zachovává hledání i text. Stav připojení vizuálně odlišený. |
| Finance, docházka, vozidla | Čtyři nezávislé přehledy docházky souběžně, finance bez nadbytečného požadavku. Nepovinná dostupnost kolegů ani GPS neblokují ostatní operace. Celou fotografii účtenky lze potvrdit bez ořezu; přenos zůstává komprimovaný. |
| Offline fronta | Samostatné identifikátory pro výkaz, každý formulář, deník a každou časovou operaci během ověřování pracovního prostoru. IndexedDB skutečně zachová několik čekajících operací jedné zakázky po novém načtení. Nepřepisuje existující oprávnění ani nezaúčtovává finanční/skladové operace jako potvrzené bez serveru. |
| Server | Běžné čtení nemusí pokaždé zapisovat oba firemní licenční stavy. Stav se kontroluje a přepočte při skutečné změně nebo blížící se expiraci, aktualizace jedním batchem. Již vydaná připomínka docházky neprovádí zbytečný zápis; deduplikace zůstává. |

## Srovnání mWork365

Pouze čtení. mWork má na PC užitečný rozdělený plán dne: vlevo hledatelné otevřené zakázky se stavem aktivní výjezd/čeká na naplánování, vpravo hodinová osa pracovníků 07–18, doplňuje mapa. Deník již má backlog, časovou osu, mapu, týden a vytížení; doplněný režim pracovní doby přibližuje výhodu mWork bez duplikace plánovače. mWork seznam zakázek má filtrování a rozsáhlou tabulku; Deník zachovává PC tabulky a nabízí mobilní karty. mWork má 6 forem vč. výkazu a cenového/bezcenového protokolu; Deník využívá konfigurovatelné firemní šablony, společná data, revize a oddělené schválení. Nevytvářet duplicitní protokoly pouze kvůli podobnosti vzhledu.

## Provozní zjištění (9. 12.)

0.9.16 je na Cloudflare 100 % provozu, nový frontend byl skutečně načten. Před i po nasazení však běžné API vracelo „Týmové úložiště není dostupné“. Vestavěný zdravotní dotaz a SELECT 1 z D1 fungují. Obě lokální politiky byly po platnosti, naposledy obnoveny v 21:32 UTC (22:32 CET). Worker logy jsou vypnuté, účet nemá oprávnění k metrikám D1. Vyčerpání zápisové kvóty je možnost, nikoli potvrzená příčina; nelze tvrdit, že provozní chyba je vyřešena pouhým sestavením. Žádná produkční data, konfigurace nebo oprávnění nebyly během auditu změněny. Neukládat falešné potvrzení, nemažte offline data kvůli chybě API.

## Ověření a provozní omezení

- Funkční a vizuální testy probíhají na skutečném izolovaném prohlížeči s umělými daty; role vlastník, administrátor, správce, pracovník, čtenář.
- Scénáře: převzetí→výjezd→práce→pauza→materiál→výkaz→schválení, směny, platby/účtenky, předání hotovosti oběma směry, plánování vícedenní zakázky, velké seznamy, QR a skladový offline replay, obnova IndexedDB. Účetní a skladové výsledky ověřit proti očekávaným hodnotám.
- Nelze zaručit 100% budoucí spolehlivost; fyzický iPhone/Safari, kamera, tiskárna štítků, GPS, živé externí integrace a aktuálně nedostupné produkční API nelze považovat za ověřené.
- Před nasazením: cílený celý test, sestavení Cloudflare, kontrola přesného git stromu. Po nasazení ověřit přihlášení, živý stav a ne pouze statický frontend.
