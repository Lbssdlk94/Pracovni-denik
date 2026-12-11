# Část A1 – ověření Raynetu a inspirace
Datum 11. 12. 2026

**Reálný test v CRM neproběhl:** veřejné [demo](https://raynet.cz/demo/) vyžaduje registraci zkušební verze nebo objednanou ukázku. [Registrace](https://app.raynet.cz/vyzkouset-zdarma/) vyžaduje účet a souhlas. Nebyl vytvořen účet, připojena schránka ani použita reálná data. Následující zjištění vycházejí z oficiální dokumentace a jejích ukázek, ne z praktické práce v účtu.

1. Kontakt/poptávka/případ: [převedení leadu](https://support.raynetcrm.com/hc/cs/articles/360047555371-P%C5%99eveden%C3%AD-leadu) a [založení případu](https://support.raynetcrm.com/hc/cs/articles/201623646-Zalo%C5%BEen%C3%AD-obchodn%C3%ADho-p%C5%99%C3%ADpadu) popisují návaznost na zákazníka a aktivitu.
2. Schránky: [propojení](https://support.raynetcrm.com/hc/cs/articles/21783670752157-Propojen%C3%AD-e-mailov%C3%A9-schr%C3%A1nky-s-Raynetem) dokládá Gmail, Outlook a ostatní IMAP, volitelné složky, omezený historický import (max rok/5000 zpráv); jedna schránka na uživatele, jedna osoba na schránku, nepodporované sdílené složky, tarif Professional a vyšší.
3. Příjem a přiřazení: [rejnetování](https://support.raynetcrm.com/hc/cs/articles/22692490275613-Rejnetov%C3%A1n%C3%AD) ukazuje automatické přiřazení při jednoznačné shodě a ruční řešení při chybějící či víceznačné shodě.
4. [Příchozí a odchozí e-maily](https://support.raynetcrm.com/hc/cs/articles/21785204951453-P%C5%99%C3%ADchoz%C3%AD-a-odchoz%C3%AD-e-maily): odpověď, přeposlání, nová zpráva, přílohy, CC/BCC, koncept, vazby a bezpečnost. Přesné RFC hlavičky, chování vláken, odpovědět všem, deduplikace prakticky neověřeny.
5. [Nastavení pošty](https://support.raynetcrm.com/hc/cs/articles/21784189804701-Nastaven%C3%AD-po%C5%A1ty): dokumentace popisuje zrcadlení vlastní schránky a synchronizaci složek. Přímo odeslání z telefonu a právě jeden import nebyly ověřeny.
6. [Založení aktivity](https://support.raynetcrm.com/hc/cs/articles/202133298-Zalo%C5%BEen%C3%AD-aktivity), [telefonáty](https://support.raynetcrm.com/hc/cs/articles/4404831288209-Telefon%C3%A1ty), [schůzky](https://support.raynetcrm.com/hc/cs/articles/4404457810705-Sch%C5%AFzky), [časová osa](https://support.raynetcrm.com/hc/cs/articles/202151178-%C4%8Casov%C3%A1-osa): eviduje výsledek, odpovědnost, termín, navazující aktivitu.
7. [Karta klienta](https://support.raynetcrm.com/hc/cs/articles/201806493-Detailn%C3%AD-karta-klienta): více adres, kontaktních osob a navázaných případů, chronologický přehled.
8. [Smazání a odrejnetování](https://support.raynetcrm.com/hc/cs/articles/25455401323037-Smaz%C3%A1n%C3%AD-a-odrejnetov%C3%A1n%C3%AD-e-mailu) a [bezpečnostní úrovně](https://support.raynetcrm.com/hc/cs/articles/201637936-Bezpe%C4%8Dnostn%C3%AD-%C3%BArovn%C4%9B): soukromá schránka vs sdílená CRM aktivita, oddělená historie. Sdílení a kontrola práv přímo v účtu neověřeny.

## Doporučená architektura pošty
Šifrované přihlašovací údaje mimo klient/zdroj/logy, oddělit schránku od věcné firmy, vazby na konkrétní zákazníky a zakázky, čtení i odesílání kontrolovat zvlášť. Nejednoznačná komunikace zůstává nepřiřazena, ruční změny auditovat. Omezený import s idempotencí, u nejistého timeoutu odeslání neobnovovat slepě; nemazat uloženou historii při přesunu/smazání v poště.

**Důležité omezení Českého hostingu:** [nastavení poštovních klientů](https://www.cesky-hosting.cz/napoveda/e-maily/nastaveni-postovniho-klienta/) uvádí IMAPS (port 993). [Politiky SMTP](https://www.cesky-hosting.cz/napoveda/e-maily/politiky-smtp-serveru/) a [odesílání z webových aplikací](https://www.cesky-hosting.cz/clanky/hostingove-zpravy/odesilani-e-mailu-z-webovych-aplikaci/) však zakazují využití běžného smtp.cesky-hosting.cz automatizovanou webovou aplikací. WebSMTP/PHP je určeno pro jejich webservery; vyhrazená služba vyžaduje potvrzení poskytovatele. Cloudflare Workers [TCP sockets](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/) technicky podporují TLS, port 25 je blokovaný. Nejprve ověřit oprávněný příjem IMAPS, ponechat existující Resend pro systémové zprávy; běžný odchozí e-mail řešit pouze schválenou metodou a vhodným ukládáním kopie do Sent. Žádná služba nebo schránka nebyla aktivována.

## Potřebná rozhodnutí
- Schválení demo účtu Raynet a výhradně syntetické zkušební schránky pro praktický A1 (ne osobní Gmail).
- Skutečná první firemní schránka, uživatelé a práva číst/odesílat, složky a časový rozsah importu; druhou schránku až po přejímce první.
- Schválený způsob SMTP/odeslání a Sent, retenční politika, náklady. Přihlašovací údaje pouze bezpečným způsobem, nikdy v chatu nebo dokumentaci.
- Ověření doručení až samostatným schváleným testem. Stav odesláno není důkaz doručení.
