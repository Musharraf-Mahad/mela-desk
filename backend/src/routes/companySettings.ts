import fs from 'node:fs'
import { Router } from 'express'
import { UserRole } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../lib/prisma.js'
import { authenticate, requireRole } from '../middleware/authenticate.js'
import {
  DEFAULT_COMPANY_SETTINGS,
  formatCompanySettings,
  getCompanySettings,
} from '../lib/companySettings.js'
import {
  parseMultipartFormData,
  removeAttachmentFile,
  saveLogoFile,
} from '../lib/fileStorage.js'

const updateCompanySettingsSchema = z.object({
  companyName: z
    .string()
    .trim()
    .min(1, 'Company name is required')
    .max(120, 'Company name must be 120 characters or fewer'),
  address: z
    .string()
    .trim()
    .max(255, 'Address must be 255 characters or fewer')
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null)),
  contactEmail: z
    .union([
      z.literal(''),
      z.string().trim().email('Invalid contact email address').max(255),
    ])
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val.toLowerCase() : null)),
  contactPhone: z
    .string()
    .trim()
    .max(50, 'Contact phone must be 50 characters or fewer')
    .regex(/^[+\d\s().-]*$/, 'Contact phone contains invalid characters')
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null)),
})

const companySettingsRouter = Router()

/**
 * GET /api/company
 * Public endpoint returning non-sensitive company branding and contact information.
 */
companySettingsRouter.get('/', async (_req, res) => {
  try {
    const settings = await getCompanySettings()
    res.status(200).json({
      success: true,
      data: { settings },
    })
  } catch (error) {
    console.error('Failed to retrieve company settings:', error)
    res.status(500).json({
      success: false,
      message: 'Unable to retrieve company settings',
    })
  }
})

/**
 * GET /api/company/logo
 * Public endpoint serving the configured company logo image.
 */
companySettingsRouter.get('/logo', async (_req, res) => {
  try {
    const row = await prisma.companySettings.findUnique({
      where: { id: 1 },
      select: {
        logoStoragePath: true,
        logoMimeType: true,
        logoFilename: true,
      },
    })

    if (!row?.logoStoragePath || !row.logoMimeType || !fs.existsSync(row.logoStoragePath)) {
      res.status(404).json({
        success: false,
        message: 'Company logo not found',
      })
      return
    }

    res.setHeader('Content-Type', row.logoMimeType)
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(row.logoFilename || 'logo')}"`)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'public, max-age=300')

    fs.createReadStream(row.logoStoragePath).pipe(res)
  } catch (error) {
    console.error('Failed to serve company logo:', error)
    res.status(500).json({
      success: false,
      message: 'Unable to retrieve company logo',
    })
  }
})

/**
 * PUT /api/company
 * Admin-only endpoint to update company profile details.
 */
companySettingsRouter.put(
  '/',
  authenticate,
  requireRole(UserRole.admin),
  async (req, res) => {
    const parsed = updateCompanySettingsSchema.safeParse(req.body)

    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: 'Invalid company settings',
        errors: parsed.error.issues.map(({ path, message }) => ({
          field: path.join('.'),
          message,
        })),
      })
      return
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const record = await tx.companySettings.upsert({
          where: { id: 1 },
          create: {
            id: 1,
            companyName: parsed.data.companyName,
            address: parsed.data.address,
            contactEmail: parsed.data.contactEmail,
            contactPhone: parsed.data.contactPhone,
          },
          update: {
            companyName: parsed.data.companyName,
            address: parsed.data.address,
            contactEmail: parsed.data.contactEmail,
            contactPhone: parsed.data.contactPhone,
          },
        })

        await tx.auditLog.create({
          data: {
            userId: req.user!.id,
            action: 'company_settings.updated',
            details: JSON.stringify({
              companyName: record.companyName,
              address: record.address,
              contactEmail: record.contactEmail,
              contactPhone: record.contactPhone,
            }),
          },
        })

        return record
      })

      res.status(200).json({
        success: true,
        message: 'Company settings updated successfully',
        data: { settings: formatCompanySettings(updated) },
      })
    } catch (error) {
      console.error('Failed to update company settings:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to update company settings',
      })
    }
  },
)

/**
 * POST /api/company/logo
 * Admin-only endpoint to upload or replace the company logo.
 */
companySettingsRouter.post(
  '/logo',
  authenticate,
  requireRole(UserRole.admin),
  async (req, res) => {
    let files
    try {
      const parsed = await parseMultipartFormData(req)
      files = parsed.files
    } catch (error) {
      res.status(400).json({
        success: false,
        message: error instanceof Error ? error.message : 'Invalid multipart form data',
      })
      return
    }

    if (files.length === 0) {
      res.status(400).json({
        success: false,
        message: 'No logo file provided for upload.',
      })
      return
    }

    if (files.length > 1) {
      res.status(400).json({
        success: false,
        message: 'Only one logo file may be uploaded at a time.',
      })
      return
    }

    const saveRes = await saveLogoFile(files[0])
    if (!saveRes.success) {
      res.status(422).json({
        success: false,
        message: saveRes.error,
      })
      return
    }

    try {
      const existing = await prisma.companySettings.findUnique({
        where: { id: 1 },
        select: { logoStoragePath: true },
      })

      const updated = await prisma.$transaction(async (tx) => {
        const record = await tx.companySettings.upsert({
          where: { id: 1 },
          create: {
            id: 1,
            companyName: DEFAULT_COMPANY_SETTINGS.companyName,
            address: DEFAULT_COMPANY_SETTINGS.address,
            logoFilename: saveRes.attachment.originalFilename,
            logoMimeType: saveRes.attachment.mimeType,
            logoStoragePath: saveRes.attachment.storagePath,
          },
          update: {
            logoFilename: saveRes.attachment.originalFilename,
            logoMimeType: saveRes.attachment.mimeType,
            logoStoragePath: saveRes.attachment.storagePath,
          },
        })

        await tx.auditLog.create({
          data: {
            userId: req.user!.id,
            action: 'company_settings.logo_updated',
            details: JSON.stringify({
              logoFilename: record.logoFilename,
              logoMimeType: record.logoMimeType,
            }),
          },
        })

        return record
      })

      if (existing?.logoStoragePath && existing.logoStoragePath !== saveRes.attachment.storagePath) {
        await removeAttachmentFile(existing.logoStoragePath)
      }

      res.status(200).json({
        success: true,
        message: 'Company logo updated successfully',
        data: { settings: formatCompanySettings(updated) },
      })
    } catch (error) {
      await removeAttachmentFile(saveRes.attachment.storagePath)
      console.error('Failed to save company logo:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to update company logo',
      })
    }
  },
)

/**
 * DELETE /api/company/logo
 * Admin-only endpoint to remove the custom company logo and revert to the default icon.
 */
companySettingsRouter.delete(
  '/logo',
  authenticate,
  requireRole(UserRole.admin),
  async (req, res) => {
    try {
      const existing = await prisma.companySettings.findUnique({
        where: { id: 1 },
      })

      if (!existing) {
        res.status(200).json({
          success: true,
          message: 'Company logo removed successfully',
          data: { settings: formatCompanySettings(null) },
        })
        return
      }

      const oldPath = existing.logoStoragePath

      const updated = await prisma.$transaction(async (tx) => {
        const record = await tx.companySettings.update({
          where: { id: 1 },
          data: {
            logoFilename: null,
            logoMimeType: null,
            logoStoragePath: null,
          },
        })

        await tx.auditLog.create({
          data: {
            userId: req.user!.id,
            action: 'company_settings.logo_removed',
          },
        })

        return record
      })

      if (oldPath) {
        await removeAttachmentFile(oldPath)
      }

      res.status(200).json({
        success: true,
        message: 'Company logo removed successfully',
        data: { settings: formatCompanySettings(updated) },
      })
    } catch (error) {
      console.error('Failed to remove company logo:', error)
      res.status(500).json({
        success: false,
        message: 'Unable to remove company logo',
      })
    }
  },
)

export default companySettingsRouter
