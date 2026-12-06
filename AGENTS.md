# AGENTS.md

Porta de entrada dos agentes no Balcão (central de chamados: API Express + Prisma + Postgres, worker de triagem e front React + Vite). Este arquivo é um índice; o detalhe está em `docs/`. Escreva em português.

## Comandos (na raiz da cópia)

| Para | Comando |
|---|---|
| Subir esta cópia: deps, banco, migrations, seed, API, worker e front | `./scripts/up.sh` |
| Derrubar só o que a subida desta cópia iniciou | `./scripts/down.sh` (`--purge` apaga banco e anexos) |
| Rodar todos os gates (G1 a G13); sai com 1 se algum falhar | `./scripts/gates.sh` |
| Rodar só algumas regras | `./scripts/gates.sh G4 G6` |
| Testes unitários da API, sem banco | `cd api && npm test` |
| Suíte caixa-preta contra a API desta cópia (com ela no ar) | `./scripts/blackbox.sh` |
| Conferir se os gates barram violações plantadas (git status limpo) | `bash kit-gates/verificar.sh . ./scripts/gates.sh` |

- O `scripts/up.sh` imprime a API, o front, o banco e a pasta de anexos da cópia e grava tudo em `.balcao/copia.env`. Logs em `.balcao/logs/`.
- Rodar o `scripts/up.sh` de novo é seguro e não duplica a seed. API e worker não recarregam código: depois de mudar `api/src/`, rode-o de novo (o front recarrega sozinho).
- Não rode `npm test` direto em `blackbox/`: sem `API_URL` a suíte testa `localhost:4000`, que não é a sua cópia. Use `./scripts/blackbox.sh`.
- Trabalho paralelo: `git worktree add ../<nome>` (`<nome>` é a pasta da nova cópia) e, dentro dela, `./scripts/up.sh`. Cada cópia tem portas, banco, anexos e worker próprios. Não fixe porta nem mate processo por porta: use o `scripts/down.sh`.
- Não rode `npm install` só para instalar: o `scripts/up.sh` usa `npm ci`, que respeita os lockfiles. `npm install <pacote>` só para mudar dependência de propósito.
- O hook `.githooks/pre-commit` (o `scripts/up.sh` ativa) roda os gates; o commit só passa com tudo verde. Não use `--no-verify`.

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Regras de camada (os gates barram)

- `api/src/http/` só fala com serviços: nada de `@prisma/client` nem de `api/src/repositories/` (G4). Os serviços chegam montados de `api/src/container.ts`.
- `api/src/services/` não conhece `express`, `multer` nem `api/src/http/`, nem por import de tipo (G6). Erro de regra é `DomainError` (`api/src/domain/errors.ts`); o http traduz para status.
- `process.env` só em `api/src/config/` e `import.meta.env` só em `web/src/config/` (G5); endereço, porta e pasta também vêm de lá (G11).
- Prisma só em `api/src/repositories/` (G12); o pacote `openai` só em `api/src/integrations/` (G7).
- `web/` não importa nada de `api/` (G8); nenhum import circular (G9); nenhum arquivo, export ou dependência sem uso (G10).
- Sem `any` explícito e sem variável ou import sem uso (G2); sem supressão (`eslint-disable`, `@ts-ignore`, ...) e sem tirar arquivo das ferramentas (G13). Corrija a violação, não a esconda.
- A API HTTP é contrato: rotas, corpos, status e códigos de erro não mudam. A IA fica em modo fake por padrão.

## Onde está o detalhe

| Assunto | Arquivo |
|---|---|
| Subida, isolamento das cópias, estado em `.balcao/`, problemas comuns | `docs/ambiente.md` |
| Cada gate: regra, ferramenta, saída, regras próprias e seus exemplos | `docs/gates.md` |
| Camadas da API e do front, onde colocar rota, serviço, repositório | `docs/arquitetura.md` |
| Erros de agentes e a mudança no harness que impede a repetição | `docs/incidentes.md` |
| Visão para humanos e decisões do harness | `README.md` |
