# Arquitetura: camadas e onde colocar cada coisa

As regras abaixo são verificadas pelos gates (`docs/gates.md`). Se um gate acusar, corrija o código; não mova arquivo para fugir da regra.

## API (`api/src/`)

```
main.ts                entrada da API: createApp(services).listen(config.port)
container.ts           raiz de composição: liga repositories, integrações e serviços
config/env.ts          único lugar que lê process.env (G5); exporta config e databaseUrl()
domain/                tipos de domínio e DomainError, sem dependência de framework
http/                  app Express, rotas (fábricas que recebem os serviços), middlewares, erros
services/              regras de negócio; recebem repositories por construtor
repositories/          acesso a dados; único lugar com @prisma/client (G12)
integrations/          cliente de IA (fake e openai); único lugar com o pacote openai (G7)
jobs/triage-worker.ts  entrada do worker de triagem (processo separado da API)
```

O fluxo de dependência é `http → services → repositories`, e todos podem usar `domain/` e `config/`. O sentido contrário é proibido.

| Camada | Pode importar | Não pode importar |
|---|---|---|
| `http/` | `services/` (tipos), `domain/`, `config/`, `express`, `multer` | `repositories/`, `@prisma/*` (G4) |
| `services/` | `domain/`, tipos dos repositories que recebe | `express`, `multer`, `http/`, nem só tipo (G6); `@prisma/*` (G12) |
| `repositories/` | `@prisma/client`, `domain/`, `config/` | `http/` |
| `integrations/` | `openai`, `domain/`, `config/` | `http/` |
| `jobs/` | `services/`, `repositories/`, `integrations/`, `config/` | `@prisma/*` direto (G12) |

### Receitas

- **Rota nova**: crie ou edite a fábrica em `api/src/http/routes/<recurso>.ts`, que recebe o serviço por parâmetro. O `api/src/http/app.ts` registra a rota e declara o serviço em `AppServices`.
- **Serviço novo**: classe em `api/src/services/`, com os repositories no construtor. Instancie em `api/src/container.ts` e adicione ao `AppServices`. Teste unitário ao lado (`*.test.ts`), com repositories falsos.
- **Erro de regra de negócio**: `throw new DomainError('not_found', 'Chamado não encontrado')`. O `api/src/http/errors.ts` traduz o código para o status (`validation_error` 422, `forbidden` 403, `not_found` 404, `invalid_transition` 409, `file_too_large` 413, `unsupported_type` 415). Código novo de erro precisa entrar no `STATUS_BY_DOMAIN_CODE`.
- **Consulta nova ao banco**: método num repository de `api/src/repositories/`, devolvendo tipos de `domain/` e não tipos do Prisma.
- **Variável de ambiente nova**: leia em `api/src/config/env.ts`, exponha em `config` e documente no `api/.env.example`.
- **Usuário logado na rota**: use `asyncHandler` e `AuthedRequest` de `api/src/http/errors.ts`; o `req.user` vem do `requireAuth`.

## Front (`web/src/`)

```
main.tsx       entrada do front (rotas)
config/        único lugar que lê import.meta.env (G5); exporta API_URL
api/           cliente HTTP (fetch) e funções por recurso, com os tipos do próprio front
pages/         telas
components/    componentes compartilhados
utils/         formatação e mensagens de erro
```

- O front não importa nada de `api/`, nem tipos (G8). Os tipos das respostas ficam em `web/src/api/`.
- O endereço da API vem de `web/src/config/index.ts`, que lê `VITE_API_URL` (o `up.sh` grava em `web/.env.local`).
- Erro desconhecido no `catch`: `errorMessage(err)` de `web/src/utils/errors.ts`, em vez de `any`.

## O contrato

A API HTTP (rotas, corpos, status e códigos de erro) não muda. A suíte de `blackbox/` é o contrato: rode-a contra a cópia antes de dizer que terminou (comando no `docs/ambiente.md`).
