# Web 0.8.6 — Finance, platby, pokladna a účtenky

Výchozí stav: 0.8.5, PR #54 sloučen do main (9b0dc84c). Bez produkčního nasazení. Všechny ukázkové peníze jsou syntetické.

## Co se mění

- Platby již skutečně přijaté od zákazníka se evidují ve stávající knize `office_records`, s metodou, zakázkou, datem, technikem, terminálem a volitelnou vazbou na výkaz. Kombinovaná platba je jedna chráněná operace se samostatnými částmi; opakovaný požadavek neúčtuje znovu.
- Faktura zůstává ve stávající evidenci `office_finance`. Nezaplacená část je pohledávka, nikoli příjem. Správce může skutečnou platbu spojit s existující fakturou a snížit zbývající zůstatek.
- Pokladna technika rozlišuje přijato, čekající předání, potvrzené předání a skutečnou hotovost u technika. Interní přesun není novým příjmem.
- Denní uzávěrka terminálu uchovává evidovanou a skutečnou hodnotu, případný rozdíl, důvod a potvrzující účet.
- Nákup využívá původní schvalování a přílohy, k nim přidává způsob platby a stav papírové účtenky. Úpravy fotografie probíhají lokálně; server ukládá přílohu přes stávající soukromé úložiště.
- Přehledy používají existující finanční údaje a nové výpočty hotovosti a chybějících dokladů. Nejde o další účetní systém ani integraci platební brány.

## Pracovník

1. Otevřete přidělenou zakázku → Platby zakázky.
2. Zvolte pouze skutečně přijatou hotovost či platbu kartou, datum a částku; u karty doplňte terminál. Při kombinované platbě přidejte další řádek. Pokud je k dispozici výkaz, zvolte jej. Potvrďte skutečné přijetí a uložte.
3. V Nákupy a zálohy zkontrolujte svoji pokladnu. Zapište předání peněz; stav se vyrovná až po potvrzení vedením.
4. U výdaje vyplňte částku, dodavatele, datum, způsob úhrady a stav papírového dokladu. Přiložte fotografii po lokálním ořezu či úpravě.

## Správce / vlastník

1. Finance → Pokladna a platby: zkontrolujte skutečné příjmy a očekávané pohledávky. Úhrady faktur párujte s evidovanými platbami, nevytvářejte duplicitní příjem.
2. Potvrďte převzetí hotovosti jen po jejím fyzickém předání. Uzávěrku terminálu potvrďte po porovnání se skutečným přehledem poskytovatele; rozdíl musí mít důvod.
3. V přehledu zakázek zkontrolujte čekající fakturaci, stávající faktury, úhrady a neuhrazené částky. Sledujte neodevzdané účtenky podle měsíce a firmy.
4. Opravy historických přijatých plateb neprovádějte prostým smazáním; evidence chrání jejich historii. Kontrolovaná kompenzační oprava je samostatná operace k doplnění.

## Omezení

- Platební terminál ani banka nejsou ovládány. Jde o ruční evidenci již přijatých plateb.
- AI vytěžování účtenek není zapnuto. Skutečný fotoaparát a kvalita fotografie na fyzickém telefonu zůstávají k ověření.
- Historické platby bez uvedeného způsobu zůstávají původními záznamy; do pokladny se zpětně nehádá způsob platby.
- Produkční Cloudflare, skutečná data, externí doručení a nativní iOS beze změny.

## Ověření

- 54 cílených Node testů bez skutečného síťového provozu: finanční účty, pokladna, uzávěrka, idempotence, role, schválené výkazy a fakturace, účtenky, stávající finanční proces, backup/transfer, novinky a offline cache.
- Kontrola rumunských textů prošla (8764 zdrojových textů).
- Sestavený Worker a izolovaná databáze v Chromium: zadání kombinované hotovostní/karetní platby, ověření jediné evidence, mobil/desktop 320, 390, 768 a 1440 px.
- Lokální ořez, perspektiva, kontrast a JPEG účtenky v Chromium (čtyři šířky, syntetická fotografie), žádné externí požadavky. Skutečný fotoaparát zůstává k ověření.
- Samostatný browserový test novinek včetně obou barevných režimů, rolí a ochrany rozepsané práce.
- [Screenshoty](examples/web-0.8.6/README.md).
- Migrace 0086 přidává protokol operací, předání hotovosti a uzávěrky; neduplikuje účetní knihu. Přenos pracovního prostoru nesmí nové tabulky tiše vynechat. Produkční konfigurace a data nebyly použity.

- Izolované sestavení Cloudflare Workeru a validace přihlášení/chráněného API prošly. Nasazení neproběhlo.
