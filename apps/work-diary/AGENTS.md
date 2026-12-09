# Pracovní deník – web a offline cache

Při každé úpravě obsahu souboru v `web/`:

- Zvyš jeho URL verzi `?v=` ve všech importech, HTML odkazech (včetně CSS) a v poli `ASSETS` v `web/sw.js`.
- Změna URL importovaného modulu mění obsah importeru, takže stejně zvyš verzi importeru; pokračuj až k HTML vstupu. Platí i pro side-effect importy a dynamické importy.
- Neměněné soubory ponech na aktuální verzi z precache; nepřepisuj novější verze staršími.
- Při změně webové vrstvy zvyš také konstantu `CACHE` v `web/sw.js`, aby se service worker přeinstaloval.
- Po každém commitu spusť z této složky `node --test tests/service-worker-cache.test.js`. Ručně ověř i CSS odkazy a dynamické/side-effect importy; test není náhrada za ověření offline provozu v prohlížeči.
- Při čistě backendové změně bez úpravy webových souborů verze cache neměň.
- Migrace přidávej aditivně. Existující migrace nepřejmenovávej; při merge větví s kolidujícími čísly koordinuj číslo nové migrace, journal a odpovídající snapshot.

# Rumunština a budoucí webové funkce

- Každá nová obrazovka, dialog, potvrzení, tooltip a chyba dostupná pracovníkovi nebo čtenáři musí fungovat v češtině i rumunštině. Jazyk patří uživateli, ne roli; platí i pro nově vytvořené účty.
- Doplňujte společný slovník `web/i18n-ro.js`, nevytvářejte druhý překladový systém. Pro odborné výrazy používejte Lucrare (zakázka), Pontaj (docházka), Raport (výkaz), Proces-verbal (protokol).
- `npm run check:i18n` a sestavení kontrolují statické texty webu i serveru. Nové zdrojové texty doplňte do slovníku; zachovejte všechny značky `__VAR_n__`. Automatický návrh překladu vyžaduje kontrolu významu v kontextu.
- Uživatelská data (jména, adresy, poznámky, názvy materiálu) označujte při zobrazení `data-no-i18n`. Nepřekládejte uložená data, hodnoty formulářů ani exportované dokumenty. Překlad zadání používá samostatný existující mechanismus s českým originálem.
- Text nesmí sloužit jako identifikátor akce. Pro nové dynamické texty upřednostněte šablonu s celou větou před skládáním neúplných částí. Počítadla porovnávejte s přeloženým výstupem, aby se jejich observer nehádal s lokalizací.
- Kontrolujte přepnutí cs → ro → cs, obě role, mobilní šířky a offline načtení. Kontrola slovníku nenahrazuje kontrolu výsledné obrazovky a kvality rumunštiny.

# Přehled novinek pro správce

- Při další uživatelsky viditelné aktualizaci upravte `CURRENT_RELEASE` v `web/release-notes.js`: nové unikátní ID vydání, datum a nejvýše 3–5 krátkých srozumitelných bodů o skutečně dodaných změnách. Technické úpravy bez dopadu na uživatele nové okno nepotřebují.
- Novinky přeložte ve společném rumunském slovníku. Zachovejte zobrazení pouze skutečným správcovským rolím, oddělení přečtení podle účtu a ochranu rozepsané práce před automatickým otevřením.
- Ověřte `node --test tests/release-notes.test.js tests/service-worker-cache.test.js` a `node scripts/test-release-notes-browser.mjs`.

# Závazný vizuální standard nových i existujících webových částí (0.9.16)

Referenční rozhraní jsou Finance ve světlém režimu. Zachovávej schválenou identitu Dr. Závlaha i Dr. Garden; web není nová nativní aplikace. Detailní pravidla a kontrolní seznam: `docs/UI-RESPONSIVE-STANDARD.md`.

- Mobil (do 760 px): nejdůležitější akce první, velká zelená hlavní akce, druhotné akce bílé s okrajem a méně používané akce ve sbaleném panelu. Zachovej dostupnost a oprávnění každé akce. Na telefonu nikdy nevytvářej mřížku přerostlých tlačítek, překryvy nebo vodorovný posuv celé stránky.
- Používej společné designové tokeny `web/design-tokens.css` a `web/responsive-workspace.css` (karty 16 px, ovládací prvky 12 px, mezery 8–12 px, dotykový cíl alespoň 44 px, jednotný tmavě zelený primární styl a světlé segmenty jako ve Financích). Nepřidávej vlastní paralelní designový systém.
- Desktop (od 761 px): využij dostupnou šířku monitoru, nikoli zvětšený mobil; tabulky, mřížky, postranní panely podle povahy dat. Čitelné formuláře, konverzace a PDF mohou mít vlastní přiměřenou šířku. Neomezuj celý pracovní prostor na 1440/1920 px.
- Na mobilu upřednostni karty s údaji ve správné hierarchii a kompaktní horizontální segmenty; nezávislý posuv je povolen u tabulky/časové osy či přepínače, nikoli u celé stránky. Formulář musí mít dostupné potvrzení i s klávesnicí, žádná zakrytá či zdvojená spodní tlačítka. Nezmenšuj dotykové ovládání kvůli šířce.
- Před vydáním každé nové nebo upravené stránky i dialogu je povinné ověřit skutečný vstup v prohlížeči na 320, 390, 430, 768, 1440 a 1920 px, relevantní role, češtinu a rumunštinu. Zkontroluj chybové, prázdné, načítací a dlouhé hodnoty, přístup z klávesnice a návrat/uložení. Testuj izolovaně; fyzický telefon uváděj jako ověřený pouze při skutečné zkoušce.
- Spusť cílené testy změněných modulů, `npm run check:i18n`, `node --test tests/service-worker-cache.test.js` a `node scripts/test-responsive-workspace-browser.mjs` nad čerstvým obecným sestavením. Přilož snímky reprezentativních obrazovek mobil/PC. Dosud neověřené stavy výslovně uveď; neskrývej přetečení globálním ořezem.

- Hlavní navigace a rychlé akce: vlastní významově odlišná ikona pro každou položku; nepoužívat duplicitní symbol pro různé moduly.
