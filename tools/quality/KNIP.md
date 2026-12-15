# Kontrola Knip pro Pracovní deník

Výchozí [běh 49539037850](https://github.com/Lbssdlk94/Pracovni-denik/actions/runs/49539037850) na `2e0b22e6`, artefakt `analysis/knip.json`. Knip uvedl 126 souborů s alespoň jedním nálezem. Po rozbalení polí jde o 364 položek včetně jedné dvojice jmen. Jednotlivé položky mají různou váhu.

| Počet | Kategorie | Rozhodnutí |
|---:|---|---|
| 10 | Soubory bez známého vstupu | Doplněny dva HTML vstupy (startup a poptávka), dva zdroje testů načítané Swiftem v BrowserSession, konfigurace a schéma Drizzle, vstup pro čárové kódy a tři varianty pro nasazení Dr. Garden. Kontrolují se i testy CJS. |
| 103 | Exporty v kopii fflate a PDF.js | Potlačit pouze kontrolu exportů u těchto dvou převzatých souborů. Zachovat kontrolu jejich použití i závislostí. |
| 9 | Exporty administrace | Prověřeno 18 souborů s vazbami na crypto, catalog, auth a policies. Osm interně volaných funkcí zůstává lokálních, nadbytečný reexport resolveModulePolicy je odstraněn. |
| 63 | Exporty cloud.js | Ponechat. Webové klienty mohou rozhraní volat přes objekt modulu. Ověřit po jednotlivých voláních včetně režimu offline. |
| 113 | Ostatní exporty | Ponechat jako kandidáty. Před odstraněním prověřit vnitřní použití, dynamické volání a testy včetně vazeb na platformu. |
| 39 | Importy v prohlížeči | Ověřovat v kontextu URL stránky, například při page.evaluate. Ponechat upozornění na nevyřešené cesty. |
| 9 | Soubory barcode-vendor a jspdf.umd.min | Analytická kopie vynechává tyto knihovny. Kontrolovat sestavení a testy QR/PDF. |
| 8 | Importy dist/server | Vznikají při sestavení. Kontrolovat spuštěním náhledu po sestavení. |
| 2 | Importy platformy | Ověřit dostupnost modules.js a professions.js z testu platform-foundation ve skutečném pracovním adresáři. |
| 6 | Závislosti | Zachovat ZXing a qrcode pro barcode-vendor-entry, Drizzle pro generování schématu, Leaflet pro HTML a fflate pro distribuci webu. |
| 1 | Nenahlášená závislost | scripts/prepare-app-icons.mjs importuje sharp. Před úpravou lockfile ověřit čistou instalaci. Samotné overrides přímou závislost nezaručuje. |
| 1 | Duplicitní export | backlogReasons je alias planningGaps. Zůstává kvůli možné kompatibilitě klientů. |

Pro opakování spustit workflow **Analýza kódu**. V artefaktu porovnat `revisions.txt`, `knip.json` a `dependencies.json`. Počty po změně vstupů se mohou změnit i u nezměněných zdrojů. Nález exportu bez statického odběratele sám o sobě nedokazuje, že tělo funkce lze smazat.
