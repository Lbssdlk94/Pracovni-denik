# Zdeněk: serverové napojení formuláře drzavlaha.cz

Zatím pouze příprava. Neměnit živý formulář, měření Ads ani odesílat skutečné testovací poptávky bez dohody.

## Přístup

Správce cílového Workeru po schválení nasazení nastaví secret `INQUIRY_INGRESS_TOKEN` (nejméně 43 znaků, náhodných alespoň 32 bytů, např. base64url). Stejný secret uloží Zdeněk do chráněné konfigurace serveru firemního webu. Nepatří do GitHubu, HTML, klientského JS, URL, analytiky ani logů. Vyměnit bezpečným správcem hesel. Při rotaci koordinovat obě strany.

Server webu po vlastní validaci odešle HTTPS `POST /api/inquiries/ingress` na schválenou adresu deníku. Žádné přímé volání z prohlížeče ani CORS výjimka.

Hlavičky:

```http
Authorization: Bearer <secret ze serverového prostředí>
Content-Type: application/json
X-Zavlahy-Request: 1
Idempotency-Key: <UUID v4 vytvořené jednou pro dané odeslání>
```

Neposílat prohlížečové `Origin`/`Sec-Fetch-Site: cross-site`. Základní ochrana aplikace požadavky z cizího prohlížeče odmítá.

```json
{
  "firstName": "Jan",
  "lastName": "Novák",
  "phone": "+420777111222",
  "email": "jan@example.test",
  "street": "Zahradní 12",
  "city": "Praha",
  "zip": "11000",
  "category": "irrigation",
  "serviceType": "service",
  "source": "drzavlaha.cz",
  "description": "Prosím o kontrolu zavlažování zahrady.",
  "extras": {"referrer": "Google"},
  "consent": true,
  "consentText": "Souhlasím se zpracováním osobních údajů za účelem zpracování poptávky."
}
```

Jde o ilustraci, neposílat ji do produkce. `description` je poznámka/požadavek (8–4000 znaků). Jméno a příjmení 1–80, telefon 6–50 s alespoň 9 číslicemi, město do 80 jsou povinné. E-mail do 254 znaků a ulice do 160 mohou být u serverového příjmu prázdné; je-li e-mail vyplněn, musí být platný. Veřejný formulář samotného deníku se nemění. PSČ nepovinné. Kategorie: `irrigation`, `garden`, `both`. Služby závlahy: `new_install`, `service`, `winterize`, `spring_start`, `extension`; Garden: `garden_build`, `maintenance`, `planting`, `lawn`, `other`. Obojí přijímá služby obou kategorií. Server odmítá nesoulad služby a kategorie.

Volitelné: `extras.referrer` je jedna z hodnot Google, Instagram / Facebook, Doporučení, ChatGPT nebo jiná AI, Billboard, Firemní auto, Jiné (max. 80 znaků). Technický zdroj zůstává `drzavlaha.cz`; poznámku a původní lokalitu zachovejte v popisu. `company` (160), `preferredDate` YYYY-MM-DD, `extras.area` (80), `extras.water` (160), `extras.gardenNote` (500), souřadnice latitude/longitude. Maximální JSON 16000 bytů. Od 0.9.15 serverový příjem autentizovaným webem vyžaduje výslovné `consent: true` a neprázdné textové `consentText` se skutečným zněním z webu. Neporovnává text s `INQUIRY_CONSENT`, která zůstává textem vlastního veřejného formuláře deníku. Originální `consentText` včetně mezer a zalomení řádků se uloží bez úprav spolu s časem prvního přijetí (`created_at`). Souhlas jako skutečné potvrzení uživatele a právní nastavení webového formuláře má provozovatel ověřit před aktivací; tato změna pouze eviduje zaslané potvrzení, neřeší jeho právní platnost. Novému podání bez neprázdného textu nebo s nepravdivým souhlasem deník vrátí 400. Opakování staršího již přijatého pokynu se stejným klíčem a původním tělem zůstává kompatibilní.

## Odpovědi a opakování

- HTTP 200: `{ "ok": true, "id": "…", "number": "P-…", "replayed": false }`.
- Stejný klíč + stejné normalizované údaje včetně nezměněného textu souhlasu: 200, stejné id, `replayed: true`; nevzniká další poptávka ani úvodní upozornění.
- Stejný klíč + jiná data: 409. Neopakovat automaticky pod novým klíčem.
- 400: opravit data; 401: secret; 403: hlavičky/ochrana aplikace; 429: limit (60/min); 503: nenastavený příjem nebo nedostupnost.
- Při timeoutu/5xx opakovat s postupným odstupem a STEJNÝM klíčem i tělem. Serverová fronta musí klíč a tělo uchovat až do potvrzení. Neukazovat zákazníkovi falešný úspěch.

Zachovat současné e-mailové odeslání jako zálohu. Pokud se zapojí po nejistém timeoutu, uvést UUID i v interním e-mailu a upozornit obsluhu, že záznam může již být v deníku. Nespouštět konverzi Ads podruhé při opakovaném serverovém pokusu; existující analytiku vůbec neměnit.

## Kontrola nastavení webu před společnou aktivací

Podle aktualizace od Zdeňka z 9. 12. jsou serverové soubory připravené na hostingu a integrační příjem vypnutý. Následující body je potřeba společně ověřit, nikoli předpokládat jejich funkčnost bez testu.

- `mail.php`: do stávajícího JSON doplnit `extras.referrer` s hodnotou pole „Jak jste na nás přišli“ a `consentText` s aktuálními slovy, která zákazník skutečně viděl. Neměnit technický `source`. Nevyplněný e-mail ani ulici nevymýšlet; pro volitelný e-mail přizpůsobit validaci a záložní e-mail (Reply-To přidat jen pro platnou vyplněnou adresu).
- HTML: zobrazit text skutečně ukládaný v příjmu; ověřit mechanismus souhlasu a odkaz na zásady. O právním nastavení rozhodne provozovatel.
- Při delším výpadku je nezbytná funkční fronta mimo běžící HTTP požadavek. Před prvním odesláním trvale, atomicky uložit UUID a přesné tělo do chráněné fronty mimo veřejný kořen hostingu; přístup jen serverovým účtům. Opakovat v pozadí se stejným UUID a tělem, s odstupem, do potvrzené odpovědi 200 obsahující `ok: true` a číslo poptávky. Po potvrzení záznam bezpečně odstranit, při 400/401/403/409 předat k ručnímu řešení, neobnovovat UUID automaticky. Stanovit retenční dobu, expiraci a proces ručního řešení a kontrolovat frontu a záložní e-mail; log bez osobních údajů a secretu. Pokud se frontu nepodaří bezpečně uložit ani odeslat e-mail, nepředstírat přijetí. Funkčnost fronty na webovém hostingu ještě nebyla nezávisle ověřena.
- Uchovat stávající měření Ads a záložní e-mail; neodesílat reálný test bez společné dohody. Konfigurace secretu a aktivace zůstávají vypnuté/nenastavované v rámci této přípravy.

## Diagnostika a ověření

Oprávněný správce může přes přihlášené API `GET /api/inquiries/ingress-errors` přečíst posledních 100 chyb: kód, HTTP stav a čas, bez těla, osobních údajů či tokenu. Databáze uchovává nejvýše 1000 těchto chyb. Odmítnutí před samotným handlerem (např. ochrana Origin nebo instalace) sledujte též v serverových provozních logách. Nezapisovat Authorization ani osobní údaje do logů webu.

Před přepnutím otestovat izolované prostředí: špatný secret, chybějící souhlas, nesoulad služby, opakování stejného UUID, změnu dat se stejným UUID, výpadek po odeslání. Poté domluvit jediný označený produkční test s provozovatelem, převzetí správcem a ověření e-mailové zálohy. Teprve po potvrzení aktivovat skutečný provoz.
