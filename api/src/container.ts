// Raiz de composição da API: o único lugar que liga repositories, integrações e serviços.
// A camada http recebe os serviços prontos e nunca importa repositories nem o Prisma (G4).
import { config } from './config/env'
import type { AppServices } from './http/app'
import { suggestReply } from './integrations/ai-client'
import { attachmentRepository } from './repositories/attachment-repository'
import { healthRepository } from './repositories/health-repository'
import { replyRepository } from './repositories/reply-repository'
import { statsRepository } from './repositories/stats-repository'
import { ticketRepository } from './repositories/ticket-repository'
import { userRepository } from './repositories/user-repository'
import { AttachmentService } from './services/attachment-service'
import { AuthService } from './services/auth-service'
import { HealthService } from './services/health-service'
import { StatsService } from './services/stats-service'
import { SuggestionService } from './services/suggestion-service'
import { TicketService } from './services/ticket-service'

const tickets = new TicketService(ticketRepository, replyRepository)

export const services: AppServices = {
  auth: new AuthService(userRepository),
  tickets,
  attachments: new AttachmentService(attachmentRepository, tickets, config.uploadDir),
  stats: new StatsService(statsRepository),
  health: new HealthService(healthRepository),
  suggestions: new SuggestionService(tickets, userRepository, suggestReply),
}
