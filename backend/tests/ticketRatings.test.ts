import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { Prisma, TicketStatus, UserRole } from '@prisma/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    session: {
      findFirst: vi.fn(),
    },
    ticket: {
      findFirst: vi.fn(),
      count: vi.fn(),
    },
    ticketRating: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
  },
}))

vi.mock('../src/lib/prisma.js', () => ({ prisma: prismaMock }))

import app from '../src/app.js'
import { SESSION_COOKIE_NAME } from '../src/lib/session.js'

const customer1 = { id: 'cust-1', role: UserRole.customer }
const customer2 = { id: 'cust-2', role: UserRole.customer }
const agent1 = { id: 'agent-1', role: UserRole.agent }
const deptHead1 = { id: 'dept-head-1', role: UserRole.department_head }
const head1 = { id: 'head-1', role: UserRole.head }
const admin1 = { id: 'admin-1', role: UserRole.admin }

function mockAuth(user: { id: string; role: UserRole }) {
  prismaMock.session.findFirst.mockResolvedValue({
    expiresAt: new Date(Date.now() + 60_000),
    user,
  })
}

describe('ticket ratings & customer satisfaction report', () => {
  let server: Server
  let baseUrl: string

  beforeEach(async () => {
    vi.resetAllMocks()
    prismaMock.$transaction.mockImplementation(async (operation) =>
      typeof operation === 'function' ? operation(prismaMock) : Promise.all(operation),
    )
    server = app.listen(0)
    await once(server, 'listening')
    const address = server.address() as AddressInfo
    baseUrl = `http://127.0.0.1:${address.port}`
  })

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  })

  describe('POST & GET /api/tickets/:ticketId/rating', () => {
    it('rejects unauthenticated requests', async () => {
      const getRes = await fetch(`${baseUrl}/api/tickets/tkt-1/rating`)
      expect(getRes.status).toBe(401)

      const postRes = await fetch(`${baseUrl}/api/tickets/tkt-1/rating`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating: 5 }),
      })
      expect(postRes.status).toBe(401)
    })

    it('rejects non-customer roles from submitting ratings', async () => {
      for (const staff of [agent1, admin1]) {
        mockAuth(staff)
        const res = await fetch(`${baseUrl}/api/tickets/tkt-1/rating`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `${SESSION_COOKIE_NAME}=valid-token`,
          },
          body: JSON.stringify({ rating: 5 }),
        })
        expect(res.status).toBe(403)
      }
    })

    it('validates rating values between 1 and 5', async () => {
      mockAuth(customer1)

      for (const badRating of [0, 6, -1, 3.5, 'five']) {
        const res = await fetch(`${baseUrl}/api/tickets/tkt-1/rating`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `${SESSION_COOKIE_NAME}=valid-token`,
          },
          body: JSON.stringify({ rating: badRating }),
        })
        expect(res.status).toBe(400)
      }
    })

    it('prevents a customer from rating or viewing another customer ticket', async () => {
      mockAuth(customer2)
      prismaMock.ticket.findFirst.mockResolvedValue({
        id: 'tkt-1',
        ticketNumber: 'TKT-000001',
        customerId: customer1.id,
        assigneeId: agent1.id,
        status: TicketStatus.resolved,
        assignee: { id: agent1.id, name: 'Agent One' },
      })

      const postRes = await fetch(`${baseUrl}/api/tickets/tkt-1/rating`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=valid-token`,
        },
        body: JSON.stringify({ rating: 5 }),
      })
      expect(postRes.status).toBe(403)

      const getRes = await fetch(`${baseUrl}/api/tickets/tkt-1/rating`, {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=valid-token` },
      })
      expect(getRes.status).toBe(403)
    })

    it('rejects rating an unresolved ticket', async () => {
      mockAuth(customer1)
      for (const status of [TicketStatus.open, TicketStatus.in_progress, TicketStatus.pending]) {
        prismaMock.ticket.findFirst.mockResolvedValue({
          id: 'tkt-1',
          ticketNumber: 'TKT-000001',
          customerId: customer1.id,
          assigneeId: agent1.id,
          status,
          assignee: { id: agent1.id, name: 'Agent One' },
        })

        const res = await fetch(`${baseUrl}/api/tickets/tkt-1/rating`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: `${SESSION_COOKIE_NAME}=valid-token`,
          },
          body: JSON.stringify({ rating: 4 }),
        })
        expect(res.status).toBe(400)
      }
    })

    it('rejects rating a ticket without an assigned agent', async () => {
      mockAuth(customer1)
      prismaMock.ticket.findFirst.mockResolvedValue({
        id: 'tkt-1',
        ticketNumber: 'TKT-000001',
        customerId: customer1.id,
        assigneeId: null,
        status: TicketStatus.resolved,
        assignee: null,
      })

      const res = await fetch(`${baseUrl}/api/tickets/tkt-1/rating`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=valid-token`,
        },
        body: JSON.stringify({ rating: 5 }),
      })
      expect(res.status).toBe(400)
      const body = await res.json()
      expect(body.message).toContain('assigned support agent')
    })

    it('prevents duplicate ratings on the same ticket', async () => {
      mockAuth(customer1)
      prismaMock.ticket.findFirst.mockResolvedValue({
        id: 'tkt-1',
        ticketNumber: 'TKT-000001',
        customerId: customer1.id,
        assigneeId: agent1.id,
        status: TicketStatus.closed,
        assignee: { id: agent1.id, name: 'Agent One' },
      })
      prismaMock.ticketRating.findUnique.mockResolvedValue({ id: 'rating-existing' })

      const res = await fetch(`${baseUrl}/api/tickets/tkt-1/rating`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=valid-token`,
        },
        body: JSON.stringify({ rating: 5 }),
      })
      expect(res.status).toBe(409)

      // Also verify P2002 race condition handling
      prismaMock.ticketRating.findUnique.mockResolvedValue(null)
      prismaMock.ticketRating.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: '5.22.0',
        }),
      )

      const raceRes = await fetch(`${baseUrl}/api/tickets/tkt-1/rating`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=valid-token`,
        },
        body: JSON.stringify({ rating: 5 }),
      })
      expect(raceRes.status).toBe(409)
    })

    it('submits a rating successfully deriving customerId and agentId on the server', async () => {
      mockAuth(customer1)
      prismaMock.ticket.findFirst.mockResolvedValue({
        id: 'tkt-1',
        ticketNumber: 'TKT-000001',
        customerId: customer1.id,
        assigneeId: agent1.id,
        status: TicketStatus.resolved,
        assignee: { id: agent1.id, name: 'Agent One' },
      })
      prismaMock.ticketRating.findUnique.mockResolvedValue(null)
      prismaMock.ticketRating.create.mockImplementation(async ({ data }) => ({
        id: 'rating-1',
        ticketId: data.ticketId,
        rating: data.rating,
        comment: data.comment,
        createdAt: new Date('2026-11-30T12:00:00.000Z'),
        updatedAt: new Date('2026-11-30T12:00:00.000Z'),
        agent: { id: data.agentId, name: 'Agent One' },
      }))

      const res = await fetch(`${baseUrl}/api/tickets/TKT-000001/rating`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=valid-token`,
        },
        body: JSON.stringify({
          rating: 5,
          comment: 'Very helpful and quick!',
          customerId: 'spoofed-customer',
          agentId: 'spoofed-agent',
        }),
      })

      const body = await res.json()
      expect(res.status).toBe(201)
      expect(body.success).toBe(true)
      expect(body.data.rating.rating).toBe(5)
      expect(body.data.rating.comment).toBe('Very helpful and quick!')
      expect(prismaMock.ticketRating.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            ticketId: 'tkt-1',
            customerId: customer1.id,
            agentId: agent1.id,
            rating: 5,
            comment: 'Very helpful and quick!',
          }),
        }),
      )
      expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          ticketId: 'tkt-1',
          userId: customer1.id,
          action: 'ticket.rated',
        }),
      })
    })
  })

  describe('GET /api/reports/customer-satisfaction', () => {
    it('restricts customer satisfaction report to admins only', async () => {
      const unauthRes = await fetch(`${baseUrl}/api/reports/customer-satisfaction`)
      expect(unauthRes.status).toBe(401)

      for (const nonAdmin of [customer1, agent1, deptHead1, head1]) {
        mockAuth(nonAdmin)
        const res = await fetch(`${baseUrl}/api/reports/customer-satisfaction`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=valid-token` },
        })
        expect(res.status).toBe(403)
      }
    })

    it('handles empty datasets gracefully without division by zero', async () => {
      mockAuth(admin1)
      prismaMock.ticket.count.mockResolvedValue(0)
      prismaMock.ticketRating.findMany.mockResolvedValue([])

      const res = await fetch(`${baseUrl}/api/reports/customer-satisfaction`, {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=valid-token` },
      })
      const body = await res.json()

      expect(res.status).toBe(200)
      expect(body.data.summary).toEqual({
        averageRating: null,
        totalRatings: 0,
        totalRatedTickets: 0,
        totalTickets: 0,
        ratingPercentage: 0,
      })
      expect(body.data.distribution).toHaveLength(5)
      expect(body.data.distribution.every((d: { count: number; percentage: number }) => d.count === 0 && d.percentage === 0)).toBe(true)
      expect(body.data.agentPerformance).toEqual([])
      expect(body.data.departmentPerformance).toEqual([])
    })

    it('computes average rating, distribution, agent and department metrics accurately', async () => {
      mockAuth(admin1)
      // 10 total tickets in scope, 4 rated -> 40.0% response rate
      // Ratings: 5, 5, 4, 2 -> average = 16 / 4 = 4.0 (excludes 6 unrated tickets)
      prismaMock.ticket.count.mockResolvedValue(10)
      prismaMock.ticketRating.findMany.mockResolvedValue([
        {
          id: 'r1',
          ticketId: 't1',
          rating: 5,
          createdAt: new Date(),
          agent: { id: 'a1', name: 'Alice', department: { id: 'd1', name: 'Technical' } },
          ticket: { id: 't1', departmentId: 'd1', department: { id: 'd1', name: 'Technical' } },
        },
        {
          id: 'r2',
          ticketId: 't2',
          rating: 5,
          createdAt: new Date(),
          agent: { id: 'a1', name: 'Alice', department: { id: 'd1', name: 'Technical' } },
          ticket: { id: 't2', departmentId: 'd1', department: { id: 'd1', name: 'Technical' } },
        },
        {
          id: 'r3',
          ticketId: 't3',
          rating: 4,
          createdAt: new Date(),
          agent: { id: 'a1', name: 'Alice', department: { id: 'd1', name: 'Technical' } },
          ticket: { id: 't3', departmentId: 'd1', department: { id: 'd1', name: 'Technical' } },
        },
        {
          id: 'r4',
          ticketId: 't4',
          rating: 2,
          createdAt: new Date(),
          agent: { id: 'a2', name: 'Bob', department: { id: 'd2', name: 'Billing' } },
          ticket: { id: 't4', departmentId: 'd2', department: { id: 'd2', name: 'Billing' } },
        },
      ])

      const res = await fetch(`${baseUrl}/api/reports/customer-satisfaction`, {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=valid-token` },
      })
      const body = await res.json()

      expect(res.status).toBe(200)
      expect(body.data.summary).toEqual({
        averageRating: 4,
        totalRatings: 4,
        totalRatedTickets: 4,
        totalTickets: 10,
        ratingPercentage: 40,
      })

      expect(body.data.distribution).toEqual([
        { star: 5, count: 2, percentage: 50 },
        { star: 4, count: 1, percentage: 25 },
        { star: 3, count: 0, percentage: 0 },
        { star: 2, count: 1, percentage: 25 },
        { star: 1, count: 0, percentage: 0 },
      ])

      expect(body.data.agentPerformance).toHaveLength(2)
      expect(body.data.agentPerformance[0]).toMatchObject({
        id: 'a1',
        name: 'Alice',
        totalRatings: 3,
        averageRating: 4.67,
        insufficientRatings: false,
      })
      expect(body.data.agentPerformance[1]).toMatchObject({
        id: 'a2',
        name: 'Bob',
        totalRatings: 1,
        averageRating: 2,
        insufficientRatings: true,
      })

      expect(body.data.departmentPerformance).toHaveLength(2)
      expect(body.data.departmentPerformance[0]).toMatchObject({
        id: 'd1',
        name: 'Technical',
        totalRatings: 3,
        averageRating: 4.67,
      })
    })

    it('passes departmentId and assigneeId filters to Prisma queries', async () => {
      mockAuth(admin1)
      prismaMock.ticket.count.mockResolvedValue(2)
      prismaMock.ticketRating.findMany.mockResolvedValue([])

      const res = await fetch(
        `${baseUrl}/api/reports/customer-satisfaction?departmentId=dept-9&assigneeId=agent-7`,
        {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=valid-token` },
        },
      )

      expect(res.status).toBe(200)
      expect(prismaMock.ticket.count).toHaveBeenCalledWith({
        where: expect.objectContaining({
          departmentId: 'dept-9',
          assigneeId: 'agent-7',
        }),
      })
      expect(prismaMock.ticketRating.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            agentId: 'agent-7',
            ticket: { departmentId: 'dept-9' },
          }),
        }),
      )
    })
  })
})
