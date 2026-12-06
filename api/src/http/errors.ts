import { NextFunction, Request, Response } from 'express'
import { DomainError, DomainErrorCode } from '../domain/errors'
import { CurrentUser } from '../domain/ticket'

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

// Tradução dos erros de regra de negócio (lançados pelos serviços) para HTTP.
export const STATUS_BY_DOMAIN_CODE: Record<DomainErrorCode, number> = {
  validation_error: 422,
  forbidden: 403,
  not_found: 404,
  invalid_transition: 409,
  file_too_large: 413,
  unsupported_type: 415,
}

// Requisição depois do requireAuth: o usuário do token está em req.user.
export type AuthedRequest = Request & { user: CurrentUser }

export function asyncHandler(fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req as AuthedRequest, res, next).catch(next)
  }
}

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ error: 'not_found', message: 'Rota não encontrada' })
}

type ErrorLike = { name?: unknown; type?: unknown; message?: unknown }

// O Express só reconhece o handler de erro pelos 4 parâmetros, por isso o next existe.
export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction) {
  void next
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.code, message: err.message })
  }
  if (err instanceof DomainError) {
    return res.status(STATUS_BY_DOMAIN_CODE[err.code]).json({ error: err.code, message: err.message })
  }
  const e = err as ErrorLike
  if (e.name === 'MulterError') {
    return res.status(422).json({ error: 'validation_error', message: e.message })
  }
  if (e.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'bad_request', message: 'JSON inválido' })
  }
  console.log('erro inesperado', err)
  res.status(500).json({ error: 'internal_error', message: 'Erro interno' })
}
