# Web 0.9.7 – Příprava poptávek z Dr. Závlaha

## Pro vedení
V sekci Poptávky najdete v detailu, tabulce i kartě mobilu samostatný údaj „Jak jste na nás přišli“. Filtr obsahuje sedm hodnot a variantu Neuvedeno. Statistika je oddělená od technického zdroje a počítá získané zakázky / všechny poptávky z webu podle data přijetí, firmy, odpovědné osoby a zvoleného zákaznického zdroje, bez limitu seznamu. Převod na zakázku zachová původní poptávku. Pro starší webové poptávky se pouze při čtení používá známá přesná hodnota z řádku „Jak nás našel:“ ve složeném popisu; neznámá hodnota zůstává neuvedená. Nové podání ukládá hodnotu do existujícího JSON pole extras, bez migrací.

## Příjem
Povinný telefon a město; e-mail a ulice mohou být u serverového příjmu prázdné. Je-li e-mail vyplněný, musí být platný. E-mailové potvrzení zákazníkovi se při prázdném e-mailu neposílá, stávající upozornění vedení zůstávají. Samostatný veřejný formulář deníku neměníme.

Před aktivací webu musí web zobrazovat potvrzený stejný text souhlasu bez předzaškrtnutí a poslat přesný text v consentText. Server ověřuje souhlas a znění. Staré přijetí se stejným klíčem a původním tělem je nadále opakovatelné. Připraven je aktualizovaný [návod pro Zdeňka](navody/napojeni-drzavlaha-zdenek.md), včetně trvalé fronty na webu a zachování záložního e-mailu a Ads.

## Stav
Příprava a izolované ověření. Web Dr. Závlaha, produkční databáze, přístupové údaje, Cloudflare konfigurace a živý příjem se v rámci tohoto vydání neaktivují. Změna hostingového PHP, společný test a rozhodnutí provozovatele o přesném souhlasu jsou samostatné kroky.
