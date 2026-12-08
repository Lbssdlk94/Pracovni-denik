# Web 0.8.8 – Checklisty a povinné kroky

Výchozí stav: 0.8.7, PR #56 sloučen do main (f8720db7). Pouze web; bez produkčních dat a nasazení.

## Pracovník

- Otevřete zakázku a její povinné kroky. Přehled ukáže procento splnění, chybějící odpovědi a odkaz na související část zakázky.
- Vyplňte checklist podle typu práce a firmy, doplňte vyžadovaný text, fotografie nebo podpis. U závady popište další postup.
- Konec pracovní doby a předání nedokončené zakázky nejsou totéž jako finální dokončení. Můžete je použít, i když některý krok zůstává otevřený.
- Připomínka chybějících povinností využívá stávající notifikace; nevzniká nový plánovač ani další e-mailový systém.

## Správce

- Ve správě formulářů upravte šablony checklistu podle firmy a typu zakázky. Nastavte pořadí, podmínky, povinnost, důkaz a případné vyřazení šablony.
- Nastavte skutečně požadované kroky. Nové povinnosti nezapínejte plošně nad starými zakázkami, pokud neodpovídají jejich průběhu.
- Finální dokončení kontroluje server, nikoli pouze tlačítko. Pokud výjimečné dokončení schválíte, zadejte důvod; výjimka je zaznamenána v historii.
- Neuveďte neověřenou kontrolu jako splněnou pouze proto, aby zakázka šla dokončit.

## Omezení

- Výchozí šablony nejsou automatickou změnou do starých realizací.
- Skutečné fotografie, podpisy, doručení notifikací na fyzickém zařízení a nasazení zůstávají neověřené v ostrém provozu.

## Ověření

- 110 cílených Node testů bez externích služeb: 87 běžných a 23 relativních časových scénářů s řízeným poledním časem (místní půlnoc jinak správně suspenduje otevřené směny). Testovány všechny cesty finálního dokončení, výjimky, evidence, race guard, připomínky, podpisové a šablonové revize, sklad a ceny.
- Rumunská kontrola 9075 textů.
- Migrace 0088 pouze přidává ochranné triggery dokončení. Změna stavu se ověří ve stejné databázové transakci, jednorázový průkaz se spotřebuje; přímá změna stavu nesmí splnění přeskakovat.
- Chromium: skutečný detail syntetické zakázky, povinná fotografie a výkaz, blokace finální změny stavu přes API, existující připomínka v upozorněních, čtyři šířky 320–1440 px.
- [Screenshoty](examples/web-0.8.8/README.md).
- Úplná záloha zachovává nastavení i historii checklistů; párový převod, který by je nezachoval, bezpečně zastaví.

- Sestavení a izolované ověření Sites a Cloudflare Workeru prošlo. Nasazení neproběhlo.
