# Web 0.8.7 – Docházka a odměny

Výchozí stav 0.8.6, PR #55 sloučen do main (73c5eeea). Pouze web, bez nasazení a produkčních dat.

## Pracovník

- Docházka → dnešní příchod/odchod, evidovaný čas a historie. Při chybě využijte žádost o opravu, ne osobní přepis jiných pracovníků.
- Dosavadní odměna se zobrazí pouze tehdy, když správce tuto možnost povolí. Sazby jiných zaměstnanců se nezobrazují.

## Správce

- Měsíční tabulka využívá celou dostupnou šířku. Otevřete konkrétní den pro příchod, odchod, přestávky, nepřítomnost a opravu.
- Kontrola měsíce ukazuje chybějící nebo neuzavřené údaje, dlouhé a překrývající se směny, plánované dny a žádosti. Volný den bez doloženého plánu se automaticky nepovažuje za chybu.
- Před uzavřením vyřešte neuzavřené směny/intervaly a nevyřízené žádosti, zkontrolujte varování. Uzavřený měsíc se neupravuje; znovuotevření vyžaduje důvod a audit.
- Nastavte skutečné osobní hodinové sazby podle data platnosti, případné individuální odměny a export podkladů pro mzdy. Zákaznický ceník se tím nemění.

## Omezení

- Žádná skutečná mzda ani sazba není předvyplněná. Neúplné a neschválené záznamy nejsou bez upozornění vydávány za schválené.
- Export je podklad, nikoli plný mzdový systém, výpočet daní či automatické vyplacení peněz.
- Fyzické zařízení, skutečné mzdy, produkční konfigurace a nasazení zůstávají mimo rozsah.

## Ověření

- 92 cílených Node testů: 69 izolovaných regresních a nových testů, dalších 23 časových testů opakováno s řízenými poledními hodinami. Jejich původní relativní časové příklady překročily místní půlnoc a spustily správnou existující suspendaci směn; testovací hodiny byly posunuty pouze v izolovaném procesu, ne v aplikaci.
- 8905 textů prošlo kontrolou rumunského rozhraní.
- Migrace 0087 přidává zamykání a audit měsíců a ochranné triggery; zachovává staré záznamy, chrání schválené volno a doplňuje ochranu převodu dat nových tabulek 0.8.6/0.8.7.
- Odměny se ukládají ve stávajících nastaveních s auditem; úplná záloha je obsahuje. Řízený párový převod, který by je neuměl zachovat, je zastaven namísto tiché ztráty.
- Sestavená aplikace v izolované databázi, červené/zelené stavy nelze vydávat za data z produkce.

- Chromium: skutečná stránka Docházka s izolovaným testovacím záznamem, přepnutí měsíce, uzavření a znovuotevření přes skutečné API, 390/768/1440 px. [Screenshoty](examples/web-0.8.7/README.md).
- Samostatně novinky, světlý/tmavý vzhled dialogu a ochrana rozepsané práce.

- Sestavení a izolované ověření Sites a Cloudflare Workeru prošlo. Produkční nasazení neproběhlo.
