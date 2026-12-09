# Web 0.9.15 – evidence skutečného souhlasu z webu Dr. Závlaha

## Změna
- Serverový příjem pro `drzavlaha.cz` přijímá výslovné `consent: true` a neprázdný řetězec `consentText`, který se nemusí shodovat s textem vlastního veřejného formuláře deníku.
- Původní znění ukládá beze změn do `inquiries.consent_text`; `inquiries.created_at` zaznamenává čas prvního přijetí a nepřepisuje se opakováním nebo změnou stavu.
- Otisk podání zahrnuje původní znění textu: stejné podání se stejným klíčem nevytváří další záznam. Změna tohoto znění pod stejným klíčem je konflikt. Kompatibilita již přijatých historických podání včetně starého otisku bez znění zůstává zachována.
- Vlastní anonymní formulář v deníku, jeho znění souhlasu, validace ostatních polí, autentizace integrace, omezení četnosti, role i diagnostika zůstávají beze změn. Není potřeba migrace databáze.

## Ověření a hranice vydání
Izolované testy ověřují uložení skutečného textu v původní podobě a času, opakované přijetí, povinnost neprázdného textu u nových podání, potvrzení uživatele a původní formulář. Neslouží jako posouzení právní platnosti souhlasu. Aktivace příjmu, nastavení tajné hodnoty, způsob předání Zdeňkovi, společný produkční test a ověření serverové fronty mimo deník jsou samostatné odsouhlasené kroky. Tento kód sám nic v produkci neaktivuje. [Technický návod](navody/napojeni-drzavlaha-zdenek.md).
