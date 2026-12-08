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
