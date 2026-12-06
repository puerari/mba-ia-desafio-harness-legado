import { describe, expect, it } from 'vitest'
import { Classification, Ticket } from '../domain/ticket'
import { TriageRepository } from '../repositories/triage-repository'
import { TriageService } from './triage-service'

function pending(id: string, title: string): Ticket {
  const now = new Date()
  return {
    id,
    title,
    description: 'descrição do chamado',
    status: 'open',
    category: null,
    priority: null,
    triageStatus: 'pending',
    customerId: 'c1',
    assigneeId: null,
    createdAt: now,
    updatedAt: now,
  }
}

class FakeTriageRepository implements TriageRepository {
  done: Array<{ id: string; result: Classification }> = []
  failed: string[] = []
  requestedLimit = 0

  constructor(private tickets: Ticket[]) {}

  async findPending(limit: number) {
    this.requestedLimit = limit
    return this.tickets
  }

  async markDone(id: string, result: Classification) {
    this.done.push({ id, result })
  }

  async markFailed(id: string) {
    this.failed.push(id)
  }
}

describe('TriageService', () => {
  it('classifica os pendentes e marca failed quando a classificação lança erro', async () => {
    const repo = new FakeTriageRepository([pending('t1', 'Boleto'), pending('t2', 'quebra')])
    const service = new TriageService(repo, async (ticket) => {
      if (ticket.title === 'quebra') throw new Error('classificacao falhou')
      return { category: 'billing', priority: 'medium' }
    })

    await service.runOnce()

    expect(repo.requestedLimit).toBe(10)
    expect(repo.done).toEqual([{ id: 't1', result: { category: 'billing', priority: 'medium' } }])
    expect(repo.failed).toEqual(['t2'])
  })
})
