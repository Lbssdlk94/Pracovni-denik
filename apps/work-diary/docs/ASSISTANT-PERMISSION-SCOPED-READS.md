# Čtení Pracovního deníku asistentem

Asistent čte údaje na vyžádání jako stejný přihlášený uživatel, ne jako vlastník. Pro nové přehledy používá stejné serverové čtecí cesty jako web. Znovu se kontroluje aktuální účet, firma, role, přiřazení a dostupnost modulu. Kontext zakázky či zákazníka slouží jen k výběru záznamu, nikdy jako důkaz oprávnění. Text příkazu ani odpověď modelu nemůže vybrat libovolnou serverovou cestu.

„Ukaž“ a „Najdi“ jsou rovnocenné čtecí pokyny. Zobrazí stejný výsledek; zákaznický detail se sám otevře jen po výslovném pokynu „Otevři“.

## Příklady

- „Ukaž aktuální zakázky“, „Ukaž adresář zákazníků“, „Ukaž přehled zahrad“
- „Ukaž katalog materiálu“, „Ukaž dostupné sklady“, „Zobraz ceník“
- „Ukaž archiv dokumentů“, „Ukaž dokumenty této zakázky“, „Přečti deník realizace této zakázky“
- „Ukaž moje záznamy docházky“, „Ukaž přehled vozidel“, „Ukaž seznam týmu“
- „Ukaž konverzace v Dispečinku“, „Ukaž historii komunikace s tímto zákazníkem“
- „Ukaž finanční záznamy“, „Ukaž chybějící účtenky“, „Ukaž platby této zakázky“

„Této zakázky“ a „tohoto zákazníka“ vyžadují otevřený nebo dříve jednoznačně nalezený záznam. Přehledy ukazují až osm položek; nejde o úplný export. Čtení nevytváří návrh zápisu, nic neschvaluje ani neodesílá. Při čtení skladů a vozidel se nepouští pravidelná upozornění.

Jde o vybrané přehledy a pole, ne o procházení všech obrazovek či příloh. Tělo pošty, obsah PDF a fotografií, přístupové údaje a zálohy nespadají do tohoto rozšíření. Čtení konverzací zde znamená jejich seznam, nikoli zprávy uvnitř. Nové odpovědi s údaji z přehledů se neukládají do místní historie rozhovoru. Po obnovení stránky je nutné přehled vyžádat znovu. Rozšíření nevyžaduje externí ani placenou AI.
