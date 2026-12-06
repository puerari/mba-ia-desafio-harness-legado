import { DomainError } from '../domain/errors'
import { CurrentUser, Ticket, User } from '../domain/ticket'

type TicketAccess = { getById(user: CurrentUser, id: string): Promise<Ticket> }
type UserLookup = { findById(id: string): Promise<User | null> }
type SuggestReply = (input: { customerName: string; title: string; description: string }) => Promise<string>

// Sugestão de resposta para atendentes. Quem escreve o texto (fake ou OpenAI) é a
// integração recebida no construtor; o serviço não conhece o SDK (G7).
export class SuggestionService {
  constructor(
    private tickets: TicketAccess,
    private users: UserLookup,
    private suggestReply: SuggestReply,
  ) {}

  async suggestFor(user: CurrentUser, ticketId: string) {
    if (user.role === 'customer') {
      throw new DomainError('forbidden', 'Só atendentes e admins podem pedir sugestão')
    }
    const ticket = await this.tickets.getById(user, ticketId)
    const customer = await this.users.findById(ticket.customerId)
    const customerName = customer ? customer.name : 'cliente'
    return this.suggestReply({ customerName, title: ticket.title, description: ticket.description })
  }
}
