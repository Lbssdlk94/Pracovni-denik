# Souhrn vývoje webu 0.8.5–0.8.9

Vydání navazují na 0.8.4. Vývoj probíhal v oddělených větvích, postupně s kontrolou každého vydání. Produkční data, nativní iOS a nasazovací větev Cloudflare nebyly upraveny.

| Verze | Obsah | Revize | Dokumentace |
|---|---|---|---|
| 0.8.5 | Výkazy, protokoly, čas a uložení podpisových revizí | [PR #54](https://github.com/Lbssdlk94/Pracovni-denik/pull/54), sloučen | [Návod a ověření](RELEASE-WEB-0.8.5.md) |
| 0.8.6 | Platby, hotovost, terminály, faktury, účtenky | [PR #55](https://github.com/Lbssdlk94/Pracovni-denik/pull/55), sloučen | [Návod a ověření](RELEASE-WEB-0.8.6.md) |
| 0.8.7 | Docházka, schvalování, osobní sazby a odměny | [PR #56](https://github.com/Lbssdlk94/Pracovni-denik/pull/56), sloučen | [Návod a ověření](RELEASE-WEB-0.8.7.md) |
| 0.8.8 | Checklisty, povinné kroky, předání a audit výjimek | [PR #57](https://github.com/Lbssdlk94/Pracovni-denik/pull/57), sloučen | [Návod a ověření](RELEASE-WEB-0.8.8.md) |
| 0.8.9 | QR a čárové kódy materiálu | release/web-0.8.9 | [Návod a ověření](RELEASE-WEB-0.8.9.md) |

## Před nasazením

- Ověřit konkrétní větev, sestavení a migrace Cloudflare s ohledem na odlišnou historii produkčního repozitáře; připravit zálohu a rollback plán.
- Na fyzickém iPhonu/Androidu ověřit podpisy, fotoaparát, skenování a offline režim v HTTPS.
- Potvrdit živá propojení, skutečné konfigurace cen, mzdových sazeb, skladů a uživatelů bez testovacích zápisů do produkce.
- Proškolit zaměstnance podle [rolí](navody/README.md); použít ukázky a omezení v dokumentaci jednotlivých vydání.

Žádné automatické nasazení nebylo provedeno. Vývoj 0.9.0 není zahájen.
