import { z } from 'zod'

// Única porta de entrada das variáveis de ambiente da API (G5): nenhum outro arquivo de
// api/src lê process.env. Endereços, portas e pastas também vêm daqui (G11).
// Os padrões repetem o comportamento de antes: variável vazia vale o mesmo que ausente.

const source = process.env

function orDefault(value: string | undefined, fallback: string): string {
  return value || fallback
}

const nodeEnv = z.enum(['development', 'test', 'production']).default('development').parse(source.NODE_ENV)
const port = Number(orDefault(source.PORT, '4000'))

export const config = {
  nodeEnv,
  port,
  apiUrl: `http://localhost:${port}`,
  // Origem aceita pelo CORS: o front desta cópia (scripts/up.sh preenche no api/.env).
  webOrigin: orDefault(source.WEB_ORIGIN, 'http://localhost:5173'),
  jwtSecret: orDefault(source.JWT_SECRET, 'dev-secret'),
  aiMode: source.AI_MODE === 'openai' ? ('openai' as const) : ('fake' as const),
  openaiApiKey: source.OPENAI_API_KEY,
  uploadDir: orDefault(source.UPLOAD_DIR, '/tmp/balcao/uploads'),
  triageIntervalMs: Number(orDefault(source.TRIAGE_INTERVAL_MS, '2000')),
}

// O banco só é exigido por quem abre conexão (repositories), não por quem só importa a config.
export function databaseUrl(): string {
  return z.string().min(1).parse(source.DATABASE_URL)
}
