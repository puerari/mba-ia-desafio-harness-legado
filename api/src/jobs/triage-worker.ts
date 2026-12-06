// Entrada do worker de triagem: processo separado da API, que lê o mesmo banco da cópia.
import { config } from '../config/env'
import { classifyTicket } from '../integrations/ai-client'
import { triageRepository } from '../repositories/triage-repository'
import { TriageService } from '../services/triage-service'

const interval = config.triageIntervalMs
const triage = new TriageService(triageRepository, classifyTicket)

async function loop() {
  try {
    await triage.runOnce()
  } catch (err) {
    console.log('erro no worker', err)
  }
  setTimeout(loop, interval)
}

console.log(`worker de triagem rodando a cada ${interval}ms`)
loop()
