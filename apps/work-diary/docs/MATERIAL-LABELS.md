# Materiálové štítky pro štítkovačku

## Správce
1. Otevřete **Materiál**, nastavte firmu/kategorii a případně vyhledejte položky.
2. Zvolte **Tisk štítků**. Bez výběru se nabídnou všechny aktivní položky aktuálního filtru, i ty dosud nezobrazené za stránkováním. Na počítači označením jednotlivých řádků omezíte výběr. Jedinou položku vytisknete přes **Kódy → Vytisknout štítek / PDF**.
3. Zvolte formát 50 × 30 mm (výchozí), 60 × 40 mm, 62 × 45 mm nebo A4 (18 štítků 62 × 45 mm na listu).
4. Stáhněte PDF a tiskněte v měřítku 100 % / skutečná velikost, bez automatického přizpůsobení stránky. Formát papíru v ovladači tiskárny musí přesně odpovídat štítku. Ověřte jeden zkušební výtisk, než vytisknete celý katalog.

Každý štítek má název, jednoznačný interní kód PDL, QR a čárový kód Code 128. Je-li místo, zobrazuje i původní SKU. Při příliš dlouhém názvu tisk vyžádá větší velikost namísto ztráty názvu. Všechna grafika kódů je vektorová, černobílá a tisknutelná na termotiskárně. Při stahování proběhne online ověření existujícího materiálu a nekoliznosti kódu.

## Pracovník
Na zakázce použijte běžné **Skenovat materiál**. QR i Code 128 označují stejnou katalogovou položku; ručně lze zadat čitelný PDL kód. QR používá stávající interní identifikátor aplikace (není to webová adresa), takže mobilní skener v deníku jej načte i offline. Běžné dodavatelské EAN, QR, UPC a jiné uložené kódy fungují stejně jako dosud. Rozpoznání kódu samo o sobě nedělá skladový pohyb. Při nahlášené kolizi je nutné položku ověřit ručním výběrem.

## Technické poznámky
- Stabilní PDL kód je deterministický 14místný číselný alias interního neměnného ID položky s prefixem PDL. Je ve vlastním rezervovaném prostoru, nikoli v EAN/UPC prostoru. Není odvozen z názvu, SKU, ceny, pozice řádku či firmy. Doplnění do katalogu ani štítky nevyžadují databázovou migraci.
- Kolize se nezamlčují: ověření při tisku a online vyhledání kontrolují obě katalogové tabulky včetně archivovaných položek a existujících materiálových identifikátorů. Při posledním online načtení známé konflikty jsou obsaženy v lokálních metadatech. Offline vždy pracuje s posledním dostupným stavem katalogu.
- Starší QR odkazy a dodavatelské kódy se nemění. Databáze neupravuje ceny, množství ani položky při tisku.
- Rozměry skutečného uživatelova štítku ani model tiskárny nebyly dodány. Ověření PDF a dekódování rastru proběhlo na izolovaných testovacích materiálech (203 dpi); fyzický tisk a fotoaparát na konkrétním telefonu dosud neověřeny.
- Přesná sada produkčních štítků vzniká přímo z autorizovaného aktuálního katalogu. Testovací PDF nejsou skutečné štítky z katalogu.
