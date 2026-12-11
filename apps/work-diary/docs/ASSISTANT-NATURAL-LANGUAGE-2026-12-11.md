# Asistent: přirozenější čeština a aktuální evidence

## Návod

V kartě Asistent lze zadávat například:
- „Co dneska máme na programu?“, „Kam máme zítra jet?“, „Co máme naplánováno příští týden?“
- „Vytvoř zakázku Servis u Nováka na pondělí 8–10 a dej ji Zdeňkovi“.
  Po návrhu lze napsat „A dej tam ještě Pavla“ nebo „Ne, radši ve středu“.
  Nový návrh nahrazuje předchozí. Uložit lze pouze potvrzením.
- „Kolik stojí postřikovač R-VAN 14?“, „Za kolik prodáváme R-VAN 18?“, „Kolik nám zbylo 32mm potrubí ve skladu?“.
  Pokud existuje více stejných kódů, upřesněte např. „QA14 katalog 2027“.
- Na otevřené zakázce „Co máme za materiál na této zakázce?“ nebo „Přidej k aktuální zakázce 2 ks QA14“.
  Při rozepsaném společném interním výkazu se materiál uloží do jeho podkladu. Neprovádí se potvrzení spotřeby; stávající skladové rozdělení a historické ceny zůstávají pod správou výkazu.
- „Co mi ještě zbývá udělat?“, „Kdo má zapnutou směnu?“, „Kolik jsem dneska dělal?“, „Kdo nám ještě nezaplatil?“, „Kolik ještě máme nevyfakturováno?“.

Respektují se role a aktuální firma. Platby a pohledávky používají existující přehled financí; účtování konkrétní moderní zakázky vychází ze společného podkladu a posledního interního výkazu, nikoli z přijatých plateb. Starší výkazy zůstávají kompatibilní. Podepsané, potvrzené a archivované dokumenty se tímto nerozepisují. Kontrola protokolu uvádí povinná pole podle šablony, ne univerzální požadavek na podpis. Stávající složitější diktování celého protokolu zatím používá původní cestu; nelze jím přepsat společný výkaz.

## Volitelné skutečné porozumění přes Workers AI

Cloud model je připraven pouze pro klasifikaci nejednoznačných dotazů na čtení. Nepřijímá data z databáze, historii ani kontextové identifikátory. Neupravuje záznamy. Doplňující parametry se validují a odpovědi získává stávající autorizovaná evidence. Při nedostupnosti modelu zůstává základní asistent.

Produkční příznak ASSISTANT_FREE_AI zůstává vypnutý. Zapnout jej lze až po ověření skutečného tarifu **Workers Free** na daném účtu (nikoli pouze nabídky bezplatného tarifu); tento tarif má tvrdý denní limit 10 000 neuronů. Na Workers Paid se využití nad kvótu účtuje, proto tam příznak nezapínejte bez výslovného schválení nákladů. Aplikace má ještě vlastní limit 100 pokusů za den v databázi a časový limit odpovědi. Účet může kvótu sdílet s překlady a jinými aplikacemi. Viz [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) a [JSON mode](https://developers.cloudflare.com/workers-ai/features/json-mode/).

## Ověření a omezení

- Samostatný syntetický test přirozených vět, návrhů, jejich zneplatnění, katalogu přes 200 položek, ročníků a společného výkazu; test modelu používá simulovanou odpověď, nikoli placený požadavek.
- Běžný asistent funguje i bez modelu; rozšířený serverový parser vyžaduje připojení. Existující omezený offline režim a offline fronta nebyly rozšířeny.
- Žádná migrace, změna produkčních záznamů, nativní iOS aplikace ani automatické posílání zpráv.
- Živý model, přesnost rumunských volných vět, fyzické zařízení a veškeré historické dokumentové akce vyžadují další ověření.

### Doplňování zakázky po jednotlivých zprávách

Příklad: „Zítra budeme dělat servis u Nováka, dej to Petrovi.“
Asistent připraví novou zakázku s nalezeným zákazníkem a odpovídajícím pracovníkem; termín nepřesouvá. Následující dotaz na zákazníka nezahodí připravený návrh. Pokyn „Dej jí Petra Nového a zákazník Novák v 8ráno“ upraví existující návrh. Pokud není uveden čas konce, asistent ponechá údaje v rozpracovaném zadání a zeptá se na konec (např. „Do 10“). Změny zůstávají nepotvrzené až k uložení; zneplatněné potvrzení již nelze použít. Po vyhledání zákazníka lze použít také „Zítra u něj bude servis“. Při nejasné identitě nevybírá automaticky.
