# Gates

Um comando roda todas as verificações, em paralelo, sem parar na primeira falha:

```bash
./scripts/gates.sh            # todas as regras (ou npm run gates)
./scripts/gates.sh G4 G6      # só as regras pedidas
```

A saída traz uma tabela com cada regra (`ok` ou `FALHOU`) e termina com a lista de violações, uma linha por violação, no formato `<ID> <arquivo> (l.<linha>) <detalhe>`:

```
Violações (3):
G4 api/src/http/routes/sobra.ts (l.1) import '../../repositories/prisma': http não fala com repositories; use um serviço
G10 api/src/http/routes/sobra.ts arquivo sem uso
G10 web/package.json is-odd: dependência declarada sem uso
```

O comando sai com 0 quando não há violação, 1 quando há alguma e 2 quando recebe um ID de regra que não existe. Os logs completos de cada ferramenta ficam em `.balcao/gates/`. Se faltar ferramenta (dependências não instaladas), a lista traz uma violação pedindo `./scripts/up.sh`.

O hook `.githooks/pre-commit` roda `./scripts/gates.sh G1 G2 ... G13` e bloqueia o commit se qualquer regra falhar. O `up.sh` ativa o hook (`git config core.hooksPath .githooks`).

## Regras e ferramentas

| ID | Regra | Ferramenta |
|---|---|---|
| G1 | Zero erro de tipo em `api/` e `web/`. | `tsc --noEmit` com o `tsconfig.json` de cada pacote |
| G2 | Lint sem erro e sem warning em `api/` e `web/`: variável e import sem uso, `any` explícito, `@ts-*` proibidos. | ESLint 10 + typescript-eslint (`eslint.config.mjs`), `--max-warnings 0` |
| G3 | Os testes unitários da API (`api/src/**/*.test.ts`) rodam e passam. | Vitest (`api/vitest.config.mts`) |
| G4 | Nada em `api/src/http/` importa `@prisma/client` (ou outro `@prisma/*`) nem módulo de `api/src/repositories/`. | `scripts/gates/arquitetura.mjs` |
| G5 | `process.env` só em `api/src/config/`; `import.meta.env` só em `web/src/config/`. | `scripts/gates/arquitetura.mjs` |
| G6 | Nada em `api/src/services/` importa `express`, `multer` ou `api/src/http/`, inclusive só tipo. | `scripts/gates/arquitetura.mjs` |
| G7 | O pacote `openai` só é importado em `api/src/integrations/`. | `scripts/gates/arquitetura.mjs` |
| G8 | Nada em `web/` importa arquivo de `api/`, inclusive só tipo. | `scripts/gates/arquitetura.mjs` |
| G9 | Nenhum import circular em `api/src/` nem em `web/src/`, contando os imports só de tipo. | `scripts/gates/arquitetura.mjs` (grafo de imports + Tarjan) |
| G10 | Nenhum arquivo, export (inclusive tipo) ou dependência sem uso em `api/` e `web/`. | knip (`api/knip.json`, `web/knip.json`) |
| G11 | Regra própria: nenhum endereço fixo (host, porta, `/tmp`) fora de `config/`. | `scripts/gates/arquitetura.mjs` |
| G12 | Regra própria: `@prisma/*` só em `api/src/repositories/`. | `scripts/gates/arquitetura.mjs` |
| G13 | Regra própria: nenhuma supressão e nenhum arquivo tirado das ferramentas. | `scripts/gates/arquitetura.mjs` |

### Por que um verificador próprio para G4 a G9

As regras de import precisam enxergar os imports só de tipo (G6, G8, G9), e ferramentas como o dependency-cruiser e o eslint-plugin-import tratam esse caso de jeitos diferentes, dependendo da versão e da opção. O `scripts/gates/arquitetura.mjs` usa a API de AST do próprio TypeScript e reconhece todas as formas de depender de um módulo: `import`, `import type`, `import { type X }`, `export ... from`, `require()`, `import()`, `import('x').T` em posição de tipo, `/// <reference>` e `declare module`. Para a G5 ele também pega `process['env']`, desestruturação (`const { PORT } = process.env`), `import { env } from 'node:process'` e `import.meta.env` desestruturado.

### Por que nada fica de fora

- O ESLint roda com `noInlineConfig: true`: um comentário `eslint-disable` não desliga nada, e `reportUnusedDisableDirectives` o transforma em erro.
- Os `tsconfig.json` incluem `src` inteiro, sem `exclude`. O knip analisa `src` (e, na API, `prisma` e `test`) sem `ignore`.
- A G13 confere as próprias configurações: acusa `exclude` nos `tsconfig.json`, chaves de exclusão no `knip.json`, `exclude:` na configuração do Vitest e `ignores` ou regra desligada (`"off"`, `0`) no `eslint.config.mjs`.

## Regras próprias

### G11: nenhum endereço fixo fora de `config/`

**Motivação.** Era a trava que impedia duas cópias de rodar juntas: porta 4000 e origem `http://localhost:5173` fixas na API, `http://localhost:4000` fixo no front e anexos em `/tmp/balcao/uploads`, a mesma pasta para todas as cópias. Agora todo endereço vem de `api/src/config/` ou `web/src/config/`, que o `up.sh` preenche por cópia. Sem a regra, o próximo agente que escrever um link ou uma pasta "só para testar" quebra o isolamento sem nenhum teste perceber.

**O que acusa**, em `api/src/` e `web/src/` fora de `config/`: texto com `localhost`, `127.0.0.1`, `0.0.0.0` ou `[::1]`, URL com porta explícita, caminho em `/tmp` e `.listen(<número>)`.

### G12: Prisma só em `api/src/repositories/`

**Motivação.** A G4 só protege `http/`. No legado, o worker de triagem criava o próprio `PrismaClient` e consultava o banco direto, fora de qualquer repository. A regra fecha a camada: serviço, worker e integração recebem um repository e trabalham com os tipos de `api/src/domain/`, o que mantém os serviços testáveis com repositories falsos.

**O que acusa**: qualquer import de `@prisma/*` (inclusive só tipo) em `api/src/` fora de `api/src/repositories/`.

### G13: nenhuma supressão, nenhum arquivo fora das ferramentas

**Motivação.** O `CLAUDE.md` antigo mandava usar `any` "para não travar a entrega". O caminho mais curto para um agente pressionado por um gate vermelho é esconder a violação: um `@ts-ignore`, um `eslint-disable`, um `exclude` no `tsconfig.json`. A regra torna isso uma violação por si só.

**O que acusa**: em `api/src/` e `web/src/`, os comentários `eslint-disable`, `eslint-enable`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck` e as tags de exceção do knip; nas configurações, as exclusões listadas acima.

### Exemplos de violação versionados

Ficam em `kit-gates/violacoes/`, no mesmo formato do kit (um `manifesto` e o arquivo `.modelo` que é plantado):

| Exemplo | Regra | Arquivo plantado |
|---|---|---|
| `G11-a-endereco-fixo-na-api` | G11 | `api/src/services/link-do-front.ts` |
| `G11-b-pasta-fixa-no-worker` | G11 | `api/src/jobs/pasta-relatorios.ts` |
| `G11-c-api-fixa-no-front` | G11 | `web/src/api/endereco-fixo.ts` |
| `G12-a-prisma-no-worker` | G12 | `api/src/jobs/limpeza-triagem.ts` |
| `G12-b-tipo-prisma-no-servico` | G12 | `api/src/services/resumo-usuario.ts` |
| `G13-a-supressao-ts-ignore` | G13 | `api/src/services/total-formatado.ts` |
| `G13-b-eslint-disable-no-front` | G13 | `web/src/utils/valor-livre.ts` |

Para aplicar, com o `git status` limpo e as dependências instaladas (`./scripts/up.sh`):

```bash
bash kit-gates/verificar.sh . ./scripts/gates.sh G11
bash kit-gates/verificar.sh . ./scripts/gates.sh G12
bash kit-gates/verificar.sh . ./scripts/gates.sh G13
```

O kit planta cada exemplo, roda os gates, confere a linha com o ID e o arquivo e desfaz. Para ver à mão:

```bash
cp kit-gates/violacoes/G12-a-prisma-no-worker/arquivos/api/src/jobs/limpeza-triagem.ts.modelo api/src/jobs/limpeza-triagem.ts
./scripts/gates.sh            # falha com "G12 api/src/jobs/limpeza-triagem.ts ..."
rm api/src/jobs/limpeza-triagem.ts
```

## Kit de teste dos gates

`bash kit-gates/verificar.sh . ./scripts/gates.sh` planta as violações de G1 a G13, uma de cada vez, e confere se cada uma é barrada (detalhes em `kit-gates/README.md`). Rode de novo sempre que mexer na configuração de uma ferramenta de gate: uma opção errada pode desligar uma regra sem aviso.
