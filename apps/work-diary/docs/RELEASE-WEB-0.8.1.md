# Web 0.8.1 – Kontakty a poptávky

Vývojová větev `release/web-0.8.1`, základ main `b6cfc74`. PR #50 sloučen do main 8. 12. 2026, merge commit `dbb94109d90387ea53b12d90a5550fc3a3a303f4`. Kód dokončen; nasazení čeká. Bez nasazení na Cloudflare; produkční data, nasazovací větev a nativní iOS se nemění.

## Co bylo hotové a co se mění

Již existovaly Google People OAuth, jednosměrná synchronizace, veřejný formulář, poptávky, explicitní převod na zákazníka a zakázku, push infrastruktura a soukromé hodnocení zákazníků. Tyto mechanismy jsou rozšířené, nikoli nahrazené.

- Google kontakty: nevyplněný obor zůstává „Bez oboru“. Závlaha, Garden a Obojí se zachovávají. Čte se společný adresář a obě původní evidence poptávek bez filtru právě vybrané firmy. Sloučení identit nastává pouze explicitním propojením. Shody s nesouvisejícím Google kontaktem se pozastaví ke kontrole, nepřepíší ani nezdvojí. Existující synchronizace po změnách a kontrola přibližně po pěti minutách zůstávají.
- Poptávky: společné čtení původních tabulek přes `inquiry_directory`, bez kopírování záznamů. Převzatá je odvozená ze stavu Nová a odpovědné osoby. Atomické převzetí používá existující verzi a přiřazení. Správce může odpovědnou osobu změnit. První čas převzetí zůstává zachovaný.
- Webový detail: stavy Nová, Převzatá, Zavoláno, Zaměření, Nabídka, Získaná zakázka, Nevhodná s důvodem; starší podrobné stavy nabídky a archiv zůstávají. Historie, poznámka, zdroj, služba, stáří a vazby zůstávají u původního záznamu. Staré ruční záznamy bez služby/oboru jsou označené „Neuvedeno“/„Bez oboru“, nikoli zpětně odhadnuté.
- Mobilní karty: převzetí a zavolání; desktopová tabulka: odpovědná osoba, stáří a zdroj. Nepřevzaté jsou zvýrazněné. Na mobilu mají karty přednost před statistikou. Dashboard umožňuje převzít jedinou čekající poptávku přímo.
- Statistiky nad všemi odpovídajícími záznamy (nezávisle na limitu seznamu): celkem, nepřevzaté, aktivně řešené, získané, nevhodné, úspěšnost zdroje, průměr prvního převzetí. Filtry firma, odpovědná osoba a datum přijetí. Hranice období jsou UTC a UI to uvádí. Neznámé historické časy nejsou dopočítávány.
- Připomínky: výchozí opakování 15 min, eskalace vlastníkovi/administrátorovi po 60 min, pak 30 min. Vše měnitelné v Poptávky → Připomínky. Existující serverový plánovač vytváří deduplikované notifikace. Po převzetí, uzavření nebo vypnutí připomínek se další odesílání zastaví. Již doručené OS notifikace nelze odvolat.
- Příjem firemního formuláře: autorizovaný serverový endpoint, validace, UUID idempotence, atomický zápis poptávky/historie/notifikace, bezpečné provozní logy. [Návod pro Zdeňka](navody/napojeni-drzavlaha-zdenek.md).

## Oprávnění a kompatibilita

Poptávky spravují dosavadní role vlastník, administrátor a správce. Pracovník a čtenář nedostávají nový přístup. Kontrola je i na serveru, včetně aktivních oborů a režimu pouze pro čtení. Soukromé hodnocení zákazníka (Spolehlivý, Neověřený, Problematický, Nespolehlivý, důvod, poznámka) zůstává v existujícím zákaznickém detailu a chráněném API.

Staré mobilní API ručních poptávek zůstává kompatibilní. Starší klienti mohou nadále vytvořit starý záznam bez nové služby či důvodu odmítnutí; povinný důvod v novém webovém workflow nelze vydávat za záruku pro neaktualizované klienty. Nativní aplikace nebyla měněna.

## Migrace a nasazení později

`0082_inquiry_workflow.sql` přidává sloupce, indexy, historii ručních poptávek, provozní log a čtecí VIEW. Nic nemaže, nepřepisuje firmy ani produkční obsah. Ve Cloudflare build mapě jsou nové migrační názvy připravené. Před schváleným nasazením zálohovat D1 a uchovat předchozí Worker; při návratu ponechat aditivní schéma, nesnažit se vracet data destruktivní migrací.

## Externí ověření, která teprve čekají

- Skutečný Google účet a jeho konflikty kontaktů; testy používají simulované People API, nevytvářejí reálné kontakty.
- Nastavení tajného klíče a úprava serveru drzavlaha.cz Zdeňkem; zatím nebylo aktivováno ani zkušebně odesláno do produkce. E-mailová cesta a Google Ads se nemění.
- Doručení push na skutečný iPhone: iOS/iPadOS 16.4+, web přidaný na plochu, povolení udělené klepnutím, platný serverový VAPID a subscription. Zvuk závisí na uživatelském gestu/nastavení prohlížeče, Soustředění a nastavení telefonu; přesné doručení, alarm ani opakovaný zvuk na pozadí nejsou garantované.
- Žádné automatické nasazení této verze ani zahájení 0.9.2.

## Ověření vývojové verze

- 53 cílených automatických testů prošlo: poptávky, Google kontakty, zákazníci včetně soukromí hodnocení, notifikace, dashboardová karta, novinky, kompatibilita firemní agendy a přesné URL offline cache.
- Skutečný lokální Worker + D1/R2 v prohlížeči: seznam a detail, převzetí, uložení služby/poznámky, dva souběžné požadavky (200 + 409); šířky 360, 390, 430 a 1440 px bez horizontálního přetékání.
- Okno novinek: role, přepnutí účtu, zapamatování přečtení, ochrana rozepsaného formuláře, čtyři šířky a nastavení světlého/tmavého systému. Web nadále vynucuje světlý vzhled.
- Překladová kontrola: 8116 zdrojových textů. Build a izolované spuštění chráněného API prošly.
- Testovací data jsou syntetická. Nejde o potvrzení živého Google účtu, produkčního cron nastavení ani doručení na fyzickém iPhonu.

### Screenshoty

[Seznam – mobil](images/web-0.8.1/inquiries-390.png) · [Seznam – desktop](images/web-0.8.1/inquiries-1440.png) · [Detail – mobil](images/web-0.8.1/detail-mobile.png) · [Detail – desktop](images/web-0.8.1/detail-desktop.png)

- Prošla skutečná výměna Service Worker cache bez obnovení rozepsaného vstupu a následné offline načtení s funkčním zavíráním dialogu.
- Finální Cloudflare balíček sestaven a ověřen lokálně: Access identita, přihlášení heslem bez Access, odmítnutí podvržených hlaviček a chráněné API. Nebyl publikován.
- Dodatečně ověřen převod ruční poptávky bez adresy; zákazník může mít prázdný seznam adres a opakovaný převod je odmítnut bez druhé zakázky.
