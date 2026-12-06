import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// A porta do front de cada cópia vem de WEB_PORT (web/.env.local, gravado pelo scripts/up.sh).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  return {
    plugins: [react()],
    server: {
      port: Number(env.WEB_PORT || 5173),
      strictPort: true,
    },
  }
})
