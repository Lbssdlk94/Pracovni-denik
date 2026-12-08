# Změny webové aplikace

## 0.8.1 – Kontakty a poptávky (připraveno k revizi, nenasazeno)

- Bezpečné převzetí poptávky, odpovědná osoba, historie, důvod odmítnutí a služba v existujícím detailu.
- Mobilní rychlé akce, desktopová tabulka, filtrování a statistiky podle zdroje, firmy a správce.
- Nastavitelné připomínky a eskalace v existujícím notifikačním systému; ukončení po převzetí.
- Google kontakty bez chybného přiřazení oboru, explicitní identita při převodu a ochrana před přepisem cizích kontaktů.
- Zabezpečený serverový příjem z drzavlaha.cz s idempotencí a návodem; živý web se nemění.
- Aditivní migrace 0082, aktualizované české/rumunské texty a offline cache.
- Podrobnosti, omezení starších klientů a externí ověření: [verze 0.8.1](docs/RELEASE-WEB-0.8.1.md).

## 0.8.0 – 8. 12. 2026 – Stabilizace a sjednocení

Stav: PR #49 sloučen do main; finální webové vydání připraveno. Nasazení je schválené; publikování a sjednocení automaticky nasazované větve blokuje nemožnost ověřit skutečnou konfiguraci Cloudflare.

- Sjednocený zdroj webu z main a Cloudflare větve se zachováním používaných firem, rumunštiny, docházky, financí, kontaktů, Dispečinku a schváleného vzhledu.
- Dočasně vynucený světlý vzhled včetně Asistenta a barvy prohlížeče; tmavé styly jsou zachované pro budoucí obnovení.
- Sjednocena mezera mezi ikonami průhledné mobilní horní lišty na 8 px; zachovány společné kulaté křížky.
- Nová verze offline cache stability-v080 a stručné novinky pro správcovské role.
- Opraven test Web Push ve skutečném workerd runtime, aby používal současné modulové importy. Test rolí respektuje sdílený katalog materiálu a zákaz starých přihlašovacích odkazů; serverová oprávnění se nemění.
- Jednorázová kontrola vydání sestaví dev artefakt před testy, aby nemohla použít zbylý produkční balík.
- Doplněny návody pro pět skutečných rolí a dokumentace vydání/rollbacku.

Žádná nová produkční SQL migrace, nový funkční modul ani úprava nativní iOS aplikace oproti main. Stav ověření a nasazení: [dokumentace vydání](docs/releases/0.8.0.md).
