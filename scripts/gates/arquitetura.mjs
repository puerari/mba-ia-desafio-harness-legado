// Verificador de arquitetura do Balcão (G4 a G9, G11, G12 e G13).
//
// Lê cada arquivo de api/ e web/ com o parser do TypeScript e coleta TODA forma de
// depender de outro módulo: import (inclusive `import type` e `import { type X }`),
// `export ... from`, `import x = require()`, `require()`, `import()` dinâmico,
// `import('x').Tipo` em posição de tipo, `/// <reference types|path>` e
// `declare module 'x'`. Imports só de tipo contam como qualquer outro.
//
// Uso isolado: node scripts/gates/arquitetura.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const CODE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
const SKIP_DIRS = new Set(['node_modules', 'dist', '.vite', 'coverage'])
const RESOLVE_EXT = ['.ts', '.tsx', '.mts', '.cts', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.json']

const SUPPRESSION = /eslint-disable|eslint-enable|@ts-ignore|@ts-expect-error|@ts-nocheck|@knipignore|@lintignore|@public\b|@internal\b/
const FIXED_ADDRESS = [
  { re: /\blocalhost\b/i, what: 'host fixo "localhost"' },
  { re: /\b127\.0\.0\.1\b/, what: 'host fixo "127.0.0.1"' },
  { re: /\b0\.0\.0\.0\b/, what: 'host fixo "0.0.0.0"' },
  { re: /\[::1?\]/, what: 'host IPv6 fixo' },
  { re: /:\/\/[^\s/'"`]*:\d{2,5}\b/, what: 'URL com porta fixa' },
  { re: /(^|[\s'"`=:])\/tmp(\/|\b)/, what: 'caminho fixo em /tmp' },
]

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith('.')) walk(path.join(dir, entry.name), out)
    } else if (entry.isFile()) {
      out.push(path.join(dir, entry.name))
    }
  }
  return out
}

function scriptKind(file) {
  if (/\.(tsx|jsx)$/.test(file)) return ts.ScriptKind.TSX
  if (/\.(js|mjs|cjs)$/.test(file)) return ts.ScriptKind.JS
  return ts.ScriptKind.TS
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

function stringValue(node) {
  if (!node) return null
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  return null
}

function unwrap(node) {
  while (
    node &&
    (ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      (ts.isSatisfiesExpression && ts.isSatisfiesExpression(node)))
  ) {
    node = node.expression
  }
  return node
}

function propertyName(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text
  if (ts.isElementAccessExpression(node)) return stringValue(node.argumentExpression)
  return null
}

export async function checkArchitecture(ROOT) {
  const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/')
  const inside = (abs, dir) => {
    const r = path.relative(path.join(ROOT, dir), abs)
    return r !== '' && !r.startsWith('..') && !path.isAbsolute(r)
  }
  const violations = []
  const add = (id, file, detail) => violations.push({ id, file, detail })

  // Opções de resolução de cada pacote (para aliases de tsconfig "paths").
  const compilerOptions = {}
  for (const pkg of ['api', 'web']) {
    const cfgPath = path.join(ROOT, pkg, 'tsconfig.json')
    if (!fs.existsSync(cfgPath)) continue
    const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
    compilerOptions[pkg] = ts.parseJsonConfigFileContent(cfg.config || {}, ts.sys, path.dirname(cfgPath)).options
  }

  function resolveSpec(fromFile, spec) {
    const isRelative = spec === '.' || spec === '..' || spec.startsWith('./') || spec.startsWith('../') || path.isAbsolute(spec)
    if (isRelative) {
      const base = path.resolve(path.dirname(fromFile), spec)
      const candidates = [base]
      const m = base.match(/\.(m|c)?jsx?$/)
      if (m) {
        const noExt = base.slice(0, -m[0].length)
        candidates.push(...['.ts', '.tsx', '.mts', '.cts'].map((e) => noExt + e))
      }
      candidates.push(...RESOLVE_EXT.map((e) => base + e), ...RESOLVE_EXT.map((e) => path.join(base, `index${e}`)))
      const found = candidates.find(isFile)
      return { internal: found || base }
    }
    const pkg = rel(fromFile).split('/')[0]
    const options = compilerOptions[pkg]
    if (options) {
      const res = ts.resolveModuleName(spec, fromFile, options, ts.sys).resolvedModule
      if (res && !res.isExternalLibraryImport) {
        let real = res.resolvedFileName
        try {
          real = fs.realpathSync(real)
        } catch {
          // mantém o caminho resolvido
        }
        if (!rel(real).startsWith('..') && !rel(real).split('/').includes('node_modules')) return { internal: real }
      }
    }
    const clean = spec.replace(/^node:/, '')
    const parts = clean.split('/')
    const name = clean.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
    return { pkg: name, spec: clean }
  }

  function collectDeps(sf) {
    const deps = []
    const push = (spec, node, kind) => {
      if (!spec) return
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
      deps.push({ spec, kind, line: line + 1 })
    }
    for (const ref of sf.referencedFiles) deps.push({ spec: ref.fileName.startsWith('.') ? ref.fileName : `./${ref.fileName}`, kind: 'reference path', line: sf.getLineAndCharacterOfPosition(ref.pos).line + 1 })
    for (const ref of sf.typeReferenceDirectives) deps.push({ spec: ref.fileName, kind: 'reference types', line: sf.getLineAndCharacterOfPosition(ref.pos).line + 1 })

    const visit = (node) => {
      if (ts.isImportDeclaration(node)) {
        const typeOnly = node.importClause?.isTypeOnly
        push(stringValue(node.moduleSpecifier), node, typeOnly ? 'import type' : 'import')
      } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
        push(stringValue(node.moduleSpecifier), node, node.isTypeOnly ? 'export type from' : 'export from')
      } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
        push(stringValue(node.moduleReference.expression), node, 'import = require')
      } else if (ts.isCallExpression(node)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          push(stringValue(node.arguments[0]), node, 'import()')
        } else {
          const callee = unwrap(node.expression)
          const isRequire =
            (ts.isIdentifier(callee) && callee.text === 'require') ||
            (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === 'require' && callee.name.text === 'resolve') ||
            (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text === 'module' && callee.name.text === 'require')
          if (isRequire) push(stringValue(node.arguments[0]), node, 'require')
        }
      } else if (ts.isImportTypeNode(node)) {
        const arg = node.argument
        if (ts.isLiteralTypeNode(arg)) push(stringValue(arg.literal), node, "import('...') em tipo")
      } else if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name)) {
        push(node.name.text, node, 'declare module')
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
    return deps
  }

  // G5: leitura de variável de ambiente (process.env / import.meta.env), em qualquer forma.
  function findEnvReads(sf) {
    const found = []
    const processAliases = new Set(['process'])
    const metaAliases = new Set()
    const isProcessModule = (spec) => spec === 'process' || spec === 'node:process'

    const isProcessRef = (n) => {
      n = unwrap(n)
      if (!n) return false
      if (ts.isIdentifier(n)) return processAliases.has(n.text)
      const name = propertyName(n)
      if (name === 'process') {
        const obj = unwrap(n.expression)
        return ts.isIdentifier(obj) && ['globalThis', 'global', 'window', 'self'].includes(obj.text)
      }
      if (ts.isCallExpression(n)) {
        const callee = unwrap(n.expression)
        return ts.isIdentifier(callee) && callee.text === 'require' && isProcessModule(stringValue(n.arguments[0]))
      }
      return false
    }
    const isImportMeta = (n) => {
      n = unwrap(n)
      if (!n) return false
      if (ts.isMetaProperty(n)) return n.keywordToken === ts.SyntaxKind.ImportKeyword && n.name.text === 'meta'
      return ts.isIdentifier(n) && metaAliases.has(n.text)
    }
    const at = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1

    // 1ª passada: apelidos (const p = process; import p from 'node:process'; const m = import.meta).
    const collectAliases = (node) => {
      if (ts.isImportDeclaration(node) && isProcessModule(stringValue(node.moduleSpecifier))) {
        const clause = node.importClause
        if (clause?.name) processAliases.add(clause.name.text)
        if (clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings)) processAliases.add(clause.namedBindings.name.text)
        if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
          for (const el of clause.namedBindings.elements) {
            const imported = (el.propertyName || el.name).text
            if (imported === 'env') found.push({ line: at(el), what: "import { env } de 'process'" })
            if (imported === 'default') processAliases.add(el.name.text)
          }
        }
      }
      if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && isProcessModule(stringValue(node.moduleReference.expression))) {
        processAliases.add(node.name.text)
      }
      if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name)) {
        if (isProcessRef(node.initializer)) processAliases.add(node.name.text)
        if (isImportMeta(node.initializer)) metaAliases.add(node.name.text)
      }
      ts.forEachChild(node, collectAliases)
    }
    collectAliases(sf)
    collectAliases(sf) // segunda volta pega apelido de apelido

    const visit = (node) => {
      if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
        if (propertyName(node) === 'env') {
          if (isProcessRef(node.expression)) found.push({ line: at(node), what: 'process.env' })
          else if (isImportMeta(node.expression)) found.push({ line: at(node), what: 'import.meta.env' })
        }
      }
      if (ts.isVariableDeclaration(node) && node.initializer && ts.isObjectBindingPattern(node.name)) {
        const fromProcess = isProcessRef(node.initializer)
        const fromMeta = isImportMeta(node.initializer)
        if (fromProcess || fromMeta) {
          for (const el of node.name.elements) {
            const key = el.propertyName ? (ts.isIdentifier(el.propertyName) || ts.isStringLiteral(el.propertyName) ? el.propertyName.text : null) : ts.isIdentifier(el.name) ? el.name.text : null
            if (key === 'env') found.push({ line: at(el), what: fromProcess ? 'process.env (desestruturado)' : 'import.meta.env (desestruturado)' })
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
    return found
  }

  // G11: literais com endereço fixo e listen(<número>).
  function findFixedAddresses(sf) {
    const found = []
    const at = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
    const visit = (node) => {
      let text = null
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text
      else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) text = node.text
      else if (ts.isTemplateExpression(node)) {
        text = node.head.text + node.templateSpans.map((s) => '${}' + s.literal.text).join('')
      }
      if (text !== null && !ts.isImportDeclaration(node.parent) && !ts.isExportDeclaration(node.parent) && !ts.isExternalModuleReference(node.parent) && !ts.isLiteralTypeNode(node.parent)) {
        for (const p of FIXED_ADDRESS) {
          if (p.re.test(text)) {
            found.push({ line: at(node), what: `${p.what} em ${JSON.stringify(text.length > 60 ? `${text.slice(0, 57)}...` : text)}` })
            break
          }
        }
      }
      if (ts.isCallExpression(node)) {
        const callee = unwrap(node.expression)
        if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'listen' && node.arguments[0] && ts.isNumericLiteral(unwrap(node.arguments[0]))) {
          found.push({ line: at(node), what: `porta fixa em listen(${node.arguments[0].getText(sf)})` })
        }
      }
      // Não desce em TemplateExpression pelos pedaços: o texto inteiro já foi visto.
      if (!ts.isTemplateExpression(node)) ts.forEachChild(node, visit)
      else node.templateSpans.forEach((s) => visit(s.expression))
    }
    visit(sf)
    return found
  }

  const files = [...walk(path.join(ROOT, 'api')), ...walk(path.join(ROOT, 'web'))]
  const codeFiles = files.filter((f) => CODE_EXT.test(f))
  const graph = new Map()

  for (const file of codeFiles) {
    const r = rel(file)
    const text = fs.readFileSync(file, 'utf8')
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file))
    const deps = collectDeps(sf)
    const edges = new Set()

    for (const d of deps) {
      const target = resolveSpec(file, d.spec)
      const how = `(l.${d.line}) ${d.kind} '${d.spec}'`
      if (target.internal) {
        const t = target.internal
        if (inside(file, 'api/src/http') && inside(t, 'api/src/repositories')) add('G4', r, `${how}: http não fala com repositories; use um serviço`)
        if (inside(file, 'api/src/services') && inside(t, 'api/src/http')) add('G6', r, `${how}: serviço não conhece a camada http`)
        if (inside(file, 'web') && inside(t, 'api')) add('G8', r, `${how}: o front não importa arquivos da API; declare o tipo em web/src`)
        if (CODE_EXT.test(t) && isFile(t)) edges.add(t)
      } else {
        const name = target.pkg
        const isPrisma = name === '@prisma/client' || name.startsWith('@prisma/') || name === '.prisma'
        if (inside(file, 'api/src/http') && isPrisma) add('G4', r, `${how}: http não fala com o banco; use um serviço`)
        if (inside(file, 'api/src') && !inside(file, 'api/src/repositories') && isPrisma) add('G12', r, `${how}: Prisma só dentro de api/src/repositories/`)
        const expressish = ['express', 'multer', 'express-serve-static-core', '@types/express', '@types/multer', '@types/express-serve-static-core']
        if (inside(file, 'api/src/services') && expressish.includes(name)) add('G6', r, `${how}: serviço não conhece express/multer; receba dados simples`)
        if (name === 'openai' && !inside(file, 'api/src/integrations')) add('G7', r, `${how}: o SDK da OpenAI só entra em api/src/integrations/`)
      }
    }
    graph.set(file, edges)

    const inApiSrc = inside(file, 'api/src')
    const inWebSrc = inside(file, 'web/src')
    const inConfig = inside(file, 'api/src/config') || inside(file, 'web/src/config')
    if ((inApiSrc || inWebSrc) && !inConfig) {
      for (const e of findEnvReads(sf)) {
        add('G5', r, `(l.${e.line}) ${e.what} fora de ${inApiSrc ? 'api/src/config/' : 'web/src/config/'}`)
      }
      for (const e of findFixedAddresses(sf)) {
        add('G11', r, `(l.${e.line}) ${e.what}: endereço vem da configuração (${inApiSrc ? 'api/src/config/' : 'web/src/config/'})`)
      }
    }
  }

  // G9: ciclos (Tarjan) dentro de api/src e de web/src, contando imports só de tipo.
  for (const scope of ['api/src', 'web/src']) {
    const nodes = [...graph.keys()].filter((f) => inside(f, scope))
    const nodeSet = new Set(nodes)
    let index = 0
    const idx = new Map()
    const low = new Map()
    const stack = []
    const onStack = new Set()
    const sccs = []
    const strong = (n) => {
      idx.set(n, index)
      low.set(n, index)
      index++
      stack.push(n)
      onStack.add(n)
      for (const m of graph.get(n) || []) {
        if (!nodeSet.has(m)) continue
        if (!idx.has(m)) {
          strong(m)
          low.set(n, Math.min(low.get(n), low.get(m)))
        } else if (onStack.has(m)) {
          low.set(n, Math.min(low.get(n), idx.get(m)))
        }
      }
      if (low.get(n) === idx.get(n)) {
        const comp = []
        let m
        do {
          m = stack.pop()
          onStack.delete(m)
          comp.push(m)
        } while (m !== n)
        if (comp.length > 1 || (graph.get(n) || new Set()).has(n)) sccs.push(comp)
      }
    }
    for (const n of nodes) if (!idx.has(n)) strong(n)
    for (const comp of sccs) {
      const names = comp.map(rel).sort()
      for (const f of names) add('G9', f, `import circular entre: ${names.join(' <-> ')}`)
    }
  }

  // G13: comentários de supressão em api/src e web/src (qualquer arquivo de texto).
  for (const file of files) {
    if (!(inside(file, 'api/src') || inside(file, 'web/src'))) continue
    const text = fs.readFileSync(file, 'utf8')
    text.split('\n').forEach((line, i) => {
      const m = line.match(SUPPRESSION)
      if (m) add('G13', rel(file), `(l.${i + 1}) supressão "${m[0]}": corrija a violação em vez de escondê-la`)
    })
  }

  // G13: configuração de ferramenta que tira arquivo da verificação.
  const readJson = (p) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'))
    } catch {
      return null
    }
  }
  for (const pkg of ['api', 'web']) {
    const tsconfig = readJson(`${pkg}/tsconfig.json`)
    if (tsconfig) {
      if (tsconfig.exclude) add('G13', `${pkg}/tsconfig.json`, '"exclude" tira arquivos do tsc (G1)')
      if (!Array.isArray(tsconfig.include) || !tsconfig.include.includes('src')) add('G13', `${pkg}/tsconfig.json`, '"include" precisa conter "src" inteiro (G1)')
    }
    const knipCfg = readJson(`${pkg}/knip.json`)
    if (knipCfg) {
      for (const key of Object.keys(knipCfg)) {
        if (/^(ignore|exclude|rules|include|tags|paths)/i.test(key)) add('G13', `${pkg}/knip.json`, `"${key}" muda o que o knip verifica (G10)`)
      }
    }
    for (const cfg of ['vitest.config.mts', 'vitest.config.ts']) {
      const p = path.join(ROOT, pkg, cfg)
      if (fs.existsSync(p) && /\bexclude\s*:/.test(fs.readFileSync(p, 'utf8'))) add('G13', `${pkg}/${cfg}`, '"exclude" tira testes do vitest (G3)')
    }
  }
  const eslintCfg = path.join(ROOT, 'eslint.config.mjs')
  if (fs.existsSync(eslintCfg)) {
    const text = fs.readFileSync(eslintCfg, 'utf8')
    const allowed = new Set(['**/node_modules/**', '**/dist/**'])
    for (const m of text.matchAll(/ignores\s*:\s*\[([^\]]*)\]/g)) {
      for (const s of m[1].matchAll(/['"`]([^'"`]+)['"`]/g)) {
        if (!allowed.has(s[1])) add('G13', 'eslint.config.mjs', `"ignores" tira "${s[1]}" do lint (G2)`)
      }
    }
    if (/['"]off['"]|:\s*0\b/.test(text)) add('G13', 'eslint.config.mjs', 'regra desligada ("off"/0) no lint (G2)')
  }

  return violations
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
  const list = await checkArchitecture(root)
  for (const x of list) console.log(`${x.id} ${x.file} ${x.detail}`)
  process.exit(list.length ? 1 : 0)
}
