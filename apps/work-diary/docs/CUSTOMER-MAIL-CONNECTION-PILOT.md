# Firemní pošta: podmínky zapnutí

Tato změna sama žádnou schránku nepřipojuje. Nedělejte z ní samostatný
produkční mailový release. Nemění DNS, směrování pošty, systémové e-maily
ani stávající složky. Protokolový test je izolovaný.

## Co ověřit v klientské sekci Českého hostingu

1. Vlastník ověří doménu a schránky ve [správě hostingu](https://www.cesky-hosting.cz/podpora/nastroje-pro-spravu/).
   Pro první pokus použijte novou testovací schránku na stejném hostingu,
   ne celou historií zaplněnou adresu info@drzavlaha.cz.
2. Pro příjem nastavte [IMAPS](https://www.cesky-hosting.cz/napoveda/e-maily/nastaveni-postovniho-klienta/)
   s kontrolou certifikátu, port 993. Potvrďte název složky Odeslaná pošta.
   Test zahajte od aktuálního UID, bez importu starší pošty.
3. Pro běžnou poštu z aplikace nepotřebujeme heslo jejího uživatele v chatu.
   Tajné údaje vloží vlastník pouze do zabezpečeného nastavení konektoru.
   Před aktivací zpřístupněte schránku jmenovitě; vlastník týmu nemá
   automaticky přístup ke všem zprávám bez přiděleného oprávnění.
4. Výchozí smtp.cesky-hosting.cz je určen pro klienty, nikoli webové aplikace.
   [WebSMTP je určen pro aplikace hostované u Českého hostingu](https://www.cesky-hosting.cz/clanky/hostingove-zpravy/odesilani-e-mailu-z-webovych-aplikaci/).
   Ověřte v klientské sekci, zda je už aktivní a zda lze konektor provozovat
   v rámci současné služby. Z Cloudflare na něj bez ověření nepřepínejte.
   Alternativou je už schválený aplikační poskytovatel s ověřeným
   odesílatelem a navazujícím uložením do IMAP Sent. Nevytvářejte nový
   placený závazek ani nepřesměrovávejte doménu.

## Přejímka

- Na testovací schránce ověřte příchozí zprávu, odpověď v témže vlákně,
  přílohu, zprávu odeslanou mimo Deník, jednu kopii v Sent a deduplikaci.
- Garden schránka může řešit závlahovou zakázku. Zařazení Obojí nemění,
  kdo může číst její poštu. Ověřte také časovou osu, přímý odkaz a přílohy
  po odebrání oprávnění.
- Po timeoutu SMTP neopakujte odeslání bez kontroly. Přijetí poskytovatelem
  neznamená doručení. Po změně IMAP UIDVALIDITY zastavte synchronizaci
  a nastavte nový bezpečný výchozí bod; nemažte uložené zprávy.
- Samostatně ověřte šifrování a správu tajných údajů, zálohu/obnovu,
  selektivní import, rozsah ukládání příloh a skutečnou frontu.
- Produkční připojení povolte po úspěšné přejímce. Začněte příjmem v režimu
  bez historie, pak teprve odesíláním ze schválené adresy. Vypnutí
  konektoru nemá smazat dosavadní časovou osu.

## Co je v tomto návrhu

- Oddělení obchodního zařazení od zdrojové schránky a jejího oprávnění.
- Zobrazení přijatých/odeslaných importovaných záznamů v historii, text
  bez aktivního HTML; přílohy jsou zatím pouze metadata.
- Oddělené adaptéry pro načtení omezené dávky z ověřeného IMAPS a pro
  bezpečné odeslání přes předem povolenou SMTP službu s ochranou
  proti opakování. Nejsou zaregistrované jako běžící služba, rozhraní
  živé aplikace je zatím nevolá. Před nasazením je potřeba zabezpečené
  propojení konektoru, řízení fronty a finální schvalovací rozhraní.

### Navržené nastavení v Deníku

1. Vlastník otevře **Nastavení → Integrace → Firemní pošta**.
2. Vybere **Nová schránka**, vyplní adresu, název a firmu, stiskne
   **Přidat schránku**. Tím ještě nepřipojuje server ani nestahuje poštu.
3. Vybere uživatele a uloží jmenovitý **Přístup**: **Čtení pošty**
   zobrazí zprávy, **Správa pošty** navíc umožní přiřazení.
4. Po autorizovaném propojení konektoru přihlášený vlastník s oběma právy
   uvidí **Příjem** a **Odeslaná pošta**. U každé složky nejprve **Začít bez
   staré pošty**, poté **Načíst novou poštu**. Přenos je po jednotlivých
   omezených dávkách, bez plánované kontroly. Bez vlastníka, práv či
   konfigurace se nepřenášejí žádné zprávy.
5. Odesílání z této nabídky zatím není k dispozici. Resend pro systémové
   zprávy zůstává samostatný.

### Nastavení pro správce infrastruktury

Na schváleném hostu, který umožňuje Python WSGI a odchozí IMAPS, nasaďte
`scripts/mail/bridge_app.py:application` s TLS před aplikací a limity na
vstup. Přístup je vázaný na jedinou schránku přes serverové proměnné
`PD_MAIL_IMAP_HOST`, `PD_MAIL_IMAP_USER`, `PD_MAIL_IMAP_PASSWORD`,
`PD_MAIL_SENT_FOLDER` a náhodný tajný `PD_MAIL_BRIDGE_TOKEN`.
Záznamy požadavků nesmí obsahovat Authorization, těla a mailové adresy.
Do hostingu Deníku nastavte jen `CUSTOMER_MAIL_BRIDGE_BOX`,
`CUSTOMER_MAIL_BRIDGE_URL` (HTTPS, cesta /v1/sync) a tajný
`CUSTOMER_MAIL_BRIDGE_TOKEN`. Žádný IMAP klíč není v Deníku ani v prohlížeči.
Standardní konfigurace umožní pouze ruční příjem. Zkušební odpověď se
zapíná odděleně podle následující části. Změnu UIDVALIDITY předejte
vlastníkovi; klíč ani checkpoint neobnovujte automaticky.

### Samostatná zkouška odesílání

Nestačí nasadit pouze nový kód. Až bude ověřena povolená SMTP služba a
existovat druhá samostatná testovací adresa, lze na testovací schránce
povolit odpověď pouze na ni. Do konektoru nastavte
`PD_MAIL_PILOT_SEND=1`, `PD_MAIL_PILOT_TEST_TO`, bezpečný trvalý soubor
`PD_MAIL_PILOT_STATE_PATH`, `PD_MAIL_APP_SMTP_HOST`,
`PD_MAIL_APP_SMTP_PORT`, `PD_MAIL_APP_SMTP_USER`,
`PD_MAIL_APP_SMTP_PASSWORD` a režim `tls` nebo `starttls`. Deník musí
současně mít `CUSTOMER_MAIL_BRIDGE_PILOT_SEND=1` a shodnou adresu
`CUSTOMER_MAIL_BRIDGE_TEST_TO`. Bez obou nastavení je odesílání vypnuté.
Odpovědět může výhradně vlastník s právem na zvolenou schránku, z karty
fiktivního zákazníka a jen na předem schválenou testovací adresu.
Potvrzení „server přijal“ neznamená veřejné doručení. Při chybě kopie do
Sent zkontrolujte schránku ručně; zprávu znovu neposílejte.
