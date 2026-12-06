import { Classification } from '../domain/ticket'
import { TriageRepository } from '../repositories/triage-repository'

type Classifier = (ticket: { title: string; description: string }) => Promise<Classification>

const BATCH_SIZE = 10

// Uma rodada do worker: classifica os chamados pendentes, mais antigos primeiro.
export class TriageService {
  constructor(
    private triage: TriageRepository,
    private classify: Classifier,
  ) {}

  async runOnce() {
    const tickets = await this.triage.findPending(BATCH_SIZE)
    for (const ticket of tickets) {
      try {
        const result = await this.classify(ticket)
        await this.triage.markDone(ticket.id, result)
        console.log(`chamado ${ticket.id} triado: ${result.category}/${result.priority}`)
      } catch (err) {
        console.log(`falha na triagem do chamado ${ticket.id}: ${err instanceof Error ? err.message : String(err)}`)
        await this.triage.markFailed(ticket.id)
      }
    }
  }
}
