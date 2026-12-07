# Pracovní deník – web a offline cache

Při každé úpravě obsahu souboru v `web/`:

- Zvyš jeho URL verzi `?v=` ve všech importech, HTML odkazech (včetně CSS) a v poli `ASSETS` v `web/sw.js`.
- Změna URL importovaného modulu mění obsah importeru, takže stejně zvyš verzi importeru; pokračuj až k HTML vstupu. Platí i pro side-effect importy a dynamické importy.
- Neměněné soubory ponech na aktuální verzi z precache; nepřepisuj novější verze staršími.
- Při změně webové vrstvy zvyš také konstantu `CACHE` v `web/sw.js`, aby se service worker přeinstaloval.
- Po každém commitu spusť z této složky `node --test tests/service-worker-cache.test.js`. Ručně ověř i CSS odkazy a dynamické/side-effect importy; test není náhrada za ověření offline provozu v prohlížeči.
- Při čistě backendové změně bez úpravy webových souborů verze cache neměň.
- Migrace přidávej aditivně. Existující migrace nepřejmenovávej; při merge větví s kolidujícími čísly koordinuj číslo nové migrace, journal a odpovídající snapshot.
