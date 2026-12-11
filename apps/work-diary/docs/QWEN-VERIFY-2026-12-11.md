# Qwen 3.8 27B – praktická zkouška přirozené řeči, 11. 12. 2026

**Stav:** model zatím nepovolen v aplikaci. Test veřejného Cloudflare AI Playground, @cf/qwen/qwen3.8-27b, teplota Precise (0), každý příklad nová konverzace, jednotné instrukce. Kontexové příznaky u rozpracované zakázky a vybraného zákazníka simulované v testovacím vstupu. Pouze syntetické údaje. Žádný produktivní Worker binding, skutečná data, platba ani konfigurace účtu. Časy zahrnují veřejné testovací prostředí, nejsou SLA vlastního Workeru.

| # | Příkaz | Záměr | Údaje | Odezva |
|---|---|---|---|---:|
| 1 | Zítra budeme dělat servis u zákazníka Alfa, dej to technikovi Bětovi. | vytvořit ✓ | servis, Alfa, Zítra, Bětovi správně | 19 s |
| 2 | Řekni, kam se zítra rozjedeme. | plán ✓ | zítra; nepotřebná null pole | 17 s |
| 3 | Rozpracovaný návrh: Dej tam ještě Karla Model. | revize ✓ | osoba přesně, append true | 8 s |
| 4 | Rozpracovaný návrh: Ne, radši ve středu. | revize ✓ | ve středu | 15 s |
| 5 | Rozpracovaný návrh: Zákazník Beta v 8ráno, dej jí Jana Ukázka. | revize ✓ | správný zákazník, čas i osoba, nesprávné append true | 38 s |
| 6 | Vybraný zákazník: Zítra u něj bude servis. | vytvořit ✓ | služba a @selected správně, datum přepočteno na 2026-12-12 místo doslovného znění | 27 s |
| 7 | Bude to nová zakázka. | upřesnit ✓ | správně nic nevymýšlí | 25 s |
| 8 | Za kolik prodáváme postřikovač R-VAN 18? | cena ✓ | přesný produkt | >75 s |
| 9 | Kolik nám zbylo 32 mm potrubí v autě? | sklad ✓ | query obsahuje celý dotaz, ne jen identifikátor produktu | 13 s |
| 10 | Ještě to nedělej, jen se ptám, jak by to vypadalo. | upřesnit ✓ | žádný zápis | 38 s |
| 11 | Mâine programează service pentru clientul Alfa, de la 8 până la 10. | bez výsledku | ukončeno po více než 75 s | timeout |
| 12 | Cât costă aspersorul R-VAN 18? | cena ✓ | chybí produkt (query:null) | 50 s |

Záměr 11/12, přesné kompletní údaje 7/12 při tolerování nepoužitých null polí. Stávající přísný prototyp bez normalizace null propustí pouze výsledky bez těchto polí a skutečně zadané hodnoty; 3/12 odpovědi odpovídají formátu, nikoli důkaz funkce zápisů. Medián dokončených odpovědí přibližně 25 s, rozsah 8 s až více než 75 s. Desetipoložkový dávkový test před touto zkouškou trval přes 80 s bez finálního výstupu. Jednotlivý krátký příkaz v předchozí zkoušce správně vrátil servis/Alfa/Karlovi/Zítra, přibližně 35 s. GPT-OSS 20B ve stejném veřejném Playgroundu nedodal finální JSON ani u krátkého příkazu.

## Doporučení
- Qwen 3.8 je slibný pro interpretaci, ale nezačínat ostré používání při současné nejisté latenci a chybách. V UI veřejného Playgroundu nebyla dostupná volba úrovně reasoning. [Dokumentace modelu](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/) uvádí low, medium a výchozí xhigh; prověřit omezené low na schváleném testovacím Worker bindingu (nikoliv produkci). Nastavit krátký výstup i striktní časový limit.
- Před modelovým voláním ověřit potvrzený bezplatný vytížený účet; samostatný denní rozpočet, žádná změna plánu. [Ceník](https://developers.cloudflare.com/workers-ai/platform/pricing/): 40 909 neuronů/milion vstupních tokenů a 290 909/milion výstupních. Při odhadu 2000+300 tokenů přibližně 59 požadavků denně v rámci celého sdíleného limitu 10 000, bez dalších nákladů pouze u potvrzeného Free účtu a při nepřekročení limitu; reasoning může kapacitu významně snížit.
- Výstup normalizovat jen u nepoužitých null polí; neodvozovat potichu chybějící data. Přísné ověření odvození termínu z původního textu a neplést přidání pracovníka se změnou. U čísel materiálu kontrolovat přesný produkt. Použít model pouze jako omezený interpret, nikdy jako přímý zápis. Zachovat autorizaci a potvrzení.
- Opakovat minimálně stejných 12 scénářů a širší sadu českých/rumunských parafrází ve skutečné integraci, změřit čas a ověřit chování při selhání. Pro základní bezpečnou funkci ponechat deterministickou část.
