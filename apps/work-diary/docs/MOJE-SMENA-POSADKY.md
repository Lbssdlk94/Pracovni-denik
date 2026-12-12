# Moje směna a posádky

Na telefonu v sekci Dnes vidí Pracovník kartu **Moje směna**. Čtenář má přehled bez zápisových akcí. Správce na telefonu může přepnout na **Moje směna** a tlačítkem **Současný přehled** se vrátí. Výchozí zůstává původní přehled. Desktop a nativní aplikace se nemění.

- Příchod a odchod jsou vlastní každému člověku. Při samostatném příchodu je zachována existující otázka pro uživatele s povoleným výběrem vozidla. Cestující použije **Začít směnu** u příslušného auta; není-li ve směně, uloží se nejprve jeho vlastní příchod a pak připojení. Když se mezi kroky změní stav posádky, již zapsaný příchod zůstane a pracovník může zvolit další krok.
- Každá posádka jedné zakázky pracuje nezávisle. Příjezd nebo ukončení prvního týmu nemění práci druhé posádky. Poslední posádka dokončuje návštěvu přes dosavadní výkaz a jeho schválení. Jiný den vícedenní zakázky zůstává samostatný.
- **Jedu pro materiál** mění stav, ne čas práce: vznik cesty ani návrat nemažou interval ani nevytvoří přestávku.
- **Ukončit směnu** je dostupné po vlastních dnešních návštěvách bez otevřeného pracovního intervalu. Pokud je nutný předčasný odchod, **Ukončit směnu s důvodem** ukončí jen vlastní směnu a uloží důvod. Doba společné zpáteční cesty zůstane součástí osobní směny.
- Pokud je u přiřazené zákaznické adresy uložen přesný bod a uživatel na viditelné stránce povolil polohu, karta nabídne potvrzení příjezdu při dostatečné přesnosti. Poloha sama nic nespouští ani neukončuje. Nová karta neposílá průběžnou polohu do externí služby. Čas příjezdu se zadává nepovinně ručně; směrování se otevře v Mapách. Automatický čas podle trasy není součástí této verze.
- Sdílené změny potřebují připojení; bez něj se aplikace netváří, že posádku změnila. Ostatní dosavadní formuláře a fronty bez připojení zůstávají. Otevřený panel obnovuje stav každých několik sekund, když s ním pracovník nepracuje.

## Ověření a nasazení

Test `node scripts/test-field-crews.mjs` potřebuje předem sestavený Worker. Používá izolovanou databázi, syntetické identity a výslovně blokuje externí síť. Přepínač `--browser` přidá Chromium. Pro odlišné umístění prohlížeče nastavte `QA_CHROMIUM_PATH`.

Před prvním nasazením zálohujte D1 a ověřte migraci `0027_field_crews` na testovací kopii. Je aditivní, nemění stávající hodiny ani stav dokončených zakázek. Nevracejte změny mazáním nových tabulek. Případný návrat předchozího Workeru může nové tabulky ponechat; před návratem dokončete aktivní skupinové jízdy, protože původní obrazovka s nimi neumí pracovat. Ověřte skutečný iPhone (Safari/PWA) zvlášť, zejména povolení polohy a návrat z Map.

Přeplánování: jízdy jsou evidované k zakázce a konkrétnímu dni, ne k pořadí položek v plánovači. Akce z otevřeného zastaralého přehledu se po změně plánu neprovede bez nového potvrzení. Aktivní posádky nelze přepsat starým výjezdem ani společným spuštěním časovačů ze starého detailu. Více samostatných návštěv téže zakázky přidělených stejnému člověku na stejný den zatím nejsou v posádkovém režimu podporované; takový rozpis ověřte v běžném detailu.

### Zadávání zakázky: jednotlivec nebo tým

Správce v kroku Naplánování volí **Jednotlivec** nebo **Tým**. U jednotlivce zůstane jen hlavní pracovník. Tým vyžaduje hlavního pracovníka a nejméně jednoho kolegu; přehled před uložením ukáže všechny vybrané. Existující zakázky odvozují typ z přiřazení a žádná nová databázová migrace není potřeba. **Naplánovat později** ponechá zakázku nepřiřazenou.

Při sólové návštěvě stačí na telefonu **Vyrazit**. U týmové návštěvy může řidič s vybraným vozem zvolit **Vyrazit s posádkou** nebo **Jedu sám**. K samostatné jízdě se ostatní nepřipojují, i když řidič používá služební vůz. „Tým“ tedy neznamená automaticky jedno auto.

Tlačítka rozlišují, co se stane hned a co ještě vyžaduje potvrzení. **Jsem na místě, začít práci** zapíše obojí. **Odjet pro materiál** nepřeruší pracovní čas. **Otevřít výkaz k dokončení návštěvy** výkaz pouze otevře: návštěva se předá až odesláním. **Ukončit směnu** ukončí jen vlastní docházku.
