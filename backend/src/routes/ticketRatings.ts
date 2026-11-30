import { Prisma, TicketStatus, UserRole } from '@prisma/client'
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { authenticate, requireRole } from '../middleware/authenticate.js'

const createRatingSchema = z.object({
  rating: z
    .number({ message: 'Rating must be an integer between 1 and 5' })
    .int('Rating must be a whole number between 1 and 5')
    .min(1, 'Rating must be at least 1 star')
    .max(5, 'Rating cannot exceed 5 stars'),
  comment: z
    .string()
    .trim()
    .max(2000, 'Comment must be 2000 characters or fewer')
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null)),
})

const ticketRatingsRouter = Router()

async function findTicketForRating(ticketIdOrNumber: string) {
  return prisma.ticket.findFirst({
    where: ticketIdOrNumber.toUpperCase().startsWith('TKT-')
      ? { ticketNumber: ticketIdOrNumber.toUpperCase() }
      : { id: ticketIdOrNumber },
    select: {
      id: true,
      ticketNumber: true,
      customerId: true,
      assigneeId: true,
      status: true,
      assignee: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  })
}

/**
 * GET /api/tickets/:ticketId/rating
 * Retrieve the customer's submitted rating (and eligibility) for a ticket.
 */
ticketRatingsRouter.get('/:ticketId/rating', authenticate, async (req, res) => {
  const ticketId = Array.isArray(req.params.ticketId) ? req.params.ticketId[0] : req.params.ticketId

  try {
    const ticket = await findTicketForRating(ticketId)
    if (!ticket) {
      res.status(404).json({ success: false, message: 'Ticket not found' })
      return
    }

    if (req.user!.role !== UserRole.customer || ticket.customerId !== req.user!.id) {
      res.status(403).json({
        success: false,
        message: 'Only the ticket owner can view this ticket rating',
      })
      return
    }

    const existingRating = await prisma.ticketRating.findUnique({
      where: { ticketId: ticket.id },
      select: {
        id: true,
        ticketId: true,
        rating: true,
        comment: true,
        createdAt: true,
        updatedAt: true,
        agent: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    })

    const isResolvedOrClosed =
      ticket.status === TicketStatus.resolved || ticket.status === TicketStatus.closed
    const hasAssignee = Boolean(ticket.assigneeId)
    const eligible = isResolvedOrClosed && hasAssignee && !existingRating

    res.status(200).json({
      success: true,
      data: {
        rating: existingRating,
        eligible,
        isResolvedOrClosed,
        hasAssignee,
        assigneeName: ticket.assignee?.name ?? null,
      },
    })
  } catch (error) {
    console.error('Failed to retrieve ticket rating:', error)
    res.status(500).json({
      success: false,
      message: 'Unable to retrieve ticket rating',
    })
  }
})

/**
 * POST /api/tickets/:ticketId/rating
 * Submit a 1-5 star customer satisfaction rating for the assigned support agent.
 */
ticketRatingsRouter.post(
  '/:ticketId/rating',
  authenticate,
  requireRole(UserRole.customer),
  async (req, res) => {
    const parsed = createRatingSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: 'Invalid rating data',
        errors: parsed.error.issues.map(({ path, message }) => ({
          field: path.join('.'),
          message,
        })),
      })
      return
    }

    const ticketId = Array.isArray(req.params.ticketId) ? req.params.ticketId[0] : req.params.ticketId

    try {
      const ticket = await findTicketForRating(ticketId)
      if (!ticket) {
        res.status(404).json({ success: false, message: 'Ticket not found' })
        return
      }

      if (ticket.customerId !== req.user!.id) {
        res.status(403).json({
          success: false,
          message: 'You can only rate your own tickets',
        })
        return
      }

      if (ticket.status !== TicketStatus.resolved && ticket.status !== TicketStatus.closed) {
        res.status(400).json({
          success: false,
          message: 'Only resolved or closed tickets can be rated',
        })
        return
      }

      if (!ticket.assigneeId) {
        res.status(400).json({
          success: false,
          message: 'Cannot rate a ticket that does not have an assigned support agent',
        })
        return
      }

      const existing = await prisma.ticketRating.findUnique({
        where: { ticketId: ticket.id },
        select: { id: true },
      })

      if (existing) {
        res.status(409).json({
          success: false,
          message: 'This ticket has already been rated',
        })
        return
      }

      const created = await prisma.$transaction(async (tx) => {
        const ratingRecord = await tx.ticketRating.create({
          data: {
            ticketId: ticket.id,
            customerId: req.user!.id,
            agentId: ticket.assigneeId!,
            rating: parsed.data.rating,
            comment: parsed.data.comment,
          },
          select: {
            id: true,
            ticketId: true,
            rating: true,
            comment: true,
            createdAt: true,
            updatedAt: true,
            agent: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        })

        await tx.auditLog.create({
          data: {
            ticketId: ticket.id,
            userId: req.user!.id,
            action: 'ticket.rated',
            details: JSON.stringify({
              ratingId: ratingRecord.id,
              agentId: ticket.assigneeId,
              rating: ratingRecord.rating,
            }),
          },
        })

        return ratingRecord
      })

      res.status(201).json({
        success: true,
        message: 'Rating submitted successfully',
        data: { rating: created },
      })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        res.status(409).json({
          success: false,
          message: 'This ticket has already been rated',
        })
        return
      }

      console.error('Failed to submit ticket rating:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to submit ticket rating',
      })
    }
  },
)

export default ticketRatingsRouter
