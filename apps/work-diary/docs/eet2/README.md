# EET 2.0 – kontrola podkladů k platbě

V detailu zakázky otevřete Platby zakázky. Při zápisu skutečné úhrady lze u každé části uvést místní čas v ČR a u karty nebo převodu také kontakt se zákazníkem. Správce rozbalí **EET 2.0 · kontrola údajů**. Příklad ukazuje společný zápis hotovosti bez času a karty na místě.

[Telefon](job-payments-390.png) · [Počítač](job-payments-1440.png)

Deník zde pouze ukládá podklady. Neposuzuje daňovou povinnost, nevytváří podání, neodesílá tržby ani nepřijímá platby kartou. Zápis karty nadále vyžaduje terminál. Stávající postup evidence firmy musí zůstat zachovaný.

## Datový model

- POST /api/job-payments přijímá v payments[] volitelné paymentTime (HH:mm nebo HH:mm:ss) a pro card a bank také contactMode (onsite nebo remote). Neuvedený kontakt zůstává neznámý.
- Čas se vyhodnotí vůči date v Europe/Prague. Server odmítne budoucí, neexistující a dvojznačný čas. V office_records.data a události ukládá normalizovaný čas a odvozený paidAt v milisekundách UTC. receivedAt zůstává časem zápisu. Chybějící údaje se nedopočítávají ze starších plateb.
- Správce dostane u přístupných plateb odvozený objekt eet s mode=preview, time a contact. Jde o kontrolu údajů. Předání hotovosti, vystavení faktury ani uzávěrka netvoří další platbu. Bez migrace a bez citlivých klíčů.

## Před spuštěním

Ověřit daňový subjekt, evidenční jednotku a pokladnu každé firmy, způsob určení okamžiku tržby a výjimky. Doplnit číslování, skupiny kombinovaných plateb, opravy, samostatnou frontu a obnovu po výpadku, podpis XML a kontrolu potvrzení POK. Ověřit na [Playgroundu](https://eet.gov.cz/) s testovacím certifikátem. Oddělit test a produkci.

Případnou platební bránu vést samostatně mimo terminálové uzávěrky. Uložit vazbu obchodníka, zakázky a transakce. Po oznámení z brány ověřit serverově stav, částku a měnu. Zaúčtovat jednou i při opakovaném oznámení. Návrat zákazníka z brány sám platbu nepotvrzuje.
