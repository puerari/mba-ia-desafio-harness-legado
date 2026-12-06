// Única porta de entrada das variáveis de ambiente do front (G5). O endereço da API de
// cada cópia vem de VITE_API_URL, que o scripts/up.sh grava em web/.env.local (G11).
export const API_URL: string = import.meta.env.VITE_API_URL || 'http://localhost:4000'
