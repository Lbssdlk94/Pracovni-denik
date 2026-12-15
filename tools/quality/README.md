# Kontroly změn

GitHub Actions → Analýza kódu → Artifacts → analysis. Soubor revisions.txt obsahuje porovnané revize, changes.txt úplný diff názvů, impact.txt odhad dopadu a brief.txt shrnutí. Knip a Dependency Cruiser zapisují JSON. Nálezy jsou podněty k revizi, nic se automaticky nemaže. Kontroluj zejména dynamické importy a globální proměnné. Testy běží nezávisle.

Analýza používá dvě dočasné kopie zdrojů bez verzí ?v= u JS importů. Graf Graphify je v samostatném běhu Graphify → Artifacts → graphify. GitNexus má nekomerční licenci, ve firemním projektu ho aktivuj pouze s patřičným oprávněním pomocí proměnné GITNEXUS_LICENSE_CONFIRMED=true.

Výstupy mohou obsahovat části zdrojů. Zůstávají u běhu kontrol a nevkládají se do nasazení.
