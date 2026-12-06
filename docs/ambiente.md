# Ambiente: subir, derrubar e isolar cópias

Resumo no [AGENTS.md](../AGENTS.md). Este arquivo explica o que os scripts fazem e como resolver os problemas mais comuns.

## Comandos

| Comando | O que faz |
|---|---|
| `./scripts/up.sh` (ou `npm run up`) | Sobe a cópia inteira a partir de um clone limpo. Pode rodar de novo sem derrubar antes. |
| `./scripts/down.sh` (ou `npm run down`) | Para API, worker e front desta cópia e remove o container do Postgres dela. O volume com os dados e os anexos ficam. |
| `./scripts/down.sh --purge` | Faz o mesmo e também apaga o volume do banco, os anexos e o estado da cópia (`.balcao/`). |

Requisitos: Linux ou macOS (no Windows, use o WSL), Docker com `docker compose` v2, Git e Node.js LTS (22 ou mais). Nada mais precisa estar instalado.

## O que o `up.sh` faz, em ordem

1. Confere `docker`, `node`, `npm` e `git` e se o daemon do Docker responde.
2. Ativa o hook: `git config core.hooksPath .githooks`. A configuração vale para o clone e para todas as worktrees dele.
3. Para os processos que esta cópia tinha iniciado (é isso que deixa a subida repetida segura).
4. Roda `npm ci` na raiz, em `api/` e em `web/`, só quando o `package-lock.json` mudou desde a última vez (o hash fica em `node_modules/.balcao-lock-sha`). O `npm ci` respeita o lockfile e não o reescreve.
5. Sobe o Postgres da cópia (`docker compose -p <projeto> up -d --wait db`). Se o container já está no ar, reaproveita a porta.
6. Escolhe as portas da API e do front: as da subida anterior, se continuarem livres.
7. Grava o estado em `.balcao/copia.env` (`API_URL`, `WEB_URL`, `DATABASE_URL`, `UPLOAD_DIR`, portas e projeto).
8. Atualiza só as chaves da cópia no `api/.env` (criado a partir do `api/.env.example` se não existir): `DATABASE_URL`, `DATABASE_URL_TEST`, `PORT`, `UPLOAD_DIR` e `WEB_ORIGIN`. As outras chaves (`AI_MODE`, `JWT_SECRET`, ...) ficam como estão. Grava `web/.env.local` com `VITE_API_URL` e `WEB_PORT`.
9. Gera o client do Prisma, roda as migrations no banco `balcao` e no `balcao_test` (criado se faltar) e roda a seed.
10. Sobe API, worker e front em segundo plano, cada um no seu grupo de processos, com logs em `.balcao/logs/`.
11. Espera `GET /api/health` e o front responderem e o worker anunciar que está rodando. Se algo não subir, mostra o fim do log e sai com erro.
12. Imprime o resumo da cópia:

```
Balcão no ar (cópia balcao-copia-a-123456)
  API:     http://localhost:4123   (saúde: http://localhost:4123/api/health)
  Front:   http://localhost:5223
  Banco:   postgresql://balcao:balcao@127.0.0.1:55423/balcao   (container do projeto balcao-copia-a-123456)
  Anexos:  /caminho/da/copia/.balcao/uploads
  Worker:  rodando (log em .balcao/logs/worker.log)
  Logs:    .balcao/logs/   Estado: .balcao/copia.env
  Contas:  cliente@balcao.dev / Cliente@123, agente@balcao.dev / Agente@123, admin@balcao.dev / Admin@123
  Derrubar esta cópia: ./scripts/down.sh
```

## Como as cópias ficam isoladas

A identidade da cópia sai do caminho absoluto da pasta (`scripts/lib/copia.sh`): o nome da pasta mais o `cksum` do caminho viram o nome do projeto Compose (`balcao-<pasta>-<6 dígitos>`) e um deslocamento de 0 a 99 para as portas.

| Recurso | Como fica separado |
|---|---|
| Banco | Cada cópia tem o seu container de Postgres e o seu volume (projeto Compose próprio), ouvindo em `127.0.0.1`. |
| Portas | Preferidas: API `4100 + desloc.`, front `5200 + desloc.`, banco `55400 + desloc.`. Se a preferida estiver ocupada (em IPv4 ou IPv6), o script pega a próxima livre. |
| Anexos | `.balcao/uploads/` dentro da cópia, passado à API por `UPLOAD_DIR`. |
| Worker | Um por cópia, lendo o banco da cópia. |
| Front ↔ API | O front lê `VITE_API_URL` de `web/.env.local`; a API aceita CORS só de `WEB_ORIGIN`, o endereço do front da mesma cópia. |
| Processos | O `down.sh` mata só os grupos de processos cujo comando contém o caminho da cópia. Nunca mata por porta. |

Para trabalhar em paralelo: `git worktree add ../<nome>`, `cd ../<nome>` e `./scripts/up.sh`. Os arquivos ignorados pelo Git (`.env`, `node_modules`, `.balcao/`) não passam para a worktree nova; o `up.sh` cria tudo de novo.

## Testes

- Unitários da API (sem banco): `cd api && npm test`. Também rodam no gate G3.
- Caixa-preta, com a cópia no ar: `./scripts/blackbox.sh`. O script lê o `API_URL` de `.balcao/copia.env`, confere se a API responde, instala as dependências de `blackbox/` pelo lockfile e roda a suíte (argumentos extras vão para o Vitest). Não rode `npm test` direto em `blackbox/`: sem `API_URL`, a suíte usa `http://localhost:4000`, que não é a API desta cópia (incidente 3 em `docs/incidentes.md`).
- API e worker sobem com `tsx` sem modo watch: depois de mudar `api/src/`, rode `./scripts/up.sh` de novo para reiniciá-los. O front (Vite) recarrega sozinho.
- Integração: `cd api && npm run test:integration`. O `up.sh` já criou e migrou o `balcao_test` desta cópia, e a URL dele está em `DATABASE_URL_TEST` no `api/.env`.

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| `ERRO: o Docker não está respondendo` | Suba o Docker (no WSL, o Docker Desktop com a integração do WSL ligada) e rode o `up.sh` de novo. |
| `ERRO: ... falhou` com um log | O `up.sh` mostra o fim do log; o log inteiro está em `.balcao/logs/`. |
| Chamado parado em "Em triagem" | Veja `.balcao/logs/worker.log`. Rodar o `up.sh` de novo reinicia o worker. |
| Erro de CORS no navegador | Abra o front pelo endereço que o `up.sh` informou (`localhost`), não por `127.0.0.1`. |
| Quero começar do zero | `./scripts/down.sh --purge` e `./scripts/up.sh`. |
| `$'\r': command not found` | O checkout veio com CRLF. O `.gitattributes` força LF; num clone antigo, rode `git add --renormalize . && git checkout -- .`. |
