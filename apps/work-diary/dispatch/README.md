# Dispečink 0.1.0 – implementace k ověření

Migrace: drizzle/0055_dispatch.sql (journal, schema a snapshot). Původní návrh initial-schema.sql je historický, nepoužívat.
API: GET/POST /api/dispatch/conversations; GET/POST /api/dispatch/conversations/:id/messages.
Správce zakládá testovací skupiny s explicitními členy; všechny platné role včetně reader mohou posílat běžné textové zprávy. Při čtení i zápisu se kontroluje aktuální členství a obor. Historie po 50 zprávách, klientské ID brání duplicitám. Náhled role a read-only workspace využívají stávající ochrany. Bez hlasu, hovorů a AI.

Před sloučením a nasazením:
- npm ci, npm run check, npm run build, npm run test:dispatch-worker (z apps/work-diary), stávající regresní testy.
- Ověřit Drizzle snapshot generátorem, izolovaný D1 a skutečný sdílený workspace (oddělení oborů, odebrání role, licenční změna, náhled, read-only).
- Ověřit kompatibilitu starších záloh a řízený převod; lokální konverzace se po změně topologie záměrně nezpřístupňují automaticky.
- Ověřit soukromí/export, limity a provozní konfiguraci. Funkce je v samostatné instalaci vždy dostupná (přepínač z Nastavení funkcí byl odstraněn; v pracovních prostorech rozhoduje politika organizace).
- API testy jsou napsané, nikoli spuštěné v tomto prostředí. Neprohlašovat vydání za ověřené.

Další verze 0.1.1: ikona a základní UI. Soukromé zprávy 0.2.0, plnohodnotné skupiny 0.2.1.
