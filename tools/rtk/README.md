# Úsporný výpis pro agenty

Pro stručný přehled nedávných změn používej v kořeni důvěryhodné kopie
projektu `RTK_TELEMETRY_DISABLED=1 rtk git log -5`. Pokud RTK nemáš,
stačí `git log -5 --oneline`. Pro úplné zprávy, autora či čas spusť
`git log -5`. Kontroly chyb a rozhodnutí o nasazení vždy prováděj nad
původním výstupem. Žádné automatické přepisování příkazů se nezapíná.

**RTK benchmark** na GitHubu stáhne RTK 1.3.0 a ověří
SHA-256 balíčku. Spouští se ručně a u PR měnících nástroje RTK nebo jejich workflow.
Lokálně nainstaluj [RTK 1.3.0](https://github.com/rtk-ai/rtk/releases/tag/v1.3.0)
pro svůj systém do PATH a spusť `python3 tools/rtk/benchmark.py`.
Varianta `--git-only` srovná pouze dva nativní příkazy Gitu bez RTK.

Měření sleduje bajty standardního výstupu pro dohledání posledních pěti
commitů. Kontroluje přítomnost sedmimístných začátků jejich ID ve správném
pořadí. Neověřuje úplnost zpráv a neměří tokeny, cenu ani dobu běhu.
