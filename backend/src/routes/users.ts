import argon2 from 'argon2'
import { Prisma, UserRole } from '@prisma/client'
import { Router } from 'express'
import { z } from 'zod'
import { authenticate, requireRole } from '../middleware/authenticate.js'
import { prisma } from '../lib/prisma.js'
import { closeTicketEventConnections } from '../lib/ticketEvents.js'

const listAgentsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  departmentId: z.string().trim().optional().transform((v) => (v && v.length > 0 ? v : undefined)),
  role: z.enum(['agent', 'department_head', 'all']).optional(),
  includeInactive: z
    .preprocess((val) => {
      if (typeof val === 'string') return val === 'true' || val === '1'
      return Boolean(val)
    }, z.boolean())
    .optional(),
  status: z.enum(['all', 'active', 'inactive']).optional(),
  includeDepartment: z
    .preprocess((val) => {
      if (typeof val === 'string') return val === 'true' || val === '1'
      return Boolean(val)
    }, z.boolean())
    .optional(),
})

const listCustomersSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().optional(),
  status: z.enum(['all', 'active', 'inactive']).optional(),
})

const updateUserStatusSchema = z.object({
  isActive: z.boolean(),
})

const createAgentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(255).transform((email) => email.toLowerCase()),
  password: z.string().min(12).max(128),
  departmentId: z.string().trim().min(1).max(191).optional().nullable(),
})

const resetAgentPasswordSchema = z.object({
  password: z.string().min(12).max(128),
})

const usersRouter = Router()

usersRouter.post(
  '/agents',
  authenticate,
  requireRole(UserRole.admin),
  async (req, res) => {
    const parsed = createAgentSchema.safeParse(req.body)

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: 'Invalid agent details',
        errors: parsed.error.issues.map(({ path, message }) => ({
          field: path.join('.'),
          message,
        })),
      })
      return
    }

    try {
      const passwordHash = await argon2.hash(parsed.data.password, {
        type: argon2.argon2id,
      })
      const agent = await prisma.$transaction(async (transaction) => {
        const createdAgent = await transaction.user.create({
          data: {
            name: parsed.data.name,
            email: parsed.data.email,
            passwordHash,
            role: UserRole.agent,
            ...(parsed.data.departmentId ? { departmentId: parsed.data.departmentId } : {}),
          },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
          },
        })

        await transaction.auditLog.create({
          data: {
            userId: req.user!.id,
            action: 'user.agent_created',
            details: JSON.stringify({ agentId: createdAgent.id }),
          },
        })

        return createdAgent
      })

      res.status(201).json({
        success: true,
        data: { agent },
      })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        res.status(409).json({
          success: false,
          message: 'An account with this email already exists',
        })
        return
      }

      console.error('Agent creation failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to create agent',
      })
    }
  },
)

usersRouter.patch(
  '/agents/:agentId/password',
  authenticate,
  requireRole(UserRole.admin),
  async (req, res) => {
    const agentId = req.params.agentId

    if (typeof agentId !== 'string') {
      res.status(400).json({ success: false, message: 'Invalid agent ID' })
      return
    }

    const parsed = resetAgentPasswordSchema.safeParse(req.body)

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: 'Invalid password reset details',
        errors: parsed.error.issues.map(({ path, message }) => ({
          field: path.join('.'),
          message,
        })),
      })
      return
    }

    try {
      const passwordHash = await argon2.hash(parsed.data.password, {
        type: argon2.argon2id,
      })
      const result = await prisma.$transaction(async (transaction) => {
        const existingAgent = await transaction.user.findFirst({
          where: { id: agentId, role: { in: [UserRole.agent, UserRole.department_head] } },
          select: { id: true },
        })

        if (!existingAgent) return { kind: 'not_found' as const }

        await transaction.user.update({
          where: { id: existingAgent.id },
          data: { passwordHash },
        })
        await transaction.session.deleteMany({
          where: { userId: existingAgent.id },
        })
        await transaction.auditLog.create({
          data: {
            userId: req.user!.id,
            action: 'user.agent_password_reset',
            details: JSON.stringify({ agentId: existingAgent.id }),
          },
        })

        return { kind: 'reset' as const }
      })

      if (result.kind === 'not_found') {
        res.status(404).json({ success: false, message: 'Agent not found' })
        return
      }

      closeTicketEventConnections(agentId)
      res.status(200).json({
        success: true,
        message: 'Agent password reset; existing sessions were revoked',
      })
    } catch (error) {
      console.error('Agent password reset failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to reset agent password',
      })
    }
  },
)

usersRouter.get(
  '/agents',
  authenticate,
  requireRole(UserRole.admin, UserRole.head, UserRole.department_head),
  async (req, res) => {
    const parsed = listAgentsSchema.safeParse(req.query)

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: 'Invalid agent list options',
        errors: parsed.error.issues.map(({ path, message }) => ({
          field: path.join('.'),
          message,
        })),
      })
      return
    }

    try {
      const { page, pageSize, search, includeInactive, status, departmentId, includeDepartment, role } = parsed.data
      const shouldIncludeInactive = Boolean(includeInactive || status === 'all')
      const withDept = Boolean(includeDepartment || departmentId)

      let deptFilter: Prisma.UserWhereInput = {}
      let roleFilter: Prisma.UserWhereInput['role'] = UserRole.agent

      if (role === 'all') {
        roleFilter = { in: [UserRole.agent, UserRole.department_head] }
      } else if (role === 'department_head') {
        roleFilter = UserRole.department_head
      } else if (role === 'agent') {
        roleFilter = UserRole.agent
      } else if (req.user!.role === UserRole.department_head) {
        const user = await prisma.user.findUnique({
          where: { id: req.user!.id },
          select: { departmentId: true, headedDepartment: { select: { id: true } } },
        })
        const myDeptId = user?.headedDepartment?.id ?? user?.departmentId
        if (departmentId === 'none' || departmentId === 'unassigned') {
          deptFilter = { departmentId: null }
        } else {
          deptFilter = { departmentId: myDeptId ?? '__none__' }
        }
        roleFilter = { in: [UserRole.agent, UserRole.department_head] }
      } else if (departmentId) {
        deptFilter = { departmentId: departmentId === 'none' || departmentId === 'unassigned' ? null : departmentId }
        roleFilter = { in: [UserRole.agent, UserRole.department_head] }
      }

      const where: Prisma.UserWhereInput = {
        role: roleFilter,
        ...deptFilter,
        ...(status === 'inactive'
          ? { isActive: false }
          : shouldIncludeInactive
          ? {}
          : { isActive: true }),
        ...(search
          ? {
              OR: [
                { name: { contains: search } },
                { email: { contains: search } },
              ],
            }
          : {}),
      }

      const deptFields = withDept
        ? {
            departmentId: true,
            department: {
              select: {
                id: true,
                name: true,
              },
            },
          }
        : {}

      const select = shouldIncludeInactive || status
        ? {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
            ...deptFields,
          }
        : {
            id: true,
            name: true,
            email: true,
            ...deptFields,
          }

      const [agents, total] = await prisma.$transaction([
        prisma.user.findMany({
          where,
          select,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.user.count({ where }),
      ])

      res.status(200).json({
        success: true,
        data: {
          agents,
          pagination: {
            page,
            pageSize,
            total,
            totalPages: Math.ceil(total / pageSize),
          },
        },
      })
    } catch (error) {
      console.error('Agent directory lookup failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to list agents',
      })
    }
  },
)

usersRouter.get(
  '/customers',
  authenticate,
  requireRole(UserRole.admin),
  async (req, res) => {
    const parsed = listCustomersSchema.safeParse(req.query)

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: 'Invalid customer list options',
        errors: parsed.error.issues.map(({ path, message }) => ({
          field: path.join('.'),
          message,
        })),
      })
      return
    }

    try {
      const { page, pageSize, search, status } = parsed.data
      const where: Prisma.UserWhereInput = {
        role: UserRole.customer,
        ...(status === 'active'
          ? { isActive: true }
          : status === 'inactive'
          ? { isActive: false }
          : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search } },
                { email: { contains: search } },
              ],
            }
          : {}),
      }

      const [customers, total] = await prisma.$transaction([
        prisma.user.findMany({
          where,
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
            createdAt: true,
            _count: {
              select: {
                tickets: true,
              },
            },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.user.count({ where }),
      ])

      res.status(200).json({
        success: true,
        data: {
          customers,
          pagination: {
            page,
            pageSize,
            total,
            totalPages: Math.ceil(total / pageSize),
          },
        },
      })
    } catch (error) {
      console.error('Customer directory lookup failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to list customers',
      })
    }
  },
)

usersRouter.patch(
  '/:userId/status',
  authenticate,
  requireRole(UserRole.admin),
  async (req, res) => {
    const userId = req.params.userId

    if (typeof userId !== 'string') {
      res.status(400).json({ success: false, message: 'Invalid user ID' })
      return
    }

    const parsed = updateUserStatusSchema.safeParse(req.body)

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: 'Invalid account status',
        errors: parsed.error.issues.map(({ path, message }) => ({
          field: path.join('.'),
          message,
        })),
      })
      return
    }

    if (userId === req.user!.id && !parsed.data.isActive) {
      res.status(409).json({
        success: false,
        message: 'You cannot deactivate your own account',
      })
      return
    }

    try {
      const result = await prisma.$transaction(async (transaction) => {
        const existingUser = await transaction.user.findFirst({
          where: { id: userId },
          select: { id: true, role: true, isActive: true },
        })

        if (!existingUser) return { kind: 'not_found' as const }

        if (existingUser.isActive === parsed.data.isActive) {
          return {
            kind: 'unchanged' as const,
            user: { id: existingUser.id, role: existingUser.role, isActive: existingUser.isActive },
          }
        }

        if (
          existingUser.role === UserRole.admin &&
          existingUser.isActive &&
          !parsed.data.isActive
        ) {
          const activeAdminCount = await transaction.user.count({
            where: { role: UserRole.admin, isActive: true },
          })

          if (activeAdminCount <= 1) return { kind: 'last_admin' as const }
        }

        const user = await transaction.user.update({
          where: { id: userId },
          data: { isActive: parsed.data.isActive },
          select: { id: true, role: true, isActive: true },
        })

        if (!parsed.data.isActive) {
          await transaction.session.deleteMany({
            where: { userId },
          })
        }

        await transaction.auditLog.create({
          data: {
            userId: req.user!.id,
            action: parsed.data.isActive ? 'user.activated' : 'user.deactivated',
            details: JSON.stringify({
              targetUserId: userId,
              role: user.role,
            }),
          },
        })

        return { kind: 'updated' as const, user }
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })

      if (result.kind === 'not_found') {
        res.status(404).json({ success: false, message: 'User not found' })
        return
      }

      if (result.kind === 'last_admin') {
        res.status(409).json({
          success: false,
          message: 'The last active admin cannot be deactivated',
        })
        return
      }

      if (result.kind === 'updated' && !result.user.isActive) {
        closeTicketEventConnections(userId)
      }

      res.status(200).json({
        success: true,
        data: { user: result.user },
      })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        res.status(409).json({
          success: false,
          message: 'Account changed concurrently; please retry',
        })
        return
      }

      console.error('User status update failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to update user status',
      })
    }
  },
)

export default usersRouter
