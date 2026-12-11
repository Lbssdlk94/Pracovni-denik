# Jednotný responzivní vzhled – Pracovní deník

Vzor telefonu: schválená stránka **Finance** (světle šedá plocha, bílá karta, šalvějový přepínač se světlou vybranou položkou, čitelné metriky, jedna jasná zelená primární akce). Nepřekresluj značku ani ikonu; změna ikony vyžaduje samostatné schválení. Funkce, role a serverová oprávnění neměníme pouze kvůli vzhledu.

Vzor PC/notebooku/iPadu: schválené kompaktní zobrazení **Zakázky → Mapa**. Při jemném ukazateli mají běžné tlačítko a pole výšku kolem 36 px (menší akce 32 px), obdélníkový tvar s rohem 8 px; na dotykovém tabletu cílová plocha nejméně 44 px. Zachovej významové barvy primárních, nebezpečných, aktivních a stavových ovladačů. Mapová a časová rozhraní mají vlastní kompaktní rozložení. Telefon neměníme.

## Rozložení
- Mobil do 760 px: okraj 12–16 px, karta 14–16 px vnitřní odsazení, radius 16 px; mezery 8–12 px a logická seskupení. Běžné tlačítko a pole min. 44 px, čitelné texty, vstupní text 16 px kvůli klávesnici iOS. Primární úkon zelený a první, sekundární bílý, výjimečné akce ve sbalené sekci. Zpět/zavřít viditelné, přístupné i klávesnicí. Zabránit náhodnému opakování finančních/stock akcí.
- Moduly s více záložkami: jeden vodorovný přepínač (podobný Financím), vybraná položka kontrastní, lokální posouvání. Žádný přeplněný shluk tlačítek. Filtry vyhledání vždy viditelné nebo na jedno klepnutí.
- Dlouhé názvy, popisky a hodnoty se zalamují. Přihlížej k bezpečným okrajům, klávesnici, horní liště a spodní navigaci. V rámci tabulky či kalendáře lze rolovat horizontálně, nikoli celý web. Čtenář má pouze autorizované čtení.
- Desktop od 761 px: pracovní prostor vyplní dostupnou šířku po odečtení navigace. Monitor 1440/1920 a širší využij pomocí více sloupců, širokých tabulek, užitečných filtrů a detailních panelů. Nedávej dlouhý seznam úkonů jen do jednoho úzkého mobilního sloupce. Nepřeháněj řádky typograficky; dialogy, komunikace a PDF mají účelné limity.

- Hlavní boční navigace desktopu je společná všem modulům a jejich podstránkám: sbalená ikonová lišta, dočasné vysunutí myší či klávesnicí bez posunu obsahu, volitelné připnutí. Ovládací prvky stránky nesmí překrýt neprůhlednou navigaci; všechna tlačítka mají jednotný okraj, včetně Dnes a Zákazníků. Mobilní spodní navigace zůstává beze změny.

- Přehled Dnes/Můj den na mobilu i desktopu: dlouhé seznamy zakázek, týmu, pozornosti a povinností mají přednostně krátký náhled (3 řádky, povinnosti 2), počet dalších řádků a přístupné tlačítko pro rozbalení/sbalení. Aktuální zakázka, docházka a rychlé akce zůstávají přímo dostupné. Mobilní ovladač má nejméně 44 px.

- V zakázkách na PC/notebooku/iPadu používej jednotnou kompaktní horní lištu podle Mapy: rozbalovací výběr pohledu, hledání, filtry, rozsah a dostupné akce. Specifické ovládání období patří k příslušnému pohledu; mobilní záložky zachovej.

- Volitelný AI režim v běžném přihlášeném prohlížeči je samostatná prezentace. Přímé textové akce používají výhradně existující viditelné ovladače, stejné role a potvrzení; nic samo neukládá a nesmí přidat nové oprávnění.

## Sdílené stavební prvky
Používej `--pd-*` z `web/design-tokens.css` a doplňkové proměnné/třídy `pd-workspace-panel`, `pd-workspace-tabs`, `pd-workspace-actions`, `pd-workspace-table`, `pd-workspace-grid` z `web/responsive-workspace.css`. Modulové odchylky drž lokálně a zdůvodni je. Nepoužívej kopii obchodní logiky kvůli mobilní a desktopové verzi; data se načítají jednou, mění se prezentace.

## Podmínka přijetí každé další části
- Skutečná vstupní cesta uživatele, šířky 320/390/430/768/1440/1920 px.
- Role vlastníka, administrátora/správce, pracovníka a čtenáře podle dostupnosti; nic nezpřístupnit navíc. Český i rumunský text, včetně dlouhých překladů.
- Základní, prázdný, načítací, chybový stav; dlouhá jména, ceny, čísla, filtry, dialogy, posuv, klávesnice a potvrzovací tlačítka. Ověřit dostupnost všech sekundárních akcí. Zachovat ověřený offline postup; neprovádět skutečné SMS/e-maily ani produkční zápisy v testech.
- Čerstvé sestavení, cílené testy, `npm run check:i18n`, test offline cache a `node scripts/test-responsive-workspace-browser.mjs`. U změněných konkrétních dialogů cílený izolovaný průchod. Snímky obou zobrazení. Fyzické zařízení jen skutečná zkouška.
- Pravidla platí při každém budoucím vydání, nikoli pravidelný automatický dohled.

- Každá samostatná položka hlavní navigace a rychlých akcí musí mít vlastní významově odlišnou ikonu; stejný modul používá konzistentní symbol.
