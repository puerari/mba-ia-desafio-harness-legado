import { PrismaClient } from '@prisma/client'
import { config, databaseUrl } from '../config/env'

// Único PrismaClient da aplicação (API e worker). Ninguém fora de api/src/repositories/
// importa o Prisma (G4 e G12).
export const prisma = new PrismaClient({
  datasources: { db: { url: databaseUrl() } },
  log: config.nodeEnv === 'development' ? ['warn', 'error'] : ['error'],
})
