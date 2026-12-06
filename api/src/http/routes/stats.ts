import { Router } from 'express'
import type { StatsService } from '../../services/stats-service'
import { asyncHandler } from '../errors'
import { requireAuth, requireRole } from '../middlewares/auth'

export function statsRoutes(statsService: StatsService) {
  const router = Router()

  router.get(
    '/',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (_req, res) => {
      res.json(await statsService.summary())
    }),
  )

  return router
}
