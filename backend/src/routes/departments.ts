import { Prisma, UserRole } from '@prisma/client'
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { authenticate, requireRole } from '../middleware/authenticate.js'

const cleanOptionalString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((val) => {
      if (val === undefined) return undefined
      if (val === null || val === '') return null
      return val
    })

const createDepartmentSchema = z.object({
  name: z.string().trim().min(1, 'Department name is required').max(120),
  description: cleanOptionalString(2000),
  headId: cleanOptionalString(191),
})

const updateDepartmentSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: cleanOptionalString(2000),
  headId: cleanOptionalString(191),
})

const addMemberSchema = z.object({
  userId: z.string().trim().min(1).max(191),
})

const listDepartmentsSchema = z.object({
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})

const departmentSelect = {
  id: true,
  name: true,
  description: true,
  headId: true,
  createdAt: true,
  updatedAt: true,
  head: {
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
    },
  },
  _count: {
    select: {
      members: true,
      tickets: true,
    },
  },
} as const

const departmentsRouter = Router()

/**
 * Helper to resolve the department for a Department Head
 */
async function resolveDeptHeadDepartmentId(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      departmentId: true,
      headedDepartment: { select: { id: true } },
    },
  })
  return user?.headedDepartment?.id ?? user?.departmentId ?? null
}

// --------------------------------------------------------------------------
// 1. GET /api/departments/my - Department Head's own department details & stats
// --------------------------------------------------------------------------
departmentsRouter.get(
  '/my',
  authenticate,
  requireRole(UserRole.department_head),
  async (req, res) => {
    try {
      const myDeptId = await resolveDeptHeadDepartmentId(req.user!.id)

      if (!myDeptId) {
        res.status(404).json({
          success: false,
          message: 'No department assigned to this department head',
        })
        return
      }

      const department = await prisma.department.findUnique({
        where: { id: myDeptId },
        include: {
          head: {
            select: { id: true, name: true, email: true, role: true, isActive: true },
          },
          members: {
            where: { isActive: true },
            select: { id: true, name: true, email: true, role: true, isActive: true },
            orderBy: { name: 'asc' },
          },
        },
      })

      if (!department) {
        res.status(404).json({
          success: false,
          message: 'Department not found',
        })
        return
      }

      // Compute ticket stats for this department
      const ticketCounts = await prisma.ticket.groupBy({
        by: ['status'],
        where: { departmentId: myDeptId },
        _count: { status: true },
      })

      const statusMap: Record<string, number> = {
        open: 0,
        in_progress: 0,
        pending: 0,
        resolved: 0,
        closed: 0,
      }
      for (const item of ticketCounts) {
        statusMap[item.status] = item._count.status
      }

      const totalTickets = Object.values(statusMap).reduce((a, b) => a + b, 0)

      res.status(200).json({
        success: true,
        data: {
          department,
          workload: {
            total: totalTickets,
            open: statusMap.open,
            inProgress: statusMap.in_progress,
            pending: statusMap.pending,
            resolved: statusMap.resolved,
            closed: statusMap.closed,
          },
        },
      })
    } catch (error) {
      console.error('Department head dashboard lookup failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to retrieve department dashboard',
      })
    }
  },
)

// --------------------------------------------------------------------------
// 2. GET /api/departments/overview - Head / Admin organization-wide overview
// --------------------------------------------------------------------------
departmentsRouter.get(
  '/overview',
  authenticate,
  requireRole(UserRole.admin, UserRole.head),
  async (_req, res) => {
    try {
      const departments = await prisma.department.findMany({
        include: {
          head: {
            select: { id: true, name: true, email: true },
          },
          _count: {
            select: {
              members: true,
              tickets: true,
            },
          },
        },
        orderBy: { name: 'asc' },
      })

      // Get ticket status counts grouped by department
      const deptTicketsGroup = await prisma.ticket.groupBy({
        by: ['departmentId', 'status'],
        _count: { status: true },
      })

      const deptWorkloadMap: Record<string, { open: number; inProgress: number; resolved: number; closed: number }> = {}
      for (const group of deptTicketsGroup) {
        const key = group.departmentId ?? 'unassigned'
        if (!deptWorkloadMap[key]) {
          deptWorkloadMap[key] = { open: 0, inProgress: 0, resolved: 0, closed: 0 }
        }
        if (group.status === 'open') deptWorkloadMap[key].open += group._count.status
        else if (group.status === 'in_progress') deptWorkloadMap[key].inProgress += group._count.status
        else if (group.status === 'resolved') deptWorkloadMap[key].resolved += group._count.status
        else if (group.status === 'closed') deptWorkloadMap[key].closed += group._count.status
      }

      // Organization global ticket counts
      const globalCounts = await prisma.ticket.groupBy({
        by: ['status'],
        _count: { status: true },
      })
      const globalStatusMap: Record<string, number> = {
        open: 0,
        in_progress: 0,
        pending: 0,
        resolved: 0,
        closed: 0,
      }
      for (const item of globalCounts) {
        globalStatusMap[item.status] = item._count.status
      }

      // Department summaries enriched with workload
      const departmentsWithWorkload = departments.map((dept) => ({
        ...dept,
        workload: deptWorkloadMap[dept.id] ?? { open: 0, inProgress: 0, resolved: 0, closed: 0 },
      }))

      // Agent workload overview
      const activeAgents = await prisma.user.findMany({
        where: {
          role: { in: [UserRole.agent, UserRole.department_head] },
          isActive: true,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          department: {
            select: { id: true, name: true },
          },
          _count: {
            select: {
              assignedTickets: {
                where: { status: { in: ['open', 'in_progress'] } },
              },
            },
          },
        },
        orderBy: { name: 'asc' },
      })

      res.status(200).json({
        success: true,
        data: {
          departments: departmentsWithWorkload,
          globalStatus: globalStatusMap,
          totalTickets: Object.values(globalStatusMap).reduce((a, b) => a + b, 0),
          agents: activeAgents.map((ag) => ({
            id: ag.id,
            name: ag.name,
            email: ag.email,
            role: ag.role,
            department: ag.department,
            activeAssignedTickets: ag._count.assignedTickets,
          })),
        },
      })
    } catch (error) {
      console.error('Organization overview lookup failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to retrieve organizational overview',
      })
    }
  },
)

// --------------------------------------------------------------------------
// 3. GET /api/departments - List all departments
// --------------------------------------------------------------------------
departmentsRouter.get(
  '/',
  authenticate,
  requireRole(UserRole.admin, UserRole.head, UserRole.department_head, UserRole.agent),
  async (req, res) => {
    const parsed = listDepartmentsSchema.safeParse(req.query)
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: 'Invalid department search parameters',
      })
      return
    }

    try {
      const { search, page, pageSize } = parsed.data

      let where: Prisma.DepartmentWhereInput = {}

      if (search) {
        where = {
          OR: [
            { name: { contains: search } },
            { description: { contains: search } },
          ],
        }
      }

      const [departments, total] = await prisma.$transaction([
        prisma.department.findMany({
          where,
          select: departmentSelect,
          orderBy: { name: 'asc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.department.count({ where }),
      ])

      res.status(200).json({
        success: true,
        data: {
          departments,
          pagination: {
            page,
            pageSize,
            total,
            totalPages: Math.ceil(total / pageSize),
          },
        },
      })
    } catch (error) {
      console.error('Department listing failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to list departments',
      })
    }
  },
)

// --------------------------------------------------------------------------
// 4. POST /api/departments - Create department (Admin)
// --------------------------------------------------------------------------
departmentsRouter.post(
  '/',
  authenticate,
  requireRole(UserRole.admin),
  async (req, res) => {
    const parsed = createDepartmentSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: 'Invalid department details',
        errors: parsed.error.issues.map(({ path, message }) => ({
          field: path.join('.'),
          message,
        })),
      })
      return
    }

    try {
      const department = await prisma.$transaction(async (tx) => {
        // If headId provided, verify user and clear any other department they might head
        if (parsed.data.headId) {
          const headUser = await tx.user.findFirst({
            where: { id: parsed.data.headId, isActive: true },
            select: { id: true, role: true },
          })
          if (!headUser) {
            throw new Error('INVALID_HEAD')
          }

          // Clear headId from any existing department so unique constraint passes
          if (tx.department.updateMany) {
            await tx.department.updateMany({
              where: { headId: parsed.data.headId },
              data: { headId: null },
            })
          }
        }

        const createdDept = await tx.department.create({
          data: {
            name: parsed.data.name,
            description: parsed.data.description,
            headId: parsed.data.headId ?? null,
          },
          select: departmentSelect,
        })

        // If headId provided, ensure user has department_head role & is assigned as member
        if (parsed.data.headId) {
          await tx.user.update({
            where: { id: parsed.data.headId },
            data: {
              role: UserRole.department_head,
              departmentId: createdDept.id,
            },
          })
        }

        await tx.auditLog.create({
          data: {
            userId: req.user!.id,
            action: 'department.created',
            details: JSON.stringify({
              departmentId: createdDept.id,
              name: createdDept.name,
              headId: createdDept.headId,
            }),
          },
        })

        return createdDept
      })

      res.status(201).json({
        success: true,
        data: { department },
      })
    } catch (error: any) {
      if (error?.message === 'INVALID_HEAD') {
        res.status(422).json({
          success: false,
          message: 'Designated department head must be an active user',
        })
        return
      }

      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const target = Array.isArray(error.meta?.target)
          ? (error.meta?.target as string[]).join(',')
          : String(error.meta?.target || '')
        if (target.includes('name')) {
          res.status(409).json({
            success: false,
            message: `A department with the name "${parsed.data.name}" already exists`,
          })
          return
        }
        res.status(409).json({
          success: false,
          message: 'A department with this name or head already exists',
        })
        return
      }

      console.error('Department creation failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to create department',
      })
    }
  },
)

// --------------------------------------------------------------------------
// 5. GET /api/departments/:id - Get department details
// --------------------------------------------------------------------------
departmentsRouter.get(
  '/:id',
  authenticate,
  requireRole(UserRole.admin, UserRole.head, UserRole.department_head),
  async (req, res) => {
    const id = req.params.id
    if (!id || typeof id !== 'string') {
      res.status(400).json({ success: false, message: 'Invalid department ID' })
      return
    }

    try {
      if (req.user!.role === UserRole.department_head) {
        const myDeptId = await resolveDeptHeadDepartmentId(req.user!.id)
        if (myDeptId !== id) {
          res.status(403).json({
            success: false,
            message: 'You do not have permission to view other departments',
          })
          return
        }
      }

      const department = await prisma.department.findUnique({
        where: { id },
        include: {
          head: {
            select: { id: true, name: true, email: true, role: true, isActive: true },
          },
          members: {
            select: { id: true, name: true, email: true, role: true, isActive: true },
            orderBy: { name: 'asc' },
          },
          _count: {
            select: {
              members: true,
              tickets: true,
            },
          },
        },
      })

      if (!department) {
        res.status(404).json({ success: false, message: 'Department not found' })
        return
      }

      res.status(200).json({
        success: true,
        data: { department },
      })
    } catch (error) {
      console.error('Department details lookup failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to retrieve department details',
      })
    }
  },
)

// --------------------------------------------------------------------------
// 6. PATCH /api/departments/:id - Update department details (Admin)
// --------------------------------------------------------------------------
departmentsRouter.patch(
  '/:id',
  authenticate,
  requireRole(UserRole.admin),
  async (req, res) => {
    const id = req.params.id
    if (!id || typeof id !== 'string') {
      res.status(400).json({ success: false, message: 'Invalid department ID' })
      return
    }

    const parsed = updateDepartmentSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: 'Invalid department update data',
        errors: parsed.error.issues.map(({ path, message }) => ({
          field: path.join('.'),
          message,
        })),
      })
      return
    }

    try {
      const updatedDepartment = await prisma.$transaction(async (tx) => {
        const existingDept = await tx.department.findUnique({
          where: { id },
          select: { id: true, name: true, headId: true },
        })

        if (!existingDept) return null

        if (parsed.data.headId !== undefined && parsed.data.headId !== null) {
          const headUser = await tx.user.findFirst({
            where: { id: parsed.data.headId, isActive: true },
            select: { id: true },
          })
          if (!headUser) throw new Error('INVALID_HEAD')

          // Clear headId from any other department so unique constraint passes
          if (tx.department.updateMany) {
            await tx.department.updateMany({
              where: { headId: parsed.data.headId, id: { not: id } },
              data: { headId: null },
            })
          }
        }

        const dept = await tx.department.update({
          where: { id },
          data: {
            ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
            ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
            ...(parsed.data.headId !== undefined ? { headId: parsed.data.headId } : {}),
          },
          select: departmentSelect,
        })

        // If head changed to a new user
        if (parsed.data.headId && parsed.data.headId !== existingDept.headId) {
          await tx.user.update({
            where: { id: parsed.data.headId },
            data: {
              role: UserRole.department_head,
              departmentId: id,
            },
          })
        }

        // If previous head was replaced or removed, revert their role if they don't head another department
        if (existingDept.headId && existingDept.headId !== parsed.data.headId) {
          const otherHeaded = await tx.department.findFirst({
            where: { headId: existingDept.headId, id: { not: id } },
            select: { id: true },
          })
          if (!otherHeaded) {
            await tx.user.update({
              where: { id: existingDept.headId },
              data: { role: UserRole.agent },
            })
          }
        }

        await tx.auditLog.create({
          data: {
            userId: req.user!.id,
            action: 'department.updated',
            details: JSON.stringify({
              departmentId: id,
              changes: parsed.data,
            }),
          },
        })

        return dept
      })

      if (!updatedDepartment) {
        res.status(404).json({ success: false, message: 'Department not found' })
        return
      }

      res.status(200).json({
        success: true,
        data: { department: updatedDepartment },
      })
    } catch (error: any) {
      if (error?.message === 'INVALID_HEAD') {
        res.status(422).json({
          success: false,
          message: 'Designated department head must be an active user',
        })
        return
      }

      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const target = Array.isArray(error.meta?.target)
          ? (error.meta?.target as string[]).join(',')
          : String(error.meta?.target || '')
        if (target.includes('name')) {
          res.status(409).json({
            success: false,
            message: `A department with the name "${parsed.data.name}" already exists`,
          })
          return
        }
        res.status(409).json({
          success: false,
          message: 'A department with this name or head already exists',
        })
        return
      }

      console.error('Department update failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to update department',
      })
    }
  },
)

// --------------------------------------------------------------------------
// 7. DELETE /api/departments/:id - Safely delete department (Admin)
// --------------------------------------------------------------------------
departmentsRouter.delete(
  '/:id',
  authenticate,
  requireRole(UserRole.admin),
  async (req, res) => {
    const rawId = req.params.id
    const id = Array.isArray(rawId) ? rawId[0] : rawId
    if (!id || typeof id !== 'string') {
      res.status(400).json({ success: false, message: 'Invalid department ID' })
      return
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.department.findUnique({
          where: { id },
          select: {
            id: true,
            name: true,
            headId: true,
            _count: {
              select: {
                members: true,
                tickets: true,
              },
            },
          },
        })

        if (!existing) return { kind: 'not_found' as const }

        // Block deletion if department has active agents or tickets
        const memberCount = existing._count?.members ?? 0
        const ticketCount = existing._count?.tickets ?? 0
        if (memberCount > 0 || ticketCount > 0) {
          const reasons: string[] = []
          if (memberCount > 0) {
            reasons.push(`${memberCount} assigned agent${memberCount > 1 ? 's' : ''}`)
          }
          if (ticketCount > 0) {
            reasons.push(`${ticketCount} ticket${ticketCount > 1 ? 's' : ''}`)
          }
          return {
            kind: 'blocked' as const,
            message: `Cannot delete department "${existing.name}" because it still has ${reasons.join(' and ')}. Please reassign or remove all agents and tickets before deleting this department.`,
          }
        }

        // Safe disassociation of any remaining users, tickets, or articles
        await tx.user.updateMany({
          where: { departmentId: id },
          data: { departmentId: null },
        })

        if (existing.headId) {
          await tx.user.updateMany({
            where: { id: existing.headId },
            data: { role: UserRole.agent },
          })
        }

        await tx.ticket.updateMany({
          where: { departmentId: id },
          data: { departmentId: null },
        })

        if (tx.article) {
          await tx.article.updateMany({
            where: { departmentId: id },
            data: { departmentId: null },
          })
        }

        await tx.department.delete({
          where: { id },
        })

        await tx.auditLog.create({
          data: {
            userId: req.user!.id,
            action: 'department.deleted',
            details: JSON.stringify({
              departmentId: id,
              name: existing.name,
            }),
          },
        })

        return { kind: 'deleted' as const, existing }
      })

      if (result.kind === 'not_found') {
        res.status(404).json({ success: false, message: 'Department not found' })
        return
      }

      if (result.kind === 'blocked') {
        res.status(409).json({
          success: false,
          message: result.message,
        })
        return
      }

      res.status(200).json({
        success: true,
        message: 'Department deleted successfully',
      })
    } catch (error) {
      console.error('Department deletion failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to delete department',
      })
    }
  },
)

// --------------------------------------------------------------------------
// 8. GET /api/departments/:id/members - View department members
// --------------------------------------------------------------------------
departmentsRouter.get(
  '/:id/members',
  authenticate,
  requireRole(UserRole.admin, UserRole.head, UserRole.department_head),
  async (req, res) => {
    const id = req.params.id
    if (!id || typeof id !== 'string') {
      res.status(400).json({ success: false, message: 'Invalid department ID' })
      return
    }

    try {
      if (req.user!.role === UserRole.department_head) {
        const myDeptId = await resolveDeptHeadDepartmentId(req.user!.id)
        if (myDeptId !== id) {
          res.status(403).json({
            success: false,
            message: 'You do not have permission to view members of other departments',
          })
          return
        }
      }

      const members = await prisma.user.findMany({
        where: { departmentId: id },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
          createdAt: true,
        },
        orderBy: { name: 'asc' },
      })

      res.status(200).json({
        success: true,
        data: { members },
      })
    } catch (error) {
      console.error('Department members lookup failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to list department members',
      })
    }
  },
)

// --------------------------------------------------------------------------
// 9. POST /api/departments/:id/members - Add agent/member to department
// --------------------------------------------------------------------------
departmentsRouter.post(
  '/:id/members',
  authenticate,
  requireRole(UserRole.admin, UserRole.department_head),
  async (req, res) => {
    const rawId = req.params.id
    const id = Array.isArray(rawId) ? rawId[0] : rawId
    if (!id || typeof id !== 'string') {
      res.status(400).json({ success: false, message: 'Invalid department ID' })
      return
    }

    const parsed = addMemberSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: 'Invalid member details',
      })
      return
    }

    try {
      if (req.user!.role === UserRole.department_head) {
        const myDeptId = await resolveDeptHeadDepartmentId(req.user!.id)
        if (myDeptId !== id) {
          res.status(403).json({
            success: false,
            message: 'You do not have permission to manage members of other departments',
          })
          return
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        const department = await tx.department.findUnique({
          where: { id },
          select: { id: true, name: true, headId: true },
        })
        if (!department) return { kind: 'department_not_found' as const }

        const user = await tx.user.findFirst({
          where: { id: parsed.data.userId },
          select: { id: true, name: true, role: true, isActive: true, departmentId: true },
        })
        if (!user || !user.isActive) {
          return { kind: 'user_not_found' as const }
        }

        if (user.role !== UserRole.agent && user.role !== UserRole.department_head) {
          return { kind: 'invalid_role' as const }
        }

        if (user.departmentId === id) {
          return { kind: 'already_member' as const }
        }

        if (req.user!.role === UserRole.department_head && user.departmentId !== null) {
          return { kind: 'cross_department_forbidden' as const }
        }

        const shouldBeHead = department.headId === user.id
        await tx.user.update({
          where: { id: user.id },
          data: {
            departmentId: id,
            ...(user.role === UserRole.department_head && !shouldBeHead ? { role: UserRole.agent } : {}),
            ...(shouldBeHead ? { role: UserRole.department_head } : {}),
          },
        })

        await tx.auditLog.create({
          data: {
            userId: req.user!.id,
            action: 'department.member_added',
            details: JSON.stringify({
              departmentId: id,
              userId: user.id,
              previousDepartmentId: user.departmentId,
            }),
          },
        })

        return { kind: 'added' as const, department, user }
      })

      if (result.kind === 'department_not_found') {
        res.status(404).json({ success: false, message: 'Department not found' })
        return
      }

      if (result.kind === 'user_not_found') {
        res.status(404).json({
          success: false,
          message: 'Active agent user not found',
        })
        return
      }

      if (result.kind === 'invalid_role') {
        res.status(422).json({
          success: false,
          message: 'Only agents can be assigned to departments',
        })
        return
      }

      if (result.kind === 'already_member') {
        res.status(409).json({
          success: false,
          message: 'Agent is already assigned to this department',
        })
        return
      }

      if (result.kind === 'cross_department_forbidden') {
        res.status(403).json({
          success: false,
          message: 'Department heads can only add unassigned agents. Reassignments between departments must be authorized by an Administrator',
        })
        return
      }

      res.status(200).json({
        success: true,
        message: `${result.user.name} added to ${result.department.name}`,
      })
    } catch (error) {
      console.error('Department member add failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to add member to department',
      })
    }
  },
)

// --------------------------------------------------------------------------
// 10. DELETE /api/departments/:id/members/:userId - Remove member
// --------------------------------------------------------------------------
departmentsRouter.delete(
  '/:id/members/:userId',
  authenticate,
  requireRole(UserRole.admin, UserRole.department_head),
  async (req, res) => {
    const rawId = req.params.id
    const id = Array.isArray(rawId) ? rawId[0] : rawId
    const rawUserId = req.params.userId
    const userId = Array.isArray(rawUserId) ? rawUserId[0] : rawUserId

    if (typeof id !== 'string' || typeof userId !== 'string') {
      res.status(400).json({ success: false, message: 'Invalid request parameters' })
      return
    }

    try {
      if (req.user!.role === UserRole.department_head) {
        const myDeptId = await resolveDeptHeadDepartmentId(req.user!.id)
        if (myDeptId !== id) {
          res.status(403).json({
            success: false,
            message: 'You do not have permission to manage members of other departments',
          })
          return
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        const department = await tx.department.findUnique({
          where: { id },
          select: { id: true, name: true, headId: true },
        })
        if (!department) return { kind: 'department_not_found' as const }

        const user = await tx.user.findFirst({
          where: { id: userId, departmentId: id },
          select: { id: true, name: true, role: true },
        })
        if (!user) return { kind: 'not_member' as const }

        // If user is designated department head:
        if (department.headId === user.id) {
          if (req.user!.role === UserRole.department_head) {
            return { kind: 'cannot_remove_head' as const }
          }
          // Admin removing head clears headId on department
          await tx.department.update({
            where: { id },
            data: { headId: null },
          })
        }

        await tx.user.update({
          where: { id: user.id },
          data: {
            departmentId: null,
            ...(department.headId === user.id || user.role === UserRole.department_head ? { role: UserRole.agent } : {}),
          },
        })

        await tx.auditLog.create({
          data: {
            userId: req.user!.id,
            action: 'department.member_removed',
            details: JSON.stringify({
              departmentId: id,
              userId: user.id,
            }),
          },
        })

        return { kind: 'removed' as const, department, user }
      })

      if (result.kind === 'department_not_found') {
        res.status(404).json({ success: false, message: 'Department not found' })
        return
      }

      if (result.kind === 'not_member') {
        res.status(404).json({ success: false, message: 'User is not a member of this department' })
        return
      }

      if (result.kind === 'cannot_remove_head') {
        res.status(403).json({
          success: false,
          message: 'Department Heads cannot remove the designated Department Head',
        })
        return
      }

      res.status(200).json({
        success: true,
        message: `${result.user.name} removed from ${result.department.name}`,
      })
    } catch (error) {
      console.error('Department member removal failed:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to remove member from department',
      })
    }
  },
)

export default departmentsRouter
