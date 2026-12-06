// Utilitários do up.sh/down.sh em Node (presente em qualquer máquina do projeto), para não
// depender de lsof, ss, curl, sha256sum ou de diferenças entre Linux e macOS.
//
//   node scripts/lib/ambiente.mjs porta-livre <preferida> [<preferida2> ...]
//       imprime a primeira porta livre: tenta as preferidas e depois sobe a partir da primeira
//   node scripts/lib/ambiente.mjs espera-http <url> <segundos>
//       espera a URL responder 2xx; sai com 1 se o tempo acabar
//   node scripts/lib/ambiente.mjs env-set <arquivo> CHAVE=valor [...]
//       troca (ou acrescenta) só as chaves pedidas num arquivo .env, mantendo o resto
//   node scripts/lib/ambiente.mjs hash <arquivo>
//       sha256 do arquivo (detecta lockfile mudado desde o último npm ci)
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'

const [cmd, ...args] = process.argv.slice(2)

function tryListen(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', (err) => {
      // Host indisponível nesta máquina (ex.: sem IPv6) não conta como porta ocupada.
      resolve(err.code === 'EADDRNOTAVAIL' || err.code === 'EAFNOSUPPORT')
    })
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)))
  })
}

async function isFree(port) {
  for (const host of ['127.0.0.1', '0.0.0.0', '::1', '::']) {
    if (!(await tryListen(port, host))) return false
  }
  return true
}

async function freePort(preferred) {
  const candidates = preferred.map(Number).filter((p) => p > 0 && p < 65536)
  for (const p of candidates) if (await isFree(p)) return p
  for (let p = candidates[0] + 1; p < candidates[0] + 1000 && p < 65536; p++) if (await isFree(p)) return p
  throw new Error(`nenhuma porta livre perto de ${candidates[0]}`)
}

async function waitHttp(url, seconds) {
  const deadline = Date.now() + Number(seconds) * 1000
  let last = ''
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) })
      if (res.ok) return true
      last = `HTTP ${res.status}`
    } catch (err) {
      last = err.cause?.code || err.message
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  console.error(`${url} não respondeu em ${seconds}s (${last})`)
  return false
}

function envSet(file, pairs) {
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : []
  for (const pair of pairs) {
    const i = pair.indexOf('=')
    const key = pair.slice(0, i)
    const line = `${key}=${pair.slice(i + 1)}`
    const at = lines.findIndex((l) => l.startsWith(`${key}=`))
    if (at >= 0) lines[at] = line
    else {
      if (lines.length && lines[lines.length - 1] === '') lines.pop()
      lines.push(line, '')
    }
  }
  fs.writeFileSync(file, lines.join('\n').replace(/\n*$/, '\n'))
}

try {
  if (cmd === 'porta-livre') {
    console.log(await freePort(args))
  } else if (cmd === 'espera-http') {
    process.exit((await waitHttp(args[0], args[1] || 60)) ? 0 : 1)
  } else if (cmd === 'env-set') {
    envSet(args[0], args.slice(1))
  } else if (cmd === 'hash') {
    console.log(crypto.createHash('sha256').update(fs.readFileSync(args[0])).digest('hex'))
  } else {
    console.error('uso: ambiente.mjs porta-livre|espera-http|env-set|hash ...')
    process.exit(2)
  }
} catch (err) {
  console.error(err.message)
  process.exit(1)
}
