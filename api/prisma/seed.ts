import { Prisma, PrismaClient, Role } from '@prisma/client'
import bcrypt from 'bcryptjs'

// Seed idempotente: pode rodar quantas vezes quiser no mesmo banco (o scripts/up.sh roda a
// cada subida). As três contas são garantidas com a senha documentada; os chamados de
// exemplo só são criados se ainda não existirem para o cliente da seed.

const prisma = new PrismaClient()

async function ensureUser(name: string, email: string, password: string, role: Role) {
  const passwordHash = await bcrypt.hash(password, 10)
  return prisma.user.upsert({
    where: { email },
    update: { name, passwordHash, role },
    create: { name, email, passwordHash, role },
  })
}

async function ensureTicket(data: Prisma.TicketUncheckedCreateInput) {
  const existing = await prisma.ticket.findFirst({ where: { customerId: data.customerId, title: data.title } })
  if (existing) return false
  await prisma.ticket.create({ data })
  return true
}

async function main() {
  const admin = await ensureUser('Admin', 'admin@balcao.dev', 'Admin@123', 'admin')
  const agent = await ensureUser('Ana Atendente', 'agente@balcao.dev', 'Agente@123', 'agent')
  const customer = await ensureUser('Carlos Cliente', 'cliente@balcao.dev', 'Cliente@123', 'customer')

  const created = [
    await ensureTicket({
      title: 'Não consigo emitir a segunda via do boleto',
      description: 'Quando clico em segunda via aparece uma tela em branco. Preciso pagar até sexta.',
      customerId: customer.id,
    }),
    await ensureTicket({
      title: 'Erro ao salvar o perfil',
      description: 'Ao alterar o telefone no perfil aparece a mensagem "erro inesperado".',
      status: 'in_progress',
      category: 'technical',
      priority: 'medium',
      triageStatus: 'done',
      customerId: customer.id,
      assigneeId: agent.id,
      replies: {
        create: [{ authorId: agent.id, body: 'Oi, Carlos! Já estamos olhando o problema.' }],
      },
    }),
    await ensureTicket({
      title: 'Dúvida sobre troca de senha',
      description: 'Qual o tamanho mínimo de senha que o sistema aceita?',
      status: 'resolved',
      category: 'account',
      priority: 'low',
      triageStatus: 'done',
      customerId: customer.id,
      assigneeId: agent.id,
      replies: {
        create: [
          { authorId: agent.id, body: 'A senha precisa ter pelo menos 8 caracteres.' },
          { authorId: customer.id, body: 'Obrigado!' },
        ],
      },
    }),
  ].filter(Boolean).length

  console.log(`seed ok: ${admin.email}, ${agent.email}, ${customer.email} (${created} chamado(s) de exemplo criado(s))`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
