import { HealthRepository } from '../repositories/health-repository'

export class HealthService {
  constructor(private db: HealthRepository) {}

  async databaseIsUp(): Promise<boolean> {
    try {
      await this.db.ping()
      return true
    } catch (err) {
      console.log('health: banco fora', err)
      return false
    }
  }
}
