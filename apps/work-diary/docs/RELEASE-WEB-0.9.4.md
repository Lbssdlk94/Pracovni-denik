# Web 0.9.4 – Oprávnění telefonu a vícedenní rozvrh

9. 12. 2026, oprava dvou problémů z praktického používání.

- Úspěšné ověření přístupu k poloze v prohlížeči již nevymaže neurčitá odpověď Permissions API. Evidence je omezená na účet a zařízení, bez souřadnic; výslovné zamítnutí a nepodporované zařízení zůstávají respektovány. Při prvním použití může být potřeba polohu jednou povolit a stisknout Hotovo. Tato změna nemění systémovou ochranu polohy ani nezavádí sledování.
- Časová osa a seznam plánování načítají plánované návštěvy z jediné zakázky, včetně dnů mimo původní termín. Zobrazují se skuteční přiřazení pracovníci a časy; legacy termíny zůstávají kompatibilní. Jedna vícedenní zakázka není kopírována na jednotlivé dny a nemění zásoby ani měřené hodiny.
- Bez zásahů do nativní iOS aplikace, produkčního schématu, přihlašování nebo dat jiných účtů. Testy jsou syntetické; skutečný fyzický iPhone musí ověřit uživatel po aktualizaci webu.
