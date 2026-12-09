# Správce – web 0.8.0

Technická role: `admin`.

V Zakázkách plánujete práci a přiřazujete techniky; přehled termínů je v existujícím plánování/kalendáři zakázek. V Docházce kontrolujete dostupné příchody, odchody a žádosti. V Týmu můžete přiřadit Pracovníka a Čtenáře. Ve Financích lze podle zapnutých funkcí zapsat nákup uhrazený ze zálohy pracovníka; použijte existující volbu nákupu ze zálohy, nezapisujte stejný nákup podruhé.

## Firma a obor

Dr. Závlaha a Dr. Garden používají společný web. Výběr firmy a povolené obory (Závlaha, Garden, Obojí) omezují dostupná data. „Obojí“ platí jen tam, kde je účtu přiděleno; změna filtru nepovolí cizí údaje.

## Připojení a bezpečné ukládání

- V horní liště sledujte stav spojení. „Uloženo v telefonu“ nebo „Čeká … změn“ neznamená, že data už vidí kolegové.
- Podporované offline záznamy se po obnovení spojení přenesou. Konflikt vyřešte podle nabídky aplikace; nevytvářejte kvůli čekání nový stejný záznam.
- Rozpracované podporované formuláře mají vlastní stav konceptu. Při hlášení chyby místního uložení stránku nezavírejte. Ne všechny operace lze dokončit offline; administrativní operace mohou vyžadovat server.
- Během čekání nemažte data prohlížeče ani neodinstalovávejte web. Místní neodeslaná data tím lze ztratit.
- Přepnutí firmy, oboru nebo účtu nepřidává oprávnění. Data jiného účtu se nesmějí synchronizovat pod vaším účtem.

## Vzhled a oznámení

Web 0.8.0 používá světlý vzhled i na zařízení v tmavém režimu. V horní liště jsou vedle sebe Dispečink a zvoneček podle dostupných funkcí. Kulatý křížek zavírá aktuální panel; centrum upozornění nemá druhý zvoneček. Osobní volba zobrazení výběru jazyka zůstává v nastavení.

Na iPhonu push vyžaduje web přidaný na plochu, podporovaný iOS a povolení oznámení. Zapnutí a zkušební oznámení jsou ve zvonečku → Nastavení oznámení. Registrace zařízení ani potvrzení o předání službě samy nepotvrzují zobrazení oznámení na telefonu.


## Web 0.8.1 – Kontakty a poptávky

V Poptávkách použijte **Převzít poptávku**. Uvidíte odpovědnou osobu a dobu od přijetí. Pokud ji převzal kolega, obnovte detail; nepřepisujte jeho práci. Odpovědnou osobu může oprávněný správce změnit v detailu. Zaznamenejte Zavoláno, Zaměření nebo Nabídku; pro Nevhodná vyplňte důvod. Získaná zakázka se nastaví existujícím převodem, nikoli ručním obcházením vazby.

U nalezených shod telefonu/e-mailu vyberte správného zákazníka. Shodné číslo samo neznamená stejnou osobu. Převod zachová vazby i Google identitu. Staré údaje bez oboru nejsou automaticky Závlaha.

Připomínky nastavíte tlačítkem **Připomínky** v Poptávkách. Po převzetí se zastaví. Eskalace míří na vlastníka a administrátora. Telefon může zvuk nebo push zpozdit či potlačit; kontrolujte i dashboard. Statistiky filtrujte podle firmy, data přijetí a odpovědné osoby; období používá UTC. Staré chybějící časy převzetí se do průměru nepočítají.

Hodnocení spolehlivosti zůstává v detailu zákazníka v Interním hodnocení. Je soukromé; nezapisujte je do Google názvu kontaktu ani veřejné poznámky. Pro serverové napojení webu je připraven [návod pro Zdeňka](napojeni-drzavlaha-zdenek.md). Verze není tímto návodem nasazena.


## Katalog materiálu – web 0.8.2

V **Materiál** najdete společný katalog obou firem. Filtr firmy nemění uloženou příslušnost položek. V editoru nastavíte výrobce, variantu, jednotku, nákupní/prodejní cenu, firmu, poznámku a fotografii JPEG/PNG do 5 MB. Nevyplněná nákupní cena není nula.

Na počítači označte řádky a otevřete **Hromadné úpravy**. Vyberte kategorii, firmu, úpravu ceny nebo archivaci/obnovení, prohlédněte náhled a potvrďte. Změny zachovají ceny v historických výkazech. Konfliktní řádky zůstávají k opravě; úspěšné změny se neopakují.

Ve **Filtrech a správě katalogu** spravujete kategorie a podkategorie. Doporučené kategorie i návrhy opravy Čerpací techniky vyžadují vaše potvrzení. Podobný název s jiným rozměrem není automaticky duplicita. Preferovaná položka ostatní pouze archivuje po potvrzení.

[Import/export CSV a Excel, mapování a bezpečný postup](material-import-export.md). Před první prací se skutečným exportem mWork365 ověřte mapování a náhled. Tato verze neobsahuje skladové stavy ani skenování.


## Sklad – web 0.8.3

Otevřete **Sklad → Nový sklad**. Vyberte centrální sklad, existující vozidlo nebo další sklad, firmu a odpovědného pracovníka. Vozidlo lze propojit právě s jedním skladem. Počáteční stavy zadejte podle skutečnosti příjmem nebo inventurou; aplikace je nevymýšlí.

V **Nastavení položky** určete sklad, katalogový materiál, minimum, umístění a případně neomezené množství. Neomezené položky se neodepisují. Mínusové stavy jsou viditelné v **Nedostatcích**, ale technika neblokují.

**Přesun materiálu**: zdroj, cíl, jedna či více položek a množství. Zkontrolujte potvrzovací přehled. Výdej i příjem tvoří jednu operaci. **Pohyby → Opravit** vytvoří opačný pohyb s povinným důvodem. Správný nový pohyb poté zadejte samostatně. Spotřebu z výkazu opravujte v původním výkazu, ne dalším ručním výdejem.

**Inventury → Nová inventura**: vyberte sklad a načtěte evidované stavy. Zadejte skutečné počty, zkontrolujte rozdíly a uložte koncept nebo zaškrtněte potvrzení. Pokud se mezitím zásoby změnily, porovnejte nový evidovaný stav; původní skutečné počty se při porovnání zachovají. Inventura i její případná oprava zůstávají v historii.

V **Doplnění** jsou žádosti pracovníků. Po fyzickém doplnění zapište příjem/přesun a žádost označte za vyřízenou. Centrum upozornění hlásí nedostatky, nepřiřazenou spotřebu a rozpracované inventury bez opakovaných kopií stejné situace.

Administrativní operace vyžadují internet. CSV/XLSX export obsahuje přístupná množství bez nákupních cen. [Podrobnosti a omezení skladu](../RELEASE-WEB-0.8.3.md).


## Web 0.8.4 – Ceníky

V sekci **Ceníky** spravujte položky, platnost, archivaci a cenové hladiny. Materiál se upravuje v původním katalogu. Hromadné změny a import vždy nejdříve zobrazí náhled. V detailu zákazníka otevřete **Cenová hladina** a nastavte firmě vlastní hladinu; bez ní platí základní ceny. **Individuální cena zakázky** nahrazuje slevu, nesčítá se s ní. U konceptu formuláře můžete výslovně aktualizovat ceny. Předané doklady zachovávají ceny. Správa vyžaduje internet.

Podrobnosti a formát importu: [verze 0.8.4](../RELEASE-WEB-0.8.4.md).


## 0.8.5 – Výkazy a protokoly

Ve Výkazy a protokoly kontrolujte dokumenty předané ke schválení. Vrácení i otevření nové revize vyžaduje důvod. Nastavte šablony, hranici minut a existující hodinovou sazbu. Úprava účtovaného času nemění docházku. E-mailové odeslání zůstává vyhrazeno vlastníkovi.

[Podrobný postup a omezení](../RELEASE-WEB-0.8.5.md).

## Web 0.8.6 – pokladna a platby

Finance → Pokladna a platby: potvrďte skutečné převzetí hotovosti, zkontrolujte uzávěrky terminálů a neuhrazené faktury. Interní předání se nezapočítává do příjmů. Detaily a omezení v [návodu verze](../RELEASE-WEB-0.8.6.md).

## Web 0.8.7 – měsíční docházka a odměny

V Docházce zkontrolujte celý měsíc, vyřešte chybějící záznamy a opravy, nastavte pravidla a uzavřete měsíc. Znovuotevření má audit. Osobní sazby a bonusy nastavujte pouze podle skutečných údajů; export je podkladem pro mzdy. [Návod verze](../RELEASE-WEB-0.8.7.md).

## Web 0.8.8 – checklisty

Ve správě formulářů nastavte povinnosti podle firmy a typu zakázky. Konečné dokončení vyžaduje skutečný důkaz nebo výjimku s důvodem. [Návod verze](../RELEASE-WEB-0.8.8.md).

## Web 0.8.9 – kódy materiálu

V katalogu spravujte jednoznačná přiřazení kódů a štítky. Používejte stejný QR materiálu v různých vozidlech, zásoby evidujte odděleně. [Návod verze](../RELEASE-WEB-0.8.9.md).

## Web 0.9.0 – přehled vedení

V Dnes přepínejte Celý tým a Moje práce; Povinnosti odkazují na existující záznamy a nevedou druhou evidenci. Správy a nastavení najdete v přehledných kategoriích. [Návod 0.9.0](../RELEASE-WEB-0.9.0.md).
