// Orquestrador dos gates. Roda as verificações em paralelo, nunca para na primeira
// falha e termina com a lista de violações: uma linha por violação, no formato
//   <ID> <arquivo> <detalhe>
// Sai com 0 só se nenhuma regra falhar. Uso: node scripts/gates/index.mjs [G1 G2 ...]
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkArchitecture } from './arquitetura.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const LOG_DIR = path.join(ROOT, '.balcao', 'gates')

const RULES = {
  G1: 'tipos: zero erro do tsc em api/ e web/',
  G2: 'lint: ESLint sem erro e sem warning em api/ e web/',
  G3: 'testes unitários da API (api/src/**/*.test.ts) passam',
  G4: 'api/src/http/ não importa @prisma/client nem api/src/repositories/',
  G5: 'process.env só em api/src/config/; import.meta.env só em web/src/config/',
  G6: 'api/src/services/ não importa express, multer nem api/src/http/ (nem só tipo)',
  G7: 'o pacote openai só é importado em api/src/integrations/',
  G8: 'web/ não importa arquivos de api/ (nem só tipo)',
  G9: 'nenhum import circular em api/src/ nem em web/src/',
  G10: 'nenhum arquivo, export ou dependência sem uso em api/ e web/ (knip)',
  G11: 'regra própria: nenhum endereço fixo (host, porta, /tmp) fora de config/',
  G12: 'regra própria: @prisma/client só em api/src/repositories/',
  G13: 'regra própria: nenhuma supressão (eslint-disable, @ts-ignore, ...) nem exclusão de arquivo nas ferramentas',
}

const SETUP_HINT = 'rode ./scripts/up.sh (ou npm ci na raiz, em api/ e em web/)'

const selected = process.argv.slice(2).map((a) => a.toUpperCase())
for (const id of selected) {
  if (!RULES[id]) {
    console.error(`Regra desconhecida: ${id}. Regras: ${Object.keys(RULES).join(' ')}`)
    process.exit(2)
  }
}
const wanted = (id) => selected.length === 0 || selected.includes(id)

const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join('/')
const v = (id, file, detail) => ({ id, file, detail })

function run(cmd, args, { cwd = ROOT, timeoutMs = 300_000 } = {}) {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const child = spawn(cmd, args, {
      cwd,
      env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', CI: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)
    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ code: -1, stdout, stderr: `${stderr}\n${err.message}`, timedOut })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code: code ?? -1, stdout, stderr, timedOut })
    })
  })
}

function bin(pkgDir, name) {
  const p = path.join(ROOT, pkgDir, 'node_modules', '.bin', name)
  return fs.existsSync(p) ? p : null
}

function missingTool(id, pkgDir, name) {
  const where = pkgDir ? `${pkgDir}/` : 'raiz'
  return {
    violations: [v(id, pkgDir ? `${pkgDir}/package.json` : 'package.json', `ferramenta ${name} não instalada (${where}): ${SETUP_HINT}`)],
    log: `${name} não encontrado em ${where}/node_modules/.bin`,
  }
}

// G1: tsc --noEmit no projeto de cada pacote.
async function tsc(pkg) {
  const tscBin = bin(pkg, 'tsc')
  if (!tscBin) return missingTool('G1', pkg, 'tsc')
  const r = await run(tscBin, ['-p', 'tsconfig.json', '--noEmit', '--pretty', 'false'], { cwd: path.join(ROOT, pkg) })
  const out = r.stdout + r.stderr
  const violations = []
  for (const line of out.split('\n')) {
    let m = line.match(/^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/)
    if (m) {
      violations.push(v('G1', rel(path.resolve(ROOT, pkg, m[1])), `(l.${m[2]}) ${m[4]}: ${m[5]}`))
      continue
    }
    m = line.match(/^error (TS\d+): (.*)$/)
    if (m) violations.push(v('G1', `${pkg}/tsconfig.json`, `${m[1]}: ${m[2]}`))
  }
  if (r.code !== 0 && violations.length === 0) {
    violations.push(v('G1', `${pkg}/`, r.timedOut ? 'tsc estourou o tempo' : `tsc saiu com código ${r.code} (ver log)`))
  }
  return { violations, log: out }
}

// G2: ESLint com saída JSON; cada mensagem (erro ou warning) vira uma violação.
async function eslint() {
  const eslintBin = bin('', 'eslint')
  if (!eslintBin) return missingTool('G2', '', 'eslint')
  fs.mkdirSync(LOG_DIR, { recursive: true })
  const jsonFile = path.join(LOG_DIR, 'eslint.json')
  fs.rmSync(jsonFile, { force: true })
  const r = await run(eslintBin, ['--max-warnings', '0', '--no-warn-ignored', '--format', 'json', '-o', jsonFile, 'api', 'web'])
  const violations = []
  let results = null
  try {
    results = JSON.parse(fs.readFileSync(jsonFile, 'utf8'))
  } catch {
    results = null
  }
  const human = []
  if (results) {
    for (const file of results) {
      for (const m of file.messages) {
        const sev = m.severity === 2 ? 'erro' : 'warning'
        const rule = m.ruleId || (m.fatal ? 'parse' : 'eslint')
        const detail = `(l.${m.line ?? 0}) ${sev} ${rule}: ${m.message}`
        violations.push(v('G2', rel(file.filePath), detail))
        human.push(`${rel(file.filePath)} ${detail}`)
      }
    }
  }
  if (r.code !== 0 && violations.length === 0) {
    violations.push(v('G2', 'eslint.config.mjs', r.timedOut ? 'eslint estourou o tempo' : `eslint saiu com código ${r.code} (ver log)`))
  }
  return { violations, log: [r.stdout, r.stderr, ...human].join('\n') }
}

// G3: Vitest da API com reporter JSON; cada arquivo de teste que falha vira uma violação.
async function vitest() {
  const vitestBin = bin('api', 'vitest')
  if (!vitestBin) return missingTool('G3', 'api', 'vitest')
  fs.mkdirSync(LOG_DIR, { recursive: true })
  const jsonFile = path.join(LOG_DIR, 'vitest.json')
  fs.rmSync(jsonFile, { force: true })
  const r = await run(vitestBin, ['run', '--reporter=default', '--reporter=json', `--outputFile.json=${jsonFile}`], {
    cwd: path.join(ROOT, 'api'),
  })
  const violations = []
  try {
    const report = JSON.parse(fs.readFileSync(jsonFile, 'utf8'))
    for (const t of report.testResults || []) {
      if (t.status === 'passed') continue
      const failed = (t.assertionResults || []).filter((a) => a.status === 'failed').map((a) => a.fullName || a.title)
      const detail = failed.length ? `teste falhou: ${failed.join(' | ')}` : `arquivo de teste falhou: ${(t.message || t.status || '').split('\n')[0]}`
      violations.push(v('G3', rel(t.name), detail))
    }
  } catch {
    // sem relatório: tratado abaixo
  }
  if (r.code !== 0 && violations.length === 0) {
    violations.push(v('G3', 'api/', r.timedOut ? 'vitest estourou o tempo' : `vitest saiu com código ${r.code} (ver log)`))
  }
  return { violations, log: r.stdout + r.stderr }
}

// G10: knip em cada pacote (api/ e web/), com saída JSON.
const KNIP_LABELS = {
  files: () => 'arquivo sem uso',
  dependencies: (n) => `${n}: dependência declarada sem uso`,
  devDependencies: (n) => `${n}: devDependency declarada sem uso`,
  optionalPeerDependencies: (n) => `${n}: peerDependency opcional sem uso`,
  unlisted: (n) => `${n}: dependência usada e não declarada no package.json`,
  binaries: (n) => `${n}: binário usado e não declarado`,
  unresolved: (n) => `${n}: import que não resolve`,
  exports: (n) => `export sem uso: ${n}`,
  nsExports: (n) => `export sem uso (namespace): ${n}`,
  types: (n) => `tipo exportado sem uso: ${n}`,
  nsTypes: (n) => `tipo exportado sem uso (namespace): ${n}`,
  enumMembers: (n) => `membro de enum sem uso: ${n}`,
  namespaceMembers: (n) => `membro de namespace sem uso: ${n}`,
  duplicates: (n) => `export duplicado: ${n}`,
  catalog: (n) => `catálogo sem uso: ${n}`,
}

async function knip(pkg) {
  const knipBin = bin('', 'knip')
  if (!knipBin) return missingTool('G10', '', 'knip')
  const r = await run(knipBin, ['--directory', pkg, '--reporter', 'json', '--no-progress'])
  const violations = []
  let report = null
  const jsonLine = r.stdout.split('\n').find((l) => l.trim().startsWith('{'))
  try {
    report = jsonLine ? JSON.parse(jsonLine) : null
  } catch {
    report = null
  }
  if (report) {
    for (const entry of report.issues || []) {
      let file = entry.file
      if (path.isAbsolute(file)) file = rel(file)
      else if (fs.existsSync(path.join(ROOT, pkg, file))) file = `${pkg}/${file}`
      for (const [type, items] of Object.entries(entry)) {
        if (!Array.isArray(items) || items.length === 0 || type === 'owners') continue
        for (const item of items) {
          const name = Array.isArray(item) ? item.map((i) => i.name).join(', ') : item.name
          const label = KNIP_LABELS[type] ? KNIP_LABELS[type](name) : `${type}: ${name}`
          const line = item.line ? `(l.${item.line}) ` : ''
          violations.push(v('G10', file, `${line}${label}`))
        }
      }
    }
  }
  if (r.code !== 0 && violations.length === 0) {
    violations.push(v('G10', `${pkg}/knip.json`, r.timedOut ? 'knip estourou o tempo' : `knip saiu com código ${r.code} (ver log)`))
  }
  return { violations, log: r.stdout + r.stderr }
}

async function architecture() {
  try {
    return { violations: await checkArchitecture(ROOT), log: '' }
  } catch (err) {
    return {
      violations: [v('G4', 'scripts/gates/arquitetura.mjs', `verificador de arquitetura falhou: ${err.message} (${SETUP_HINT})`)],
      log: String(err.stack || err),
    }
  }
}

const TASKS = [
  { key: 'tsc-api', ids: ['G1'], fn: () => tsc('api') },
  { key: 'tsc-web', ids: ['G1'], fn: () => tsc('web') },
  { key: 'eslint', ids: ['G2'], fn: eslint },
  { key: 'vitest', ids: ['G3'], fn: vitest },
  { key: 'arquitetura', ids: ['G4', 'G5', 'G6', 'G7', 'G8', 'G9', 'G11', 'G12', 'G13'], fn: architecture },
  { key: 'knip-api', ids: ['G10'], fn: () => knip('api') },
  { key: 'knip-web', ids: ['G10'], fn: () => knip('web') },
]

const started = Date.now()
const tasks = TASKS.filter((t) => t.ids.some(wanted))
console.log(`Gates do Balcão: ${selected.length ? selected.join(' ') : 'todas as regras'} (${tasks.map((t) => t.key).join(', ')})`)

const results = await Promise.all(tasks.map(async (t) => ({ t, r: await t.fn() })))

fs.mkdirSync(LOG_DIR, { recursive: true })
const all = []
for (const { t, r } of results) {
  fs.writeFileSync(path.join(LOG_DIR, `${t.key}.log`), r.log || '')
  for (const item of r.violations) if (wanted(item.id)) all.push(item)
}

const seen = new Set()
const unique = all.filter((x) => {
  const k = `${x.id}|${x.file}|${x.detail}`
  if (seen.has(k)) return false
  seen.add(k)
  return true
})
const order = (id) => Number(id.slice(1))
unique.sort((a, b) => order(a.id) - order(b.id) || a.file.localeCompare(b.file) || a.detail.localeCompare(b.detail))

console.log('')
for (const id of Object.keys(RULES).filter(wanted)) {
  const n = unique.filter((x) => x.id === id).length
  console.log(`  ${n === 0 ? 'ok    ' : 'FALHOU'} ${id.padEnd(3)} ${RULES[id]}${n ? ` (${n})` : ''}`)
}
console.log(`\nLogs das ferramentas: ${rel(LOG_DIR)}/  (${((Date.now() - started) / 1000).toFixed(1)}s)`)

if (unique.length === 0) {
  console.log('\nGates: OK, nenhuma violação.')
  process.exit(0)
}
console.log(`\nViolações (${unique.length}):`)
for (const x of unique) console.log(`${x.id} ${x.file} ${x.detail}`)
process.exit(1)
