# GPS Dozor — polohy aut na mapě

Správci mohou v mapě zapnout vrstvu Auta. Server čte pouze seznam skupin a aktuální polohy aut z oficiálního API https://a1.gpsguard.eu/api/v1/. Neodesílá změny do GPS Dozoru a nestahuje historii jízd.

V Cloudflare Workeru nastavte jako secrets `GPS_DOZOR_USER` a `GPS_DOZOR_PASSWORD` (existující API přístup k GPS Dozoru). Nic z toho neukládejte do GitHubu, klientského JavaScriptu ani do chatu. Dále nastavte `GPS_DOZOR_INSTALLATION_ID` na ID konkrétní instalace. Musí souhlasit s `INSTALLATION_ID`; jinak je integrace vypnutá. Volitelné `GPS_DOZOR_GROUPS` obsahuje čárkami oddělené kódy povolených skupin. Bez něj se načtou skupiny přístupné účtu, nejvýše deset. Dostupnost API a limity ověřte u poskytovatele pro svůj tarif.

Endpoint GET /api/vehicles/gps je pouze pro správce při zapnutých vozidlech, mapě a poloze. Přístupové údaje zůstávají na serveru. Poslední odpověď se sdílí v paměti Workeru nejvýše po minutě; různé běžící instance Workeru mají samostatnou cache. Při chybě se opakování odloží o minutu, stará odpověď se použije nejvýše hodinu. Poloha starší než deset minut je vizuálně označená. V databázi se historie poloh neukládá. Obnovování mapy běží jen na viditelné stránce se zapnutou vrstvou.

Dokumentace poskytovatele: https://www.gpsdozor.cz/documentation/api
