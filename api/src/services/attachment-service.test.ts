import os from 'os'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { DomainError } from '../domain/errors'
import { Attachment, CurrentUser, Ticket, UploadedFile } from '../domain/ticket'
import { AttachmentRepository } from '../repositories/attachment-repository'
import { AttachmentService } from './attachment-service'

const ticket = { id: 't1', customerId: 'c1' } as Ticket

const fakeTickets = {
  getById: async (user: CurrentUser, id: string) => {
    if (id !== ticket.id || (user.role === 'customer' && user.id !== ticket.customerId)) {
      throw new DomainError('not_found', 'Chamado não encontrado')
    }
    return ticket
  },
}

const fakeAttachments: AttachmentRepository = {
  create: async (data) => ({ id: 'att1', createdAt: new Date(), ...data }) as Attachment,
  findById: async () => null,
}

const customer: CurrentUser = { id: 'c1', role: 'customer' }

function file(size: number, mimetype: string, originalname: string): UploadedFile {
  return { size, mimetype, originalname, buffer: Buffer.from('') }
}

describe('AttachmentService', () => {
  const service = new AttachmentService(fakeAttachments, fakeTickets, path.join(os.tmpdir(), 'balcao-teste-anexos'))

  it('exige arquivo', async () => {
    await expect(service.upload(customer, 't1', undefined)).rejects.toMatchObject({ code: 'validation_error' })
  })

  it('recusa arquivo maior que 5 MB', async () => {
    await expect(service.upload(customer, 't1', file(5 * 1024 * 1024 + 1, 'text/plain', 'a.txt'))).rejects.toMatchObject({
      code: 'file_too_large',
    })
  })

  it('recusa tipo não suportado', async () => {
    await expect(service.upload(customer, 't1', file(10, 'image/gif', 'a.gif'))).rejects.toMatchObject({
      code: 'unsupported_type',
    })
  })

  it('não deixa outro cliente enviar', async () => {
    const other: CurrentUser = { id: 'c2', role: 'customer' }
    await expect(service.upload(other, 't1', undefined)).rejects.toMatchObject({ code: 'not_found' })
  })

  it('anexo inexistente é not_found', async () => {
    await expect(service.getForDownload(customer, 'nao-existe')).rejects.toBeInstanceOf(DomainError)
  })
})
