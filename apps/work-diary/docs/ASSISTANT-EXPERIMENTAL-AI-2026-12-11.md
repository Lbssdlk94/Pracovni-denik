# Experimentální jazykový model – 11. 12. 2026

## Stav
Samostatný prototyp, ve výchozím stavu vypnutý. Oprava přirozeného
zadávání z PR #98 funguje nezávisle na této změně. Neaktivovat službu
ani nenastavovat placený tarif bez ověření a schválení.

Veřejný Cloudflare AI Playground: deset syntetických českých vět (dotaz
na plán, vytvoření servisu, změna osoby/termínu, vybraný zákazník,
neúplné zadání, cena, sklad, negace). Gemma 4 při prvním průchodu
nenaplnila požadovanou JSON strukturu a zaměnila některé plánovací
dotazy a pokyny. GPT-OSS 120B při druhém pokusu s upravenou instrukcí
a teplotou 0 nezobrazil odpověď. Nejde o srovnatelný benchmark a zatím
není žádný model přijatý do ostrého provozu. Nebyla použita zákaznická
data ani skutečný účet Workers AI.

## Integrace
- Experimentální interpretace přirozené věty, nikoliv autonomní vykonávání.
- Model dostane aktuální text do 500 znaků, datum a dva příznaky kontextu.
  Nedostává databázové záznamy, historii, interní identifikátory ani nástroje.
- Strukturované výsledky se validují; chybějící, nevěrohodné a nejasné
  hodnoty se nesmí stát potvrzeným zápisem. Podporovaný zápis je pouze
  návrh servisní zakázky a jeho revize. Finální zápis prochází původním
  kontrolovaným potvrzením a existujícími oprávněními.
- Základní asistent je dostupný i při neaktivním modelu, vyčerpání limitu
  nebo selhání služby.
- Nastavení ASSISTANT_EXPERIMENTAL_AI a ASSISTANT_EXPERIMENTAL_MODEL
  se v nasazovací konfiguraci nepřidávají. Testy používají syntetickou
  databázi a simulovanou odpověď poskytovatele.

## Náklady a podmínky aktivace
Cloudflare Free má 10 000 neuronů denně v rámci účtu, podle
[ceníku Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/).
Na placeném účtu může nad bezplatný limit vzniknout útrata. Lokální
denní rozpočet 5 000 neuronů je konzervativní rezerva; není ověřením
tarifu ani celkové spotřeby jiných služeb. Před aktivací ověřit účet Free
a jeho tvrdý limit, cenu modelu, podmínky zpracování dat, skutečné chování
modelu přes vazbu AI, kvalitu na českých i rumunských větách a čas
odpovědi. Zopakovat nezávislé příklady jednotlivě, nikoliv jen dávkou.
Povolit jen po schválení výsledků; bez placeného tarifu.
