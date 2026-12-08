# Import a export materiálu – web 0.8.2

Určeno vlastníkovi, administrátorovi a správci. Skutečný export mWork365 zatím není ověřen. mWork365 se při tomto postupu pouze čte/exportuje; deník se do něj nezapisuje.

1. Z mWork365 uložte katalog jako CSV nebo XLSX. Staré XLS převeďte na XLSX. Vzorce nahraďte hodnotami. Soubor může mít nejvýše 8 MB, 5000 řádků; XLSX nejvýše 100 sloupců. Čte se první list. Makra a vzdálené odkazy se nespouštějí.
2. V deníku otevřete Materiál → Import. Zvolte soubor a přiřaďte jeho sloupce. Automatický návrh mapování vždy zkontrolujte.
3. Rozlišujte **Interní identifikátor** deníku (`mc_i_…` / `mc_g_…`) a **ID mWork365** ze zdrojového systému. Obecný sloupec „ID“ z mWork365 přiřaďte ručně k ID mWork365; ne k internímu ID deníku. Zdrojové ID musí být pro výrobek stabilní.
4. Zvolte katalog nových položek. Pro nové položky musí existovat jednoznačná aktivní kategorie. Kategorie můžete nejdříve přidat přes správu kategorií; import je potichu nevytváří ani nepřejmenovává.
5. Prohlédněte náhled: Nová položka, Aktualizace položky, Duplicitní nebo Chybná. Shoda podle interního ID má přednost, pak ID mWork365, potom kód + výrobce + varianta + jednotka. Při více kandidátech doplňte jednoznačné ID. Stejný výrobek v jiném rozměru se nesmí automaticky sloučit.
6. Označte platné řádky, otevřete konečné potvrzení a zkontrolujte kategorie, firmu, stav i původní/nové ceny. Teprve tlačítko Potvrdit změny zapisuje data.
7. Zkontrolujte výsledek. Pokud kolega mezitím položku změnil, její zápis se odmítne. Ostatní řádky mohly být uložené; aplikace to rozliší. Nespouštějte znovu celý soubor naslepo, obnovte náhled nebo opravte neuložené řádky. ID mWork365 zabraňuje založení druhé položky se stejnou zdrojovou identitou.

Ceny zadejte jako číslo bez symbolu měny, nejvýše dvě desetinná místa; čárka i tečka jsou podporované. Měna má samostatný sloupec (např. CZK). Prázdná nákupní cena znamená nevyplněno, nikoli nulu. Nezmapovaná nákupní cena existující položky se zachová. Jednotky mohou být ks, m, kg, l atd. Firma: Závlaha/irrigation, Garden/garden, Obojí/both. Stav: ano/ne, Aktivní/Archivovaný, true/false nebo 1/0.

Šablony neobsahují žádné produkty ani ceny: [CSV](../templates/material-import.csv), [XLSX](../templates/material-import.xlsx). Identifikátory, výrobce, varianta a poznámka jsou volitelné; pro nové položky vyplňte název, kategorii a prodejní cenu. Množství ve výkazu se zadává až při použití položky.

## Export

Export CSV/Excel uloží označené položky; bez označení aktuálně zobrazené a filtrované položky. Nákupní ceny se exportují pouze oprávněnému správci. Pro návrat do deníku zachovejte interní ID. XLSX zapisuje textové buňky jako text, takže například kód `000123` neztratí nuly. CSV chrání začátky `= + - @` před spuštěním vzorců v tabulkovém programu apostrofem; pro přesný návrat těchto neobvyklých kódů použijte XLSX.

Export obsahuje produktové údaje a ceny, nikoli binární fotografie, budoucí skladové stavy nebo soukromá nastavení oblíbených. Pro úplnou zálohu používejte existující systémovou zálohu. Fotografie se přidává samostatně v detailu položky, JPEG/PNG do 5 MB.

Import katalog nikdy automaticky nemaže. Archivace/obnovení jsou samostatné, potvrzované operace a staré výkazy si ponechávají původní ceny.
