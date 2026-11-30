import fs from 'node:fs'
import { prisma } from './prisma.js'

export const DEFAULT_COMPANY_SETTINGS = {
  companyName: 'MelaDesk',
  address: 'Dire Dawa, Sabian',
  contactEmail: null as string | null,
  contactPhone: null as string | null,
}

export interface PublicCompanySettings {
  companyName: string
  address: string | null
  contactEmail: string | null
  contactPhone: string | null
  hasLogo: boolean
  logoUrl: string | null
  updatedAt: string | null
}

type CompanySettingsRecord = {
  id: number
  companyName: string
  address: string | null
  contactEmail: string | null
  contactPhone: string | null
  logoFilename: string | null
  logoMimeType: string | null
  logoStoragePath: string | null
  updatedAt: Date
}

export function formatCompanySettings(row: CompanySettingsRecord | null): PublicCompanySettings {
  if (!row) {
    return {
      ...DEFAULT_COMPANY_SETTINGS,
      hasLogo: false,
      logoUrl: null,
      updatedAt: null,
    }
  }

  const hasLogo = Boolean(row.logoStoragePath && fs.existsSync(row.logoStoragePath))
  const version = row.updatedAt instanceof Date ? row.updatedAt.getTime() : Date.now()

  return {
    companyName: row.companyName || DEFAULT_COMPANY_SETTINGS.companyName,
    address: row.address ?? null,
    contactEmail: row.contactEmail ?? null,
    contactPhone: row.contactPhone ?? null,
    hasLogo,
    logoUrl: hasLogo ? `/api/company/logo?v=${version}` : null,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : null,
  }
}

/**
 * Fetches the authoritative company profile, falling back to default MelaDesk
 * branding if no record has been persisted yet.
 */
export async function getCompanySettings(): Promise<PublicCompanySettings> {
  const row = await prisma.companySettings.findUnique({
    where: { id: 1 },
  })
  return formatCompanySettings(row)
}

/**
 * Safe helper for email templates so notification delivery never fails
 * if company settings lookup is unavailable.
 */
export async function getCompanyProfileForEmail(): Promise<{
  companyName: string
  address: string | null
  contactEmail: string | null
  contactPhone: string | null
}> {
  try {
    const row = await prisma.companySettings.findUnique({
      where: { id: 1 },
      select: {
        companyName: true,
        address: true,
        contactEmail: true,
        contactPhone: true,
      },
    })

    if (!row) {
      return { ...DEFAULT_COMPANY_SETTINGS }
    }

    return {
      companyName: row.companyName || DEFAULT_COMPANY_SETTINGS.companyName,
      address: row.address ?? null,
      contactEmail: row.contactEmail ?? null,
      contactPhone: row.contactPhone ?? null,
    }
  } catch {
    return { ...DEFAULT_COMPANY_SETTINGS }
  }
}
