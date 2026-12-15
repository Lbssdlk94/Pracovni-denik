# Kontroly změn a měření

- [RTK](../rtk/README.md) porovnává výpis posledních pěti commitů s Git a kontroluje pořadí ID. Spusť RTK benchmark v Actions nebo lokálně podle návodu.
- Pro PR omezené na README.md v kořeni a Markdown v docs/ běží ve workflow qa.yml jen třídění změn. Při změně kódu zůstává celá sada. Chyba třídění způsobí neúspěch workflow. Push na sledovanou větev a ruční běh kontrolují vše.
- Playwright CLI spouští izolovaný scénář přes lokální server a srovnává běžný výstup jednoho dotazu s --raw. Měří bajty, nikoli účtování služby. Spouští se ručně a při změně svého scénáře či workflow.
- Pixelmatch porovná mobilní snímky základní verze a výsledku sloučení PR. Při ručním spuštění srovnává s prvním rodičem. Prohlédni si obrázky v artefaktu pixelmatch-mobile. Rozdíl sám o sobě neblokuje sloučení. Chyba při snímání nebo porovnání test zastaví.
- Příkaz bash tools/efficiency/ast.sh ověří vzorky a prohledá projekt. Varování jsou v artefaktu analysis v souboru ast.txt.
- GitHub Actions používají npm cache a u opakovaných aktualizací PR ruší zastaralé běhy kontrol. Započítej i čas třídění, nové testy a obnovu cache.
- Přehled chyb začne sledovat selhání po přidání workflow do hlavní větve. V Actions otevři souhrn příslušného běhu. Test formátování spustíš příkazem node --test tools/efficiency/error-report.test.mjs.

Pro srovnání použij stejnou sadu souborů a stejné prostředí. Zvlášť sleduj PR pouze s dokumentací a změny aplikace. Počet úloh není doba běhu ani cena.
