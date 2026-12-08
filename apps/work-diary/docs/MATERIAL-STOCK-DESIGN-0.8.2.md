# Návrh návaznosti katalogu na sklad – bez implementace skladu

Katalog popisuje výrobek. Zásoba se nebude ukládat do položky katalogu jako jediné přepisované číslo. Budoucí skladová evidence se odkáže na stabilní dvojici původního katalogu a ID položky (webový klíč `mc_i_…` / `mc_g_…`). Kategorie, firma a názvy se mohou změnit bez přerušení historie.

- **Místa zásob:** centrální sklad a jednotlivá vozidla, samostatné identity a oprávnění. Přesun mezi nimi tvoří dvě svázané položky jednoho pohybu.
- **Pohyby:** příjem, výdej na zakázku, převod, vratka, inventurní oprava. Každý pohyb potřebuje idempotentní klíč, datum, autora, místo, položku, podepsané množství a vazbu na doklad/zakázku. Oprava navazuje stornem; historie se nepřepisuje.
- **Záporné stavy:** nastavitelná firemní politika (povolit s upozorněním / blokovat), nikoli automatické zaokrouhlení nebo skrytá nula. Při offline zápisu bude nutná kontrola souběhu po synchronizaci.
- **Neomezené položky:** samostatná politika evidence výrobku, např. neevidovat zásobu; nevyjadřovat ji nepravdivým množstvím. Ani taková položka nemá obejít oprávnění nebo výkaz.
- **Jednotky:** zachovat text jednotky z katalogu, pro evidenci vytvořit řízené jednotky a převody. Současné množství má až tři desetinná místa, podporuje tedy i metry, kg a litry. Budoucí pohyby ukládat jako celá tisícinná množství nebo přesné desetinné hodnoty; nepoužívat kumulativní float.
- **Ceny:** oddělit aktuální nákupní/prodejní cenu od skutečné pořizovací ceny konkrétního příjmu. Způsob oceňování zásob a DPH musí být rozhodnut před implementací; nelze jej odvodit z ceny v historickém výkazu.
- **Kódy:** seznam EAN/QR/čárových kódů ukazuje na jednu položku, nikoli na samostatné zásoby. Při budoucím skenování vyžadovat jednoznačné přiřazení a řešit konflikt kódů, varianty i měrnou jednotku/balení. Verze 0.8.2 pouze připravuje data, skenování neobsahuje.

Před verzí 0.8.3 potvrdit pravidla skladových míst, mínusových stavů, neomezených položek, ocenění a inventur. Tato dokumentace není zahájením implementace 0.8.3.


## Navazující rozhodnutí 0.8.3

Zadání 0.8.3 stanovilo povinné povolení záporných stavů, neomezené položky bez odpočtu a potvrzované inventury. Množstevní sklad je implementován podle [dokumentace 0.8.3](RELEASE-WEB-0.8.3.md). Oceňování, cenové hladiny a skener zůstávají mimo rozsah. Původní návrh výše je historický podklad.
