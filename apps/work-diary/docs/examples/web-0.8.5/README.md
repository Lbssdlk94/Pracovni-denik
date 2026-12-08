# Ukázky 0.8.5

Výhradně izolovaná QA data. Nejde o skutečné zákazníky, zakázky, zásoby nebo právně podepsané dokumenty. Ukázky neobsahují navržené skutečné ceny.

| Typ | Dr. Závlaha | Dr. Garden |
|---|---|---|
| Interní výkaz | [PDF](irrigation-internal.pdf) | [PDF](garden-internal.pdf) |
| Pracovní výkaz | [PDF](irrigation-working.pdf) | [PDF](garden-working.pdf) |
| Servisní protokol | [PDF](irrigation-service.pdf) | [PDF](garden-service.pdf) |
| Předávací protokol | [PDF](irrigation-handover.pdf) | [PDF](garden-handover.pdf) |

- [Mobilní archiv](archive-390.png)
- [Desktopový archiv](archive-1440.png)
- [Mobilní průvodce](wizard-mobile.png)
- [Ověřený vstup podpisu](signature-desktop.png)

Reprodukce: `node scripts/build.mjs` a `node scripts/test-documents-browser.mjs`. Skript používá izolovaný Worker, SQLite/D1, R2 a testovací účty; neposílá e-maily, nevolá produkční web a neukládá produkční data.
