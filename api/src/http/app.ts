import express from 'express'
import cors from 'cors'
import { config } from '../config/env'
import type { AttachmentService } from '../services/attachment-service'
import type { AuthService } from '../services/auth-service'
import type { HealthService } from '../services/health-service'
import type { StatsService } from '../services/stats-service'
import type { SuggestionService } from '../services/suggestion-service'
import type { TicketService } from '../services/ticket-service'
import { attachmentRoutes } from './routes/attachments'
import { authRoutes } from './routes/auth'
import { healthRoutes } from './routes/health'
import { statsRoutes } from './routes/stats'
import { ticketRoutes } from './routes/tickets'
import { errorHandler, notFoundHandler } from './errors'

// Os serviços chegam prontos de api/src/container.ts.
export interface AppServices {
  auth: AuthService
  tickets: TicketService
  attachments: AttachmentService
  stats: StatsService
  health: HealthService
  suggestions: SuggestionService
}

export function createApp(services: AppServices) {
  const app = express()

  app.use(cors({ origin: config.webOrigin }))
  app.use(express.json())

  app.use('/api/health', healthRoutes(services.health))
  app.use('/api/auth', authRoutes(services.auth))
  app.use('/api/tickets', ticketRoutes(services))
  app.use('/api/attachments', attachmentRoutes(services.attachments))
  app.use('/api/stats', statsRoutes(services.stats))

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}
