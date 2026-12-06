# Registro de incidentes

Erros reais dos agentes usados neste trabalho (Claude Code e subagentes dele) e a mudança no harness que impede cada um de se repetir. Cada entrada cita o commit dessa mudança: `git show --stat <hash>` mostra o que mudou.

Regra da casa: quando um agente erra, a correção do código não basta. Pergunte o que no harness (gate, hook, script ou documento) deixou o erro acontecer, mude isso num commit próprio e, depois, registre a entrada aqui citando o hash desse commit (o hash só existe depois do commit, por isso a entrada vem num commit seguinte).

## 1. Script com CRLF quebrou o kit-gates no bash

- **O que aconteceu.** O agente clonou o fork numa máquina com `core.autocrlf=true` no Git. O checkout trouxe os arquivos com CRLF, e a primeira rodada do kit falhou antes de testar qualquer regra: `kit-gates/verificar.sh: line 3: set: -\r: invalid option` e `$'\r': command not found`. O agente tinha escrito o `scripts/gates.sh` e o orquestrador sem perceber que todo `.sh` do clone estava com CRLF; o mesmo aconteceria com o `up.sh`, o `down.sh` e o hook na máquina de qualquer pessoa com essa configuração.
- **Mudança no harness.** `.gitattributes` com `* text=auto eol=lf` e `eol=lf` explícito para `*.sh` e `.githooks/*`: o checkout passa a trazer LF independente do `core.autocrlf` de quem clona. O `docs/ambiente.md` registra o sintoma e como renormalizar um clone antigo.
- **Commit:** `0673292` (fix(harness): .gitattributes forca LF nos scripts e no codigo).

## 2. A primeira rodada dos gates sujou o `git status` e travaria o kit

- **O que aconteceu.** Ao rodar o comando de gates pela primeira vez, o agente fez o orquestrador gravar os relatórios do ESLint e do Vitest e os logs em `.balcao/gates/`. A pasta apareceu como `?? .balcao/` no `git status`. O kit-gates se recusa a rodar com pendências, e o hook rodaria os gates antes de cada commit, então qualquer agente que rodasse os gates uma vez deixaria a árvore suja e o kit bloqueado, além do risco de versionar logs com `git add .`.
- **Mudança no harness.** `.balcao/` entrou no `.gitignore`, como a pasta única de estado gerado da cópia: logs dos gates e, depois, portas, pids, logs e anexos do `up.sh`. Com isso, rodar os gates e subir o ambiente nunca suja a árvore.
- **Commit:** `789e8f4` (feat(gates): G1 a G13 num comando, uma linha por violacao), que introduziu os gates já com a pasta ignorada.

## 3. Agente em sessão nova rodou a caixa-preta contra a API errada

- **O que aconteceu.** Para validar o `AGENTS.md`, um subagente do Claude Code começou do zero, num clone limpo, com a tarefa de criar uma rota e provar que nada quebrou. A tabela do `AGENTS.md` dizia `cd blackbox && npm ci && API_URL=<API da cópia> npm test`. O agente montou o comando com `$API_URL` passando por PowerShell, WSL e bash, e a variável chegou vazia. A suíte de `blackbox/` tem o padrão `process.env.API_URL || 'http://localhost:4000'` e caiu nele: 289 s de `Connect Timeout Error (attempted address: localhost:4000)`. O `| tail` no fim do comando ainda escondeu o código de saída. Numa máquina com outra cópia ou o Balcão antigo na 4000, a suíte teria passado contra a API errada, dando uma prova falsa. O mesmo agente também teve de ler o `scripts/up.sh` para descobrir que a API não recarrega o código: a rota nova só apareceu depois de rodar a subida de novo.
- **Mudança no harness.** Novo `scripts/blackbox.sh`: lê o `API_URL` de `.balcao/copia.env`, recusa rodar se a cópia nunca subiu ou se a API dela não responde em `/api/health`, instala as dependências da suíte pelo lockfile e roda a suíte com o endereço certo. A suíte de `blackbox/` não mudou, porque é o contrato do repositório base. O `AGENTS.md` passou a citar o script, proíbe `npm test` direto em `blackbox/` e avisa que API e worker não recarregam código. O `docs/ambiente.md` e o README foram atualizados, e a regra deste registro foi corrigida: o agente notou que ela pedia o hash no mesmo commit da mudança, o que é impossível.
- **Commit:** `2f445e5` (fix(harness): scripts/blackbox.sh roda a caixa-preta contra a API da propria copia).
