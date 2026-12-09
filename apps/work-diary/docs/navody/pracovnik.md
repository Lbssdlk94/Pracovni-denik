# Pracovník – web 0.8.0

Technická role: `worker`.

V Docházce evidujete vlastní práci a používáte dostupné žádosti. V přístupné zakázce využijte existující akce výjezdu, příjezdu, zápisu práce a dokončení. Fotografie, materiál a protokoly zapisujte v příslušném detailu podle oprávnění. Stav zakázky a aktivní pracovní čas nejsou totéž. Správa týmu a správcovské finanční zápisy nejsou pracovníkovi dostupné.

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


## Web 0.8.1

Správa poptávek, jejich statistiky, převzetí a soukromé hodnocení zákazníků zůstávají dostupné pouze oprávněným správcům. Vaše dosavadní oprávnění k zakázkám a kontaktům se nemění. Pokud potřebujete předat novou poptávku nebo opravit kontakt, obraťte se na správce. Oznámení na iPhonu vyžadují web přidaný na plochu, iOS 16.4 nebo novější a povolení oznámení. Zvuk a čas doručení ovlivňuje nastavení telefonu; aplikace je nemůže zaručit.


## Materiál – web 0.8.2

V existujícím výkazu nebo protokolu otevřete výběr materiálu. Hledejte podle názvu, kódu, výrobce nebo varianty, případně omezte kategorii. Zadejte množství a přidejte položku přímo do rozepsaného výkazu. Metry a další jednotky podporují desetinné množství.

Hvězdička uloží oblíbenou položku, volba **Naposledy použité** nabízí poslední přidaný materiál. Tyto preference patří účtu v tomto prohlížeči; nepřenášejí se mezi zařízeními. Archivované položky nelze nově vybírat. Historické výkazy ponechávají původní cenu.

Pracovník nemůže měnit katalog ani katalogové ceny a nedostává nákupní ceny. Dostupnost položek odpovídá oboru a oprávnění. Bez internetu lze použít dříve načtený katalog; správa a import vyžadují připojení.


## Můj sklad a spotřeba – web 0.8.3

V **Sklad** vidíte přidělený sklad nebo sklad svého vozidla. Hledejte materiál; další filtry a historii rozbalíte v **Filtry a přehledy**. Červený mínus znamená chybějící evidovanou zásobu, nikoli zákaz použití materiálu. Tlačítkem **Požádat o doplnění** odešlete vedení požadavek; opakovaná otevřená žádost stejné položky se nezaloží.

Materiál zapisujte jen jednou, v protokolu nebo pracovním výkazu konkrétní zakázky. U každé položky vyberte sklad a množství. **Uložit** uchová koncept. **Potvrdit protokol / Předat formulář** potvrdí spotřebu a odečte materiál. Metry lze zadat desetinně. Neomezené položky se neodepisují. Bez zvoleného skladu zápis projde, ale vedení musí chybějící přiřazení dořešit.

Při vrácení materiálu snižte množství v původním protokolu nebo položku odeberte a znovu potvrďte. U již předaného formuláře požádejte vedoucího o opravu podle stávajících oprávnění. Opakované uložení stejného množství nemění zásoby znovu. Stejnou skutečnou spotřebu nezapisujte navíc do druhého dokladu.

Pro offline práci nejdříve s internetem otevřete zakázku, její protokol/formuláře, katalog a sklad. Zápis bez připojení je označený **Čeká na synchronizaci**; zobrazená zásoba je pouze poslední známý serverový stav. Po připojení se odešle existující frontou. Konfliktní zápis nemažte bez kontroly vlastních hodnot; jeho chyba zůstane viditelná.


## Web 0.8.4 – Ceníky

Ve formuláři vyberte položku práce, služby, nářadí nebo dopravy, zadejte množství a přidejte ji do výkazu. Cenu určuje ceník zakázky; neměňte slevy ani katalogové ceny. Při odpojení zůstává zápis v dosavadní frontě. Nové položky dostanou konečnou cenu při synchronizaci, již uložené položky zachovávají cenový snímek. Tentýž výkon nezapisujte do dvou samostatných dokladů.

Podrobnosti a formát importu: [verze 0.8.4](../RELEASE-WEB-0.8.4.md).


## 0.8.5 – Výkazy a protokoly

Otevřete zakázku → Formuláře a protokoly. Zkontrolujte skutečný čas, materiál a sklad, doplňte práci, fotografie a podpis podle šablony. Uložení uchová koncept; předání požádá o schválení. Offline stav označuje čekající synchronizaci, ceny nejsou konečné do potvrzení serverem. Podpis po změně obsahu zopakujte.

[Podrobný postup a omezení](../RELEASE-WEB-0.8.5.md).

## Web 0.8.6 – platby a účtenky

V detailu přidělené zakázky evidujte pouze skutečně přijatou hotovost či platbu kartou. U nákupu vyplňte stav papírové účtenky a přiložte fotku. Předání hotovosti potvrzuje vedení. [Návod verze](../RELEASE-WEB-0.8.6.md).

## Web 0.8.7

V Docházce vidíte vlastní příchod, odchod, historii a žádosti o opravu. Svoji odměnu vidíte jen při povolení vedením. [Návod verze](../RELEASE-WEB-0.8.7.md).

## Web 0.8.8

V detailu zakázky jsou ověřené povinné kroky. Doplnění otevře příslušnou část; práci lze předat nedokončenou bez označení celé zakázky hotovou. [Návod verze](../RELEASE-WEB-0.8.8.md).

## Web 0.8.9 – skenování materiálu

Materiál u zakázky lze vybrat podle kódu, zadat množství a sklad a potvrdit položku do stávajícího výkazu. Skenování samo zásobu neodepisuje. [Návod verze](../RELEASE-WEB-0.8.9.md).

## Web 0.9.0 – Dnes a povinnosti

Na telefonu se otevírá Dnes. Zvolte příchod/odchod, přidělenou návštěvu, materiál, účtenku nebo výkaz; stisk stavu připojení zobrazí čekající změny. Nepotvrzený skladový nebo finanční pohyb není hotový. [Návod 0.9.0](../RELEASE-WEB-0.9.0.md).
