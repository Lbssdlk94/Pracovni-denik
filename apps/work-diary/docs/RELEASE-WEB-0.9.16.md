# Web 0.9.16 – Sjednocení mobilu a PC

Finance jsou referenční vizuální styl. Kompaktní panely, segmenty, karty, prioritní akce a dostupná druhotná nabídka; samostatné funkce nezměněny. Mobilní role mají přehledné pracovní postupy, desktop využívá monitor včetně širokých plánovacích a skladových tabulek. Ikona zůstává původní.

- Sklad, materiál a ceník: zkrácený ovládací panel, lokálně posuvné přepínače a další akce bez schování nutných prvků.
- Zakázky: den, seznam, kalendář, mapa, plánovací přehledy, detail a převzetí; na mobilu sbalená historie.
- Zákazníci, zahrady, poptávky, závady a předplatné: karty a čitelné filtry.
- Finance, docházka, tým a vozidla: stejné členění, příjmy/platby pouze stávajícími oprávněnými postupy, měsíční tabulka.
- Výkazy/protokoly a dialogy: přehledné karty, kompaktní pole a dostupné ovládání.
- Dnes, nastavení, asistent, dispečink, upozornění: jednotné povrchy a širší využití PC.

Závazný standard: [UI-RESPONSIVE-STANDARD.md](UI-RESPONSIVE-STANDARD.md) a [AGENTS.md](../AGENTS.md). Testy: `scripts/test-responsive-workspace-browser.mjs` plus samostatné testy jednotlivých oblastí. Bez změny databáze, produkčních dat, ikony či integrací; skutečný telefon a externí služby zůstávají samostatným ověřením.
