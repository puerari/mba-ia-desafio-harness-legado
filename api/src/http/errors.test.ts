import type { NextFunction, Request, Response } from 'express'
import { describe, expect, it } from 'vitest'
import { DomainError } from '../domain/errors'
import { errorHandler, HttpError, STATUS_BY_DOMAIN_CODE } from './errors'

function fakeResponse() {
  const sent: { status?: number; body?: unknown } = {}
  const res = {
    status(code: number) {
      sent.status = code
      return res
    },
    json(body: unknown) {
      sent.body = body
      return res
    },
  }
  return { res: res as unknown as Response, sent }
}

const noNext: NextFunction = () => undefined

describe('errorHandler', () => {
  it('traduz cada código de DomainError para o status de antes', () => {
    expect(STATUS_BY_DOMAIN_CODE).toEqual({
      validation_error: 422,
      forbidden: 403,
      not_found: 404,
      invalid_transition: 409,
      file_too_large: 413,
      unsupported_type: 415,
    })
    const { res, sent } = fakeResponse()
    errorHandler(new DomainError('file_too_large', 'O arquivo pode ter no máximo 5 MB'), {} as Request, res, noNext)
    expect(sent).toEqual({ status: 413, body: { error: 'file_too_large', message: 'O arquivo pode ter no máximo 5 MB' } })
  })

  it('mantém HttpError, multer, JSON inválido e erro inesperado', () => {
    const cases: Array<[unknown, number, string]> = [
      [new HttpError(409, 'email_taken', 'E-mail já cadastrado'), 409, 'email_taken'],
      [Object.assign(new Error('Unexpected field'), { name: 'MulterError' }), 422, 'validation_error'],
      [Object.assign(new Error('x'), { type: 'entity.parse.failed' }), 400, 'bad_request'],
    ]
    for (const [err, status, code] of cases) {
      const { res, sent } = fakeResponse()
      errorHandler(err, {} as Request, res, noNext)
      expect(sent.status).toBe(status)
      expect((sent.body as { error: string }).error).toBe(code)
    }
  })
})
