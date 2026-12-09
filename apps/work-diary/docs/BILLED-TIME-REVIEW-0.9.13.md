# Účtovaný čas techniků – 0.9.13

## Technik (mobil)
- Otevřete přiřazenou zakázku → Dokumenty a protokoly → vlastní výkaz → krok Pracovní čas.
- Skutečný čas, doprava a přestávky se načítají z docházky. Změnit lze pouze vlastní účtované minuty, nikoli skutečný čas, kolegův čas ani sazbu.
- Při ruční změně vyplňte nový důvod. Uložte výkaz; při offline práci změna čeká na serverovou synchronizaci. Ruční hodnota zůstane zachována i při následném obnovení skutečného času.
- Pokud se změnil podepsaný obsah, původní podpis zůstává v historii revizí a nový obsah vyžaduje nový podpis.

## Vedení
- V centru upozornění je po uložení technikovy úpravy zpráva s původními a novými minutami a odkazem na přesný výkaz zakázky.
- Ve Výkazech a protokolech lze filtrovat „Úpravy účtovaného času“, otevřít výkaz nebo jeho Historii. U každé změny je autor, čas, původní a nová hodnota, důvod. Vedení může návrh opravit s vlastním povinným důvodem; původní audit zůstane zachovaný.
- Standardním schválením výkazu se potvrzení ruční úpravy uzavře. Schválené výkazy se mění jen novou revizí.
- Notifikace respektují existující oprávnění a nastavení upozornění. Zobrazení je interní; zákaznický náhled/PDF neobsahuje důvody ani auditní metadata.

## Technické ověření
- Změny se ukládají v jednom existujícím atomickém zápisu formuláře; nemění docházku, mzdy, skladové pohyby ani databázové schéma.
- Zámek verze formuláře, zakázky a aktuálních oprávnění zůstává zachován, opakované odeslání stejné operace nevytváří druhou notifikaci ani audit.
- Automatické testy: vlastní změna, důvod, nové oprávnění pracovníka, zachování kolegova času a skutečné docházky, audit a revize, odkaz z oznámení, správce, refresh, schválené/podepsané revize. Prohlížeč ověřuje mobilní formulář i správce na izolovaném Workeru a syntetické D1.
