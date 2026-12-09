# Pracovní deník web 0.9.14 – pokladna a platby

## Změny

- Přiřazený technik v detailu zakázky vidí celkovou dohodnutou cenu, součet skutečně přijatých plateb a zbývající částku k úhradě. Pokud není potvrzená cena ani jediný schválený pracovní výkaz, aplikace částku neodhaduje. Faktury, náklady, informace o platbách jiných kolegů a samotná finanční karta zůstávají neveřejné.
- Formulář nové skutečné platby nabízí předvyplněný zbývající doplatek. Částku lze změnit, např. při částečné platbě. Uložení vyžaduje potvrzení skutečného přijetí prostředků.
- Předání zákaznické hotovosti firmě může založit technik ze své pokladny nebo vedení z přehledu pokladen techniků. Pokud založil technik, skutečné převzetí potvrdí jiná oprávněná osoba z vedení; pokud založilo vedení za technika, skutečné předání potvrdí tento technik. Nikdo nemůže potvrdit vlastní zápis.
- Dokud nepotvrdí druhá strana, peníze jsou evidované u technika a rezervované pro předání. Z historie je patrné, kdo a kdy záznam založil a potvrdil, částka a poznámka. Předání je pouze interní pohyb, nevytváří další příjem.
- Stávající čekající a potvrzené záznamy zůstávají zachované; nová pravidla se čtou ze stávajících auditních sloupců. Databázová migrace není potřebná.

## Použití

Technik: **Zakázky → detail → Platby zakázky → Zapsat přijatou platbu**, poté **Nákupy a zálohy → Pokladna a zálohy → Pokladna technika**. Předání vytvoří nebo potvrdí pouze po fyzickém předání peněz.

Vedení: **Finance → Pokladna a platby**, vybere technika a firmu. Je zobrazen přijatý, potvrzený i čekající obnos a zůstatek. Potvrzení čekajícího záznamu je dostupné jen oprávněné protistraně.

## Ověření
Syntetické záznamy v izolované databázi: obě varianty založení a potvrzení, opakování stejné operace bez duplicit, nevytváření dvojího příjmu, starší záznamy a respektování firemního/uživatelského rozsahu. Ostrý provoz ani skutečné peníze tímto testem nejsou dotčeny.
