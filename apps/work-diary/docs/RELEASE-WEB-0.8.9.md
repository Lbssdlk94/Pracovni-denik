# Web 0.8.9 – QR a čárové kódy

Výchozí stav: 0.8.8, PR #57 sloučen do main (253375c2). Pouze web; bez produkčních dat a nasazení.

## Pracovník

- U zakázky otevřete výběr materiálu a skenování. Povolení kamery se vyžádá až při otevření skeneru; při nedostupné kameře použijte ruční kód nebo běžné vyhledávání.
- Zkontrolujte nalezený materiál, jednotku, množství a zdrojový sklad. U metráže lze zadat i desetinné množství. Potvrďte každou položku záměrně; samotné načtení kódu nesníží sklad.
- Spotřebu potvrzujte běžným postupem ve výkazu/protokolu. Záporné a neomezené zásoby neblokují práci; případný rozdíl řešte běžným skladovým pohybem.
- Neznámý kód nevytvoří nový materiál. Vyhledejte existující položku a navrhněte správci přiřazení.
- Při práci offline se známými kódy využijte dříve načtený katalog. Uložená spotřeba zůstává v existující offline frontě, do synchronizace není potvrzená serverem.

## Správce

- Spravujte více kódů u jedné katalogové položky; opakující se kódy musí být vyřešeny, nikoli nepozorovaně přepsány.
- Vlastní QR identifikuje materiál, nikoli konkrétní vozidlo. Stejný štítek lze použít ve více skladech. Tiskněte štítky s názvem a katalogovým číslem.
- Kódy skladů a vozidel jsou oddělené od kódu materiálu. Návrhy neznámých kódů posuďte před trvalým přiřazením.
- Inventuru i opravy zásob provádějte přes existující skladové funkce, nikoli editací historické spotřeby.

## Předloha z Notionu

Zohledněna také [poznámka k QR skladu](https://app.notion.com/p/4308e09dd74b8151834edcc2d1bc44c6): stabilní QR materiálu napříč vozidly, katalogové číslo, přístup přes běžnou kameru, oprávnění, inventura a stávající skladové pohyby. Při nesouladu má přednost nové zadání: záporné zásoby jsou povolené; AI vytěžování není součástí vydání.

## Ověření a omezení

- Migrace 0089 je aditivní; společný katalog zůstává jediným zdrojem materiálu. Staré kolize kódů se při migraci nemění. Pokud je starý kód nejednoznačný, aplikace upozorní a nevybere materiál naslepo. Nové kolize se odmítnou i na databázové úrovni.
- V jednom existujícím výkazu má každá položka jeden zdrojový sklad; rozdělit tutéž položku mezi více zdrojů v jediném výkazu zatím nelze. Další zdroje použijte přes samostatný oprávněný skladový pohyb. Vlastní QR materiálu je přesto stejný ve všech vozidlech.
- Zálohu starší verze je třeba obnovovat v odpovídající verzi schématu před migrací; stávající kontrola hashe nedovolí nekompatibilní import.
- Oprávnění, kamera, tisk, skladové stavy a skutečné živé integrace vyžadují ověření na provozním zařízení před nasazením.
- 85 cílených Node testů (včetně 5 serverových skupin kódů, 5 testů dekódování/etiket, 4 UI modelových skupin, ochrany offline cache a regresí katalogu, skladu, dokumentů a checklistů) prošlo s vypnutým externím připojením.
- Rumunská kontrola: 9236 zdrojových textů. Samostatná inventura UI nepočítá SQL klauzule ani knihovny třetích stran.
- Lokální dekódování skutečně vytvořených rastrových syntetických EAN-8, EAN-13, Code128, UPC-A, UPC-E a QR, kontrola neplatného UPC-E, ochrana proti opakovanému načtení. Vektorový A4 PDF štítek s diakritikou a zpětným dekódováním QR z vyrenderované stránky.
- Chromium se skutečně sestaveným Workerem, izolovanou D1/R2: správce přiřadil druhý kód a stáhl PDF; v mobilním interním výkazu vybral materiál, přesnou metráž 5,125 m a sklad; další známý kód fungoval bez připojení; průběžná evidence nezměnila zásobu. Ověřeno načtení druhého materiálu, koncept inventury a autentizované otevření z QR odkazu, 320–1440 px.
- Oprávnění správců, pracovníků a čtenářů, oddělení firem, přístup k vozidlu, návrhy, historické duplicity, atomické přeřazení a ochrana proti duplicitním odpisům ověřeny v izolovaných testech.
- Ověření novinek v obou tématech, podle rolí a na čtyřech šířkách. [Screenshoty a PDF](examples/web-0.8.9/README.md).
- Sestavení Sites i Cloudflare TEST a lokální kontrola chráněného API prošly; Cloudflare Access a heslové přihlášení ověřeno na izolovaných datech. Nasazení neproběhlo.

## Údržba skeneru

Nativní detektor prohlížeče se využije, pokud podporuje dané formáty; druhá cesta zpracovává snímky lokálně pomocí ZXing a QRCode, bez CDN. Zdroj balíčku je `scripts/barcode-vendor-entry.js`, přesné verze závislostí v `package-lock.json`. Přegenerování balíčku po změně závislosti: `npx esbuild scripts/barcode-vendor-entry.js --bundle --format=esm --platform=browser --minify --legal-comments=inline --outfile=web/barcode-vendor.js`, zachovat licenční oznámení a znovu prověřit verze offline cache. Licence jsou v `docs/licenses` a `web/barcode-vendor-LICENSE.txt`.
