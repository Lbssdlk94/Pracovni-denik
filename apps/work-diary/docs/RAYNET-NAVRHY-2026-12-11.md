# Raynet – návrhy pro Dr. Závlaha a Dr. Garden
Datum: 11. 12. 2026

**Část B: pouze průzkum a návrhy, nikoli implementace.** Zdrojem je oficiální veřejná dokumentace Raynetu a dostupný základ Pracovního deníku. Praktický test v účtu nebyl možné dokončit bez registrace: [demo](https://raynet.cz/demo/) odkazuje na zkušební účet nebo [objednání ukázky](https://raynet.cz/chci-ukazku/). Žádná registrace, platba, připojení schránky ani skutečná komunikace neproběhla.

## 1. Odpovědná osoba a další krok na každé otevřené poptávce (P1)
- **Problém:** Po telefonátu, schůzce nebo nabídce není vždy jasné, kdo na případu pokračuje a do kdy.
- **Inspirace:** Raynet rozlišuje zadavatele a řešitele, termín, kontext aktivity a připomenutí. Ověřeno v dokumentaci: [Úkoly](https://support.raynetcrm.com/hc/cs/articles/360019701237-%C3%9Akoly), [Notifikace](https://support.raynetcrm.com/hc/cs/articles/201836437-Nastaven%C3%AD-notifikac%C3%AD).
- **Příklad:** Matěj ukončí schůzku a přidělí Zdeňkovi nabídku do pátku. Stav „čekáme na zákazníka“ má termín další kontroly.
- **Základ:** Deník má stav a přiřazení poptávky, povinnosti a upozornění; část A přidá ruční aktivity. Doplnit přehled „Chybí vlastník / další krok / po termínu“, ne druhou evidenci úkolů.
- **Přínos:** Odpovědnost a riziko zdržení bez další práce technika.
- **Náročnost:** malá až střední, navazuje na A6; výjimky pro uzavřené případy. Nejvyšší priorita.

## 2. Obchodní nástěnka a předání do realizace (P2)
- **Problém:** Neschválená nabídka a naplánovaná práce se snadno zamění; údaje se přepisují.
- **Inspirace:** [Obchodní nástěnka](https://support.raynetcrm.com/hc/cs/articles/4432592312593-Obchodn%C3%AD-n%C3%A1st%C4%9Bnka), [převedení leadu](https://support.raynetcrm.com/hc/cs/articles/360047555371-P%C5%99eveden%C3%AD-leadu) a [fáze případu](https://support.raynetcrm.com/hc/cs/articles/201738406-Stavy-obchodn%C3%ADho-p%C5%99%C3%ADpadu). Dokumentace, nikoli živý test.
- **Příklad:** Nová → převzatá → zaměření/podklady → nabídka odeslána → přijata/odmítnuta → převod na zakázku → předání/fakturace. V každé fázi vlastník a datum.
- **Základ:** Deník již přijímá poptávky, má stav, přiřazení, převod a plánování; desktopová nástěnka nad stávajícími daty, mobil kompaktní seznam. Stav realizace odvozovat ze zakázky.
- **Přínos:** Vedení vidí předání a ztracené příležitosti. Bez dvojího založení zakázky.
- **Náročnost:** střední; stavové vazby a oprávnění obou firem.

## 3. Verzované nabídky a upozornění (P3)
- **Problém:** Po změnách ceny/rozsahu není jasné, kterou verzi obdržel zákazník a kterou přijal.
- **Inspirace:** [Založení nabídky](https://support.raynetcrm.com/hc/cs/articles/202196138-Zapnut%C3%AD-a-zalo%C5%BEen%C3%AD-nab%C3%ADdky-a-objedn%C3%A1vky), [PDF e-mailem](https://support.raynetcrm.com/hc/cs/articles/360018097678-Odesl%C3%A1n%C3%AD-nab%C3%ADdky-a-objedn%C3%A1vky-e-mailem), [spouštěče automatizace](https://support.raynetcrm.com/hc/cs/articles/13511941393181-Spou%C5%A1t%C4%9B%C4%8De-automatizace). Dokumentace; skutečné verzování v Raynetu nepotvrzeno, verzování je vlastní návrh.
- **Příklad:** Verze 1 odeslána v úterý, verze 2 po změně čerpadla uchová původní PDF a ceny. Po pěti pracovních dnech bez reakce interní úkol, nikoli automatický e-mail. Přijetí verze vytvoří podklad zakázky.
- **Základ:** katalog, ceníky, PDF, dokumenty a schvalování, poptávky/zakázky. A ukládá e-mailové znění; nepřidávat druhý archiv.
- **Přínos:** méně přepisování, dohledatelné ceny a schválení.
- **Náročnost:** střední až velká, stálé verze cen, PDF, idempotence, schválení. Až po A.

## 4. Přehled vedení – obchodní výhled a kapacita (P4)
- **Problém:** Sjednané návštěvy, očekávané zakázky, nevyfakturovaná práce a skutečné platby jsou různé metriky.
- **Inspirace:** [Prodejní trychtýř](https://support.raynetcrm.com/hc/cs/articles/201623776-Prodejn%C3%AD-trycht%C3%BD%C5%99), [odhad prodeje](https://support.raynetcrm.com/hc/cs/articles/4410153993105-Odhad-prodeje), [vývoj prodeje](https://support.raynetcrm.com/hc/cs/articles/202132898-V%C3%BDvoj-prodeje), [analýzy](https://support.raynetcrm.com/hc/cs/sections/200373927-Anal%C3%BDzy). Dokumentace.
- **Příklad:** Dvě realizace čekají na termín, Garden má příští týden kapacitu. Oddělený výhled potvrzených a nezávazných částek, zdroje a konverze poptávek.
- **Základ:** plánování, evidence skutečné práce, docházka, finance, fakturace, dashboard. Číst již existující záznamy a nepočítat společné zakázky dvakrát.
- **Přínos:** rychlé rozhodnutí o kapacitě a obchodu, bez dalších úkolů technika.
- **Náročnost:** střední; definice metrik, oprávnění, filtry podle firmy a období.

## 5. Sezónní a následná péče (P5)
- **Problém:** Kontroly po realizaci, zimování, spuštění a pravidelná údržba mohou propadnout.
- **Inspirace:** [Karta klienta](https://support.raynetcrm.com/hc/cs/articles/201806493-Detailn%C3%AD-karta-klienta), [opakované aktivity](https://support.raynetcrm.com/hc/cs/articles/201780507-P%C5%99ehled-akc%C3%AD-u-aktivit) a [série případů](https://support.raynetcrm.com/hc/cs/articles/205068899-S%C3%A9rie-obchodn%C3%ADch-p%C5%99%C3%ADpad%C5%AF). Dokumentace.
- **Příklad:** V únoru seznam posledních realizací bez plánovaného jarního servisu. U zahrad individuální intervaly dle smluv.
- **Základ:** předplatná/servisní období, návštěvy, servisní připomínky; navázat na skutečnou poslední návštěvu, ne novou duplicitu.
- **Přínos:** dlouhodobá péče a předvídatelné vytížení.
- **Náročnost:** malá až střední; správné historické údaje a plán dalšího kroku.

### Rozhodnutí
Část B jen předložit oběma vlastníkům. Největší přínos před přechodem z mWork má první návrh. Bez nového tarifu, automatického rozesílání nebo pravidelného monitorování bez samostatného schválení. Vždy zachovat jednoduché ovládání na telefonu, existující data a práva obou firem.
