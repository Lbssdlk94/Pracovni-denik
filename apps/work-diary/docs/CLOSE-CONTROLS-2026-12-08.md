# Jednotná zavírací tlačítka

Výchozí zdroj: `8880bea`, nasazovací větev `migration/cloudflare-test-9e80f6c`. PR #48 už byl sloučený. Dr. Závlaha a Dr. Garden používají podle potvrzení správce společný Cloudflare web.

- `dialog-controls.css` sjednocuje SVG křížky a zvonečky: 44 × 44 px, ikona 21 px, existující barevné proměnné a společné stavy ovládání.
- `dialogHeaderActions` přemisťuje existující tlačítka do společné skupiny s mezerou 8 px; zachovává posluchače i ochranu rozepsaných formulářů. Existující dekorátor hlaviček nevkládá duplicitní zvonečky ani zvoneček do centra upozornění.
- Odstraněn starý křížek z pseudoelementu nabídky Více. Původní plochá navigace na desktopu zůstává zachovaná.
- Opraven kontrast horní lišty prohlížeče fotografií a úzký formulář žádosti o volno na tabletu.
- Obsah schválených detailů zákazníků a zakázek ani nativní iOS aplikace se nemění. Žádné databázové migrace.

## Ověření

- 741 automatizovaných testů prošlo. Test plánování Asistenta dostal pevné pondělní datum, aby jeho očekávání pořadí pondělí/středy nezáviselo na dni spuštění.
- Chromium, skutečná aplikace a Worker s izolovanými D1/R2 daty: 320, 375, 390, 430, 768, 1024 a 1440 px, světlý a tmavý režim.
- Kontrolované kontexty: Dispečink, upozornění, zákazník, zakázka, materiál, zahrada, poptávka, vozidlo, finance, nastavení, Asistent, fotografie, novinky a nastavení dlaždic; nabídka Více na mobilních šířkách a její skrytá hlavička na desktopu.
- Zavírání fotografie a opakovaný návrat z upozornění, nepřítomnost duplicitních zvonečků, skutečné rozměry a barvy ikon, přetékání, zachované rozepsané údaje, formuláře pracovníka/čtenáře a zákaz správcovských finančních zápisů pro tyto role.
- Mobilní klávesnice simulována zmenšením viewportu na 375 × 420 px se zaměřeným vstupem; softwarová klávesnice na fyzickém iPhonu nebyla testována.
- Offline načtení přes skutečný Service Worker: nový CSS soubor i SVG dostupné z cache, centrum upozornění lze zavřít.
- Kontrola syntaxe, překladů, vydání a přesných verzí offline importů. Verze cache `close-controls-v57`.

Opakovatelné kontroly: `scripts/test-close-controls-browser.mjs`, `scripts/test-close-photo-browser.mjs`, `scripts/test-close-cache-browser.mjs`. Závěrečné ověření produkce porovnává otisky publikovaných statických souborů se sestaveným Workerem a kontroluje odmítnutí nepřihlášeného API; nemění skutečná firemní data.
