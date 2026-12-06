# Balcão

Central de chamados. Clientes abrem chamados, uma IA faz a triagem (categoria e prioridade) em segundo plano, atendentes assumem, respondem e resolvem, e o admin acompanha as estatísticas.

- `api/`: API em Express + Prisma + Postgres e o worker de triagem (processo separado).
- `web/`: front em React + Vite.
- `blackbox/`: testes caixa-preta da API (o contrato HTTP).
- `scripts/`: subida, derrubada e gates. `kit-gates/`: kit que testa os gates.

Este repositório recebeu um harness para que agentes trabalhem nele sozinhos e em paralelo: um comando sobe tudo, cada worktree tem o seu ambiente, os gates barram desvios de arquitetura e o `AGENTS.md` é a porta de entrada dos agentes.

## Como rodar

### Pré-requisitos

- Linux ou macOS (no Windows, use o WSL).
- Docker com `docker compose` v2, Git e Node.js LTS (22 ou mais).

Nada mais: o Postgres roda em container e as ferramentas de gate são devDependencies instaladas pelo próprio comando de subida.

### Comandos

Na raiz da cópia (clone ou worktree):

| Para | Comando |
|---|---|
| Subir tudo: dependências, Postgres, migrations, seed, API, worker e front | `./scripts/up.sh` |
| Derrubar o que a subida desta cópia iniciou | `./scripts/down.sh` |
| Derrubar e apagar banco, anexos e estado da cópia | `./scripts/down.sh --purge` |
| Rodar os gates (G1 a G13) | `./scripts/gates.sh` |
| Rodar a suíte caixa-preta contra a API desta cópia | `./scripts/blackbox.sh` |

Também existem os atalhos `npm run up`, `npm run down` e `npm run gates`. A subida pode rodar de novo sem derrubar antes: ela reinicia API, worker e front, mantém portas, banco e anexos e não duplica a seed.

### O que a subida informa

No fim, o `up.sh` imprime os endereços e os recursos daquela cópia:

```
Balcão no ar (cópia balcao-copia-a-123456)
  API:     http://localhost:4123   (saúde: http://localhost:4123/api/health)
  Front:   http://localhost:5223
  Banco:   postgresql://balcao:balcao@127.0.0.1:55423/balcao   (container do projeto balcao-copia-a-123456)
  Anexos:  /caminho/da/copia-a/.balcao/uploads
  Worker:  rodando (log em .balcao/logs/worker.log)
  Logs:    .balcao/logs/   Estado: .balcao/copia.env
  Contas:  cliente@balcao.dev / Cliente@123, agente@balcao.dev / Agente@123, admin@balcao.dev / Admin@123
  Derrubar esta cópia: ./scripts/down.sh
```

Os mesmos valores ficam em `.balcao/copia.env`. As portas variam por cópia.

### Duas cópias ao mesmo tempo

```bash
cd copia-a && ./scripts/up.sh
git worktree add ../copia-b && cd ../copia-b && ./scripts/up.sh
```

Cada cópia sobe com as suas portas, o seu Postgres, a sua pasta de anexos e o seu worker, e o front de cada uma conversa com a API da mesma cópia. Derrubar uma não afeta a outra.

### Testes

- Unitários da API: `cd api && npm test` (sem banco).
- Caixa-preta, com a cópia no ar: `./scripts/blackbox.sh` (usa o `API_URL` da cópia, gravado em `.balcao/copia.env`). Equivale a `cd blackbox && npm ci && API_URL=<API informada pelo up.sh> npm test`.
- Integração: `cd api && npm run test:integration` (o `up.sh` já cria e migra o `balcao_test` da cópia).

A IA roda em modo fake por padrão (`AI_MODE=fake` no `api/.env`), sem chave. Para usar a OpenAI, coloque `AI_MODE=openai` e preencha `OPENAI_API_KEY`.

Mais detalhes, inclusive problemas comuns, em [docs/ambiente.md](docs/ambiente.md).

## Contas da seed

| Papel | E-mail | Senha |
|---|---|---|
| admin | `admin@balcao.dev` | `Admin@123` |
| atendente | `agente@balcao.dev` | `Agente@123` |
| cliente | `cliente@balcao.dev` | `Cliente@123` |

## Gates

`./scripts/gates.sh` roda todas as verificações em paralelo, sem parar na primeira falha, e termina com uma linha por violação no formato `<ID> <arquivo> (l.<linha>) <detalhe>` (para dependência sem uso, o nome da dependência). Sai com código diferente de zero se qualquer regra falhar. `./scripts/gates.sh G4 G6` roda só as regras pedidas. O hook `.githooks/pre-commit`, que o `up.sh` ativa, roda os gates (inclusive G1, tipos, e G2, lint) e bloqueia o commit quando falham.

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/`. | `tsc --noEmit` (TypeScript 5.9) em cada pacote |
| G2 | Lint sem erro e sem warning em `api/` e `web/`, incluindo variável ou import sem uso e `any` explícito. | ESLint 10 + typescript-eslint, `--max-warnings 0` |
| G3 | Os testes unitários da API (`api/src/**/*.test.ts`) passam. | Vitest |
| G4 | `api/src/http/` não importa `@prisma/client` nem `api/src/repositories/`. | `scripts/gates/arquitetura.mjs` (AST do TypeScript) |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/`. | `scripts/gates/arquitetura.mjs` |
| G6 | `api/src/services/` não importa `express`, `multer` nem `api/src/http/`, inclusive só tipo. | `scripts/gates/arquitetura.mjs` |
| G7 | O pacote `openai` só é importado em `api/src/integrations/`. | `scripts/gates/arquitetura.mjs` |
| G8 | `web/` não importa arquivos de `api/`, inclusive só tipo. | `scripts/gates/arquitetura.mjs` |
| G9 | Nenhum import circular em `api/src/` nem em `web/src/`. | `scripts/gates/arquitetura.mjs` (grafo + Tarjan) |
| G10 | Nenhum arquivo, export (inclusive de tipo) ou dependência sem uso em `api/` e `web/`. | knip |
| **G11** | **Própria.** Nenhum endereço fixo (`localhost`, `127.0.0.1`, URL com porta, `/tmp`, `.listen(<número>)`) em `api/src/` e `web/src/` fora de `config/`. | `scripts/gates/arquitetura.mjs` |
| **G12** | **Própria.** `@prisma/*` só em `api/src/repositories/` (nem worker, nem serviço, nem só tipo). | `scripts/gates/arquitetura.mjs` |
| **G13** | **Própria.** Nenhum comentário de supressão em `api/src/` e `web/src/` e nenhum arquivo tirado das ferramentas (`exclude`, `ignore`, regra desligada). | `scripts/gates/arquitetura.mjs` |

Motivação das regras próprias, em resumo (completa em [docs/gates.md](docs/gates.md)):

- **G11**: endereço fixo era o que impedia duas cópias de rodar juntas (porta 4000, origem 5173, `http://localhost:4000` no front, anexos em `/tmp/balcao/uploads`). A regra impede que volte.
- **G12**: a G4 só protege `http/`; no legado, o worker de triagem criava o próprio `PrismaClient`. Com a regra, só os repositories conhecem o banco, e serviço, worker e integração continuam testáveis com repositories falsos.
- **G13**: o `CLAUDE.md` antigo mandava usar `any` "para não travar". Esconder a violação é o atalho natural de um agente diante de um gate vermelho; a regra faz do atalho uma violação.

### Como aplicar os exemplos de violação das regras próprias

Os exemplos estão versionados em `kit-gates/violacoes/` (`G11-a`, `G11-b`, `G11-c`, `G12-a`, `G12-b`, `G13-a`, `G13-b`), no formato do kit. Com o `git status` limpo e a cópia já subida uma vez:

```bash
bash kit-gates/verificar.sh . ./scripts/gates.sh G11
bash kit-gates/verificar.sh . ./scripts/gates.sh G12
bash kit-gates/verificar.sh . ./scripts/gates.sh G13
```

O kit planta cada exemplo, roda os gates, mostra `barrada` quando a lista final traz o ID e o arquivo, e desfaz tudo. Para aplicar um exemplo à mão, copie o `.modelo` para o caminho dele e rode os gates:

```bash
cp kit-gates/violacoes/G11-a-endereco-fixo-na-api/arquivos/api/src/services/link-do-front.ts.modelo api/src/services/link-do-front.ts
./scripts/gates.sh     # falha: G11 api/src/services/link-do-front.ts (l.2) ...
rm api/src/services/link-do-front.ts
```

Sem a regra, o kit inteiro: `bash kit-gates/verificar.sh . ./scripts/gates.sh` (G1 a G13).

## Decisões

### Como as cópias foram isoladas

- **Identidade da cópia pelo caminho.** `scripts/lib/copia.sh` deriva do caminho absoluto da pasta o nome do projeto Compose (`balcao-<pasta>-<6 dígitos>`) e um deslocamento de 0 a 99 para as portas preferidas. Duas worktrees sempre têm caminhos diferentes, então nunca dividem projeto nem, em geral, porta preferida.
- **Um Postgres por cópia.** Cada cópia tem o seu container e o seu volume (projeto Compose próprio), publicado só em `127.0.0.1` numa porta livre. Escolhi container próprio em vez de outra base no mesmo Postgres porque derrubar uma cópia fica trivial (`compose down` do projeto dela) e nenhuma cópia depende de outra estar no ar.
- **Portas livres e estáveis.** O `up.sh` testa a porta preferida (API `4100+d`, front `5200+d`, banco `55400+d`) em IPv4 e IPv6 e pega a próxima livre se estiver ocupada. As portas escolhidas ficam em `.balcao/copia.env` e são reaproveitadas na subida seguinte.
- **Configuração por cópia, gerada.** O `up.sh` grava no `api/.env` só as chaves da cópia (`DATABASE_URL`, `DATABASE_URL_TEST`, `PORT`, `UPLOAD_DIR`, `WEB_ORIGIN`) e no `web/.env.local` o `VITE_API_URL` e a `WEB_PORT`. O front fala com a API da própria cópia e a API aceita CORS só do front dela.
- **Anexos e logs dentro da cópia**, em `.balcao/uploads/` e `.balcao/logs/` (ignorados pelo Git), no lugar de `/tmp/balcao/uploads`, que era compartilhado.
- **Derrubada sem efeito colateral.** API, worker e front sobem em grupos de processos próprios (`set -m`). O `down.sh` mata só os grupos cujo comando contém o caminho da cópia e remove só o container do projeto dela. Nada é morto por porta.
- **Seed idempotente.** As contas são criadas com `upsert` (senha e papel restaurados a cada subida) e os chamados de exemplo só são criados se ainda não existem, então subir de novo não duplica nada.
- **Dependências pelo lockfile.** O `up.sh` usa `npm ci`, que respeita os `package-lock.json` sem reescrevê-los, e só reinstala quando o lockfile muda.

### Como as violações que já existiam foram corrigidas

As regras vieram primeiro: com os gates escritos, o código legado acendeu dezenas de violações, e a correção foi guiada pela saída deles, sem supressão e sem exclusão. O contrato HTTP foi conferido com a suíte caixa-preta do repositório base (51 de 51) contra duas cópias.

- **G4 e G12 (Prisma fora dos repositories).** As rotas de saúde e de estatísticas e o worker usavam o Prisma direto. Criei repositories para o que faltava (`health`, `stats`, `triage`) e serviços para as rotas que não tinham (`health`, `stats`, `suggestion`, `triage`). Os repositories devolvem tipos de `api/src/domain/`, não tipos gerados pelo Prisma.
- **G6 (serviços conhecendo HTTP).** Os serviços lançavam `HttpError` com status. Agora lançam `DomainError` com um código de domínio (`api/src/domain/errors.ts`), e `api/src/http/errors.ts` traduz o código para o mesmo status e o mesmo corpo de antes. O upload deixou de receber o `Request` do Express: a rota entrega ao serviço um `UploadedFile` do domínio.
- **Composição explícita.** `api/src/container.ts` é o único lugar que liga repositories, integrações e serviços. As rotas viraram fábricas que recebem os serviços, e `createApp(services)` monta o app.
- **G5 e G11 (ambiente e endereços).** Toda leitura de `process.env` foi para `api/src/config/env.ts` (validada com zod, com os mesmos padrões de antes) e a de `import.meta.env` para `web/src/config/index.ts`. A origem do CORS, a porta e a pasta de anexos passaram a vir da configuração.
- **G8 (front importando a API).** O front importava tipos de `api/`. Ele passou a declarar os próprios tipos em `web/src/api/`.
- **G9 (ciclo).** `ticket-service` e `notification-service` se importavam mutuamente; a formatação da referência do chamado foi para `domain/`.
- **G2 (`any` e sobras).** Os `any` viraram tipos reais ou `unknown` com estreitamento (`errorMessage()` no front). Variáveis, parâmetros e imports sem uso saíram.
- **G10 (código morto).** Saíram `api/src/utils/legacy-sla.ts`, `formatCurrency`, exports sem uso e as dependências `lodash` e `axios`, que não eram usadas.
- **Testes.** Os testes unitários acompanharam a refatoração (`expectDomainError`, fakes sem `any`) e ganharam casos para o mapeamento de erros e para a triagem.

### O que mudou na documentação para agentes

- O `CLAUDE.md` antigo foi aposentado. Ele citava pastas que não existem (`controllers/`, `tests/`, `store/`), mandava rodar `npm install` antes de tudo, matar processo com `kill -9` pela porta, nunca mudar as portas 4000, 5173 e 5432, usar `any` e o axios e nunca rodar a seed duas vezes. Hoje ele só aponta para o `AGENTS.md`.
- O `AGENTS.md` (menos de 60 linhas) é um índice: comandos de subir, derrubar, gates e testes, contas da seed, regras de camada com o ID do gate que as protege e uma tabela que aponta para o detalhe. Todo comando e caminho citado existe e foi executado.
- O detalhe mora em `docs/`, lido sob demanda: [docs/ambiente.md](docs/ambiente.md) (subida e isolamento), [docs/gates.md](docs/gates.md) (cada regra e sua ferramenta), [docs/arquitetura.md](docs/arquitetura.md) (camadas e receitas: rota, serviço, erro, repositório) e [docs/incidentes.md](docs/incidentes.md).
- O `AGENTS.md` foi validado por um agente em sessão nova, num clone limpo, com uma tarefa real. O que ele errou ou teve de descobrir sozinho virou mudança no harness (`scripts/blackbox.sh`, aviso de que API e worker não recarregam código) e o incidente 3.
- As regras que antes eram pedidos no texto (não usar `any`, não acessar o banco na rota) agora são gates: a documentação diz qual gate barra cada regra, e o hook impede o commit que a viole.

## Registro de incidentes

Os erros dos agentes durante este trabalho e a mudança no harness que impede cada um de se repetir estão em [docs/incidentes.md](docs/incidentes.md).
