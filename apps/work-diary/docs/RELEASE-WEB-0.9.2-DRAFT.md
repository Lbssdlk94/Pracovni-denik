# Web 0.9.2 – Meta a externí poptávky (místní koncept)

**Stav:** izolovaný, nenasazený prototyp převodníku. Není tu napojení na Meta, nové nastavení produkce, přihlašování, webhook ani uložení poptávky. Nemění stávající formulář, Google Kontakty, data ani nasazovací větev Cloudflare.

## Co lze ověřit již teď

V adresáři aplikace `apps/work-diary` spusťte:

```sh
node scripts/preview-meta-leads.mjs docs/examples/web-0.9.2/meta-leads-synthetic.json
node --test tests/meta-leads-preview-v092.test.js tests/service-worker-cache.test.js
```

Přiložená **výhradně syntetická** sada obsahuje čtyři řádky: jeden návrh nové poptávky, stejné opakování, poptávku bez zaznamenaného souhlasu a data neznámého formuláře. Výsledek: 1 připravená k ruční kontrole, 1 duplicita, 2 k ověření, 0 konfliktů; žádná změna databáze. Nejde o import nebo potvrzení skutečně získaných zákazníků.

Převodník `worker/meta-leads-preview.js` nevolá žádné síťové rozhraní ani databázi. Jeho vstupní schéma je **námi definovaný syntetický výměnný formát**, nikoli tvrzení o aktuálním formátu Graph API. Lokální příkaz načte pouze jeden označený soubor, maximálně 2 MB. Používejte fiktivní data; do souboru nedávejte skutečné leady, klíče ani tokeny. Uživatelské rozhraní, správa a aktivace živé integrace zatím nevznikly.

### Pravidla mapování

- Identifikátory leadu, stránky, formuláře, reklamní kampaně a reklamy jsou řetězce číslic (nikoli JavaScript čísla). Poslední dva jsou nepovinné a představují pouze deklarované přiřazení ve fixture.
- Každý známý formulář musí mít výslovně nastavenou dvojici ID stránky + ID formuláře, zdroj `meta_lead_ads`, právě jednu firmu (`irrigation` / `garden`), typ služby z existujícího katalogu a mapu polí. Údaje ve formuláři samy nesmějí rozhodovat o firmě. Neznámá dvojice není kandidátem.
- Pole odpovídají stávající poptávce: křestní jméno, příjmení, telefon, e-mail, ulice, město a popis jsou povinné; firma, PSČ a preferovaný termín jsou nepovinné. Chybějící nebo víceznačná data zůstávají k ručnímu ověření, nerozděluje se automaticky jméno a nevymýšlí se adresa, GPS, kontakt ani datum.
- Konfigurace musí výslovně deklarovat pole souhlasu, jeho přesnou přijatou hodnotu, verzi textu a zatím přesnou shodu s textem `INQUIRY_CONSENT`. V záznamu musí být právě jedna shodná odpověď; jinak žádný kandidát. Tím se neověřuje, co živý uživatel skutečně viděl, a nejde o souhlas s marketingem.
- Z ID leadu a konstantního zdroje vznikne deterministický klíč ve formátu UUID stávajícího `inquiries.client_token`. Otisk kanonických údajů, mapování, souhlasu a deklarovaného přiřazení reklamy připravuje pro kontrolní pole `inquiries.payload_hash`. Klíč se nemění při změně formuláře či firmy; změněná data se nesmí vydávat za další poptávku.
- Volitelný syntetický snapshot `existing` obsahuje jen přesné `client_token`, `source`, `payload_hash`. Shodný klíč a otisk hlásí opakování; rozdílný obsah, firma či zdroj hlásí konflikt. Shodný kontakt se jiným ID automaticky neslučuje. Dva různé kandidáty pro stejné ID blokují celý tento konflikt. Žádné zápisy ani ruční/automatické slučování nejsou součástí náhledu.
- Základní report počítá **vstupní řádky** podle výsledku, firmy a deklarovaného ID kampaně; duplicity se nepočítají jako připravené nové leady. Položky bez mapování se zobrazí zvlášť. Náklady, dosah, prokliky, konverze reklamy a CPL se z těchto dat nepočítají. CLI nezobrazuje kontakty, souhlas, interní klíč, otisk ani ID jednotlivých leadů.

## Podmínky další implementace (nejsou součástí tohoto kandidáta)

1. Vlastník potvrdí Meta Business/Page a formuláře obou firem, aktuální dokumentaci rozhraní a účel zpracování dat; vyjasnit zda a jak lze zpracovat kontakty při neúplných odpovědích. Přezkoumat reálné privacy notice, dobu uchování a nakládání s žádostmi o výmaz. Ruční test fiktivních dat je oddělen od skutečného účtu a předávaných osobních údajů.
2. Ověřit aktuální dokumentaci a testovací režim Meta, schválené rozsahy oprávnění a infrastrukturu pro autentizovaný příjem. Tajné údaje pouze na serveru, žádné tokeny ve webu, příkladech, GitHubu či logu. Ověřit legitimní původ, konkrétní mapování, odolnost proti opakování, limity, retry a evidenci chyb bez PII. Neopírat důvěru o uvedenou identitu v datech samotných.
3. Po novém schválení implementovat vypnutý samostatný příjem, oddělený od současného `handleInquiryIngress` pro drzavlaha.cz. Potřebuje atomické uložení přes `inquiries.client_token/source/payload_hash` a audit; sladit sdílenou validaci s `publicPayload` v `worker/inquiries.js`. Stávající `createReceivedInquiry` vytváří notifikace a může posílat e-maily, proto jej v náhledu **nevoláme** a skutečná integrace musí mít zvláštní ověřenou politiku oznámení. Historické leady, zákazníci, rozpracované či odmítnuté poptávky se automaticky nepřepisují.
4. Rozhodnout a dokumentovat přípustnost uložení ID kampaně, reklamy, formátu času přijetí a prokazatelného souhlasu; pokud je potřeba, přidat aditivní migraci a audit. Stávající statistika `inquiryStats` již seskupuje poptávky podle zdroje, ne podle placené kampaně. Napojení kampaní, skutečných nákladů, metrik platformy, atribuce a získaných zakázek vyžaduje ověřené údaje, pravidla období a oprávnění. Zakázat sdílení mezi firmami, dokud není role a izolace ověřena.
5. V izolovaném Worker+D1 se syntetickými daty prokázat opakované doručení, nesouhlas, neúplné odpovědi, změnu formuláře/firmy, chybnou identitu, statistiky a stávající převod poptávky bez duplicit. Reálný test, aktivace webhooku, propojení reklam a jakékoli odeslání skutečného e-mailu či SMS vyžadují samostatné schválení; do té doby ponechat produkci a Cloudflare beze změny.

## Omezení a ověření

- Node testy: 15 nových zkoušek převodníku + 2 regresní testy offline cache, celkem **17/17 prošlo**.
- Nejsou zde žádné nové HTTP cesty, webové moduly, role, závislosti ani databázové migrace. Výstup příkazu je místní report; žádné nasazení ani napojení skutečných účtů.
- Google Kontakty, příjem z existujícího webového formuláře, e-mail, SMS, Meta Graph API a skutečné kampaně nebyly aktivovány ani testovány.
