import express from 'express'
import cors from 'cors'
import { getCorsOptions } from './lib/cors.js'
import { prisma } from './lib/prisma.js'
import { apiErrorHandler } from './middleware/jsonBodyErrors.js'
import auditLogsRouter from './routes/auditLogs.js'
import authRouter from './routes/auth.js'
import departmentsRouter from './routes/departments.js'
import eventsRouter from './routes/events.js'
import ticketsRouter from './routes/tickets.js'
import ticketRatingsRouter from './routes/ticketRatings.js'
import { attachmentsRouter } from './routes/attachments.js'
import { publicRouter } from './routes/publicTickets.js'
import usersRouter from './routes/users.js'
import { knowledgeBaseRouter } from './routes/knowledgeBase.js'
import reportsRouter from './routes/reports.js'
import companySettingsRouter from './routes/companySettings.js'

const app = express()

app.use(cors(getCorsOptions()))
app.use(express.json())
app.use('/api/public', publicRouter)
app.use('/api/auth', authRouter)
app.use('/api/departments', departmentsRouter)
app.use('/api/events', eventsRouter)
app.use('/api/tickets', attachmentsRouter)
app.use('/api/tickets', ticketRatingsRouter)
app.use('/api/tickets', ticketsRouter)
app.use('/api/users', usersRouter)
app.use('/api/audit-logs', auditLogsRouter)
app.use('/api/knowledge-base', knowledgeBaseRouter)
app.use('/api/reports', reportsRouter)
app.use('/api/company', companySettingsRouter)

app.get('/', (_req, res) => {
  res.json({
    message: 'Welcome to the Mela Desk API',
    status: 'running',
  })
})

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`

    res.status(200).json({
      success: true,
      message: 'Mela Desk API is healthy',
      dependencies: {
        database: 'connected',
      },
    })
  } catch (error) {
    console.error('Mela Desk database health check failed:', error)
    res.status(503).json({
      success: false,
      message: 'Mela Desk API database is unavailable',
      dependencies: {
        database: 'disconnected',
      },
    })
  }
})

app.use((_req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found',
  })
})

app.use(apiErrorHandler)

export default app
