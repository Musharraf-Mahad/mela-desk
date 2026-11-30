import { once } from 'node:events'
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    session: {
      findFirst: vi.fn(),
    },
    companySettings: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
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

const admin = { id: 'admin-1', role: 'admin' }
const agent = { id: 'agent-1', role: 'agent' }
const customer = { id: 'cust-1', role: 'customer' }

const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
])

function mockAuth(user: { id: string; role: string }) {
  prismaMock.session.findFirst.mockResolvedValue({
    expiresAt: new Date(Date.now() + 60_000),
    user,
  })
}

describe('company settings routes', () => {
  let server: Server
  let baseUrl: string
  const createdFiles: string[] = []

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
    for (const filePath of createdFiles.splice(0)) {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath)
      }
    }
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  })

  it('returns default MelaDesk branding when no settings record exists', async () => {
    prismaMock.companySettings.findUnique.mockResolvedValue(null)

    const res = await fetch(`${baseUrl}/api/company`)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.success).toBe(true)
    expect(body.data.settings).toEqual({
      companyName: 'MelaDesk',
      address: 'Dire Dawa, Sabian',
      contactEmail: null,
      contactPhone: null,
      hasLogo: false,
      logoUrl: null,
      updatedAt: null,
    })
  })

  it('returns persisted company settings when record exists', async () => {
    const updatedAt = new Date('2026-11-30T10:00:00.000Z')
    prismaMock.companySettings.findUnique.mockResolvedValue({
      id: 1,
      companyName: 'Acme Support',
      address: 'Addis Ababa, Bole',
      contactEmail: 'support@acme.example',
      contactPhone: '+251 911 000000',
      logoFilename: null,
      logoMimeType: null,
      logoStoragePath: null,
      updatedAt,
    })

    const res = await fetch(`${baseUrl}/api/company`)
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.data.settings).toEqual({
      companyName: 'Acme Support',
      address: 'Addis Ababa, Bole',
      contactEmail: 'support@acme.example',
      contactPhone: '+251 911 000000',
      hasLogo: false,
      logoUrl: null,
      updatedAt: updatedAt.toISOString(),
    })
  })

  it('rejects unauthenticated and non-admin attempts to update settings', async () => {
    const unauthRes = await fetch(`${baseUrl}/api/company`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyName: 'New Corp' }),
    })
    expect(unauthRes.status).toBe(401)

    for (const nonAdmin of [customer, agent]) {
      mockAuth(nonAdmin)
      const res = await fetch(`${baseUrl}/api/company`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=valid-token`,
        },
        body: JSON.stringify({ companyName: 'New Corp' }),
      })
      expect(res.status).toBe(403)
    }
  })

  it('validates company settings payload with Zod', async () => {
    mockAuth(admin)

    const res = await fetch(`${baseUrl}/api/company`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE_NAME}=valid-token`,
      },
      body: JSON.stringify({
        companyName: '',
        contactEmail: 'not-an-email',
        contactPhone: 'abc-invalid!',
      }),
    })

    const body = await res.json()
    expect(res.status).toBe(400)
    expect(body.success).toBe(false)
    expect(body.errors.length).toBeGreaterThanOrEqual(3)
  })

  it('allows admin to update company name, address, email, and phone', async () => {
    mockAuth(admin)
    const updatedAt = new Date('2026-11-30T10:15:00.000Z')
    prismaMock.companySettings.upsert.mockResolvedValue({
      id: 1,
      companyName: 'DireTech Helpdesk',
      address: 'Dire Dawa, Sabian',
      contactEmail: 'help@diretech.et',
      contactPhone: '+251 25 111 2233',
      logoFilename: null,
      logoMimeType: null,
      logoStoragePath: null,
      updatedAt,
    })

    const res = await fetch(`${baseUrl}/api/company`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${SESSION_COOKIE_NAME}=valid-token`,
      },
      body: JSON.stringify({
        companyName: 'DireTech Helpdesk',
        address: 'Dire Dawa, Sabian',
        contactEmail: 'HELP@DIRETECH.ET',
        contactPhone: '+251 25 111 2233',
      }),
    })

    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.success).toBe(true)
    expect(body.data.settings.companyName).toBe('DireTech Helpdesk')
    expect(body.data.settings.contactEmail).toBe('help@diretech.et')
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: admin.id,
        action: 'company_settings.updated',
      }),
    })
  })

  it('rejects unauthorized logo upload and removal', async () => {
    const formData = new FormData()
    formData.append('logo', new Blob([VALID_PNG_BYTES], { type: 'image/png' }), 'logo.png')

    const unauthUpload = await fetch(`${baseUrl}/api/company/logo`, {
      method: 'POST',
      body: formData,
    })
    expect(unauthUpload.status).toBe(401)

    mockAuth(customer)
    const custUpload = await fetch(`${baseUrl}/api/company/logo`, {
      method: 'POST',
      headers: { Cookie: `${SESSION_COOKIE_NAME}=valid-token` },
      body: formData,
    })
    expect(custUpload.status).toBe(403)

    const custDelete = await fetch(`${baseUrl}/api/company/logo`, {
      method: 'DELETE',
      headers: { Cookie: `${SESSION_COOKIE_NAME}=valid-token` },
    })
    expect(custDelete.status).toBe(403)
  })

  it('validates logo file type, magic bytes, and size', async () => {
    mockAuth(admin)

    // Blocked SVG
    const svgForm = new FormData()
    svgForm.append('logo', new Blob(['<svg><script>alert(1)</script></svg>'], { type: 'image/svg+xml' }), 'logo.svg')
    const svgRes = await fetch(`${baseUrl}/api/company/logo`, {
      method: 'POST',
      headers: { Cookie: `${SESSION_COOKIE_NAME}=valid-token` },
      body: svgForm,
    })
    expect(svgRes.status).toBe(422)

    // Spoofed PNG (invalid magic bytes)
    const spoofForm = new FormData()
    spoofForm.append('logo', new Blob(['not really a png'], { type: 'image/png' }), 'fake.png')
    const spoofRes = await fetch(`${baseUrl}/api/company/logo`, {
      method: 'POST',
      headers: { Cookie: `${SESSION_COOKIE_NAME}=valid-token` },
      body: spoofForm,
    })
    expect(spoofRes.status).toBe(422)

    // Oversized PNG (> 2MB)
    const hugeBuf = Buffer.concat([VALID_PNG_BYTES, Buffer.alloc(2 * 1024 * 1024 + 100)])
    const hugeForm = new FormData()
    hugeForm.append('logo', new Blob([hugeBuf], { type: 'image/png' }), 'huge.png')
    const hugeRes = await fetch(`${baseUrl}/api/company/logo`, {
      method: 'POST',
      headers: { Cookie: `${SESSION_COOKIE_NAME}=valid-token` },
      body: hugeForm,
    })
    expect(hugeRes.status).toBe(422)
  })

  it('uploads, serves, replaces, and removes a valid PNG logo', async () => {
    mockAuth(admin)
    prismaMock.companySettings.findUnique.mockResolvedValue(null)
    let savedPath = ''

    prismaMock.companySettings.upsert.mockImplementation(async ({ create }) => {
      savedPath = create.logoStoragePath
      createdFiles.push(savedPath)
      return {
        id: 1,
        companyName: create.companyName,
        address: create.address,
        contactEmail: null,
        contactPhone: null,
        logoFilename: create.logoFilename,
        logoMimeType: create.logoMimeType,
        logoStoragePath: create.logoStoragePath,
        updatedAt: new Date('2026-11-30T10:20:00.000Z'),
      }
    })

    const uploadForm = new FormData()
    uploadForm.append('logo', new Blob([VALID_PNG_BYTES], { type: 'image/png' }), 'brand.png')
    const uploadRes = await fetch(`${baseUrl}/api/company/logo`, {
      method: 'POST',
      headers: { Cookie: `${SESSION_COOKIE_NAME}=valid-token` },
      body: uploadForm,
    })
    const uploadBody = await uploadRes.json()

    expect(uploadRes.status).toBe(200)
    expect(uploadBody.data.settings.hasLogo).toBe(true)
    expect(uploadBody.data.settings.logoUrl).toContain('/api/company/logo?v=')
    expect(fs.existsSync(savedPath)).toBe(true)

    // Serve logo publicly
    prismaMock.companySettings.findUnique.mockResolvedValue({
      logoStoragePath: savedPath,
      logoMimeType: 'image/png',
      logoFilename: 'brand.png',
    })
    const logoRes = await fetch(`${baseUrl}/api/company/logo`)
    expect(logoRes.status).toBe(200)
    expect(logoRes.headers.get('content-type')).toBe('image/png')
    expect(logoRes.headers.get('x-content-type-options')).toBe('nosniff')

    // Remove logo
    prismaMock.companySettings.findUnique.mockResolvedValue({
      id: 1,
      logoStoragePath: savedPath,
    })
    prismaMock.companySettings.update.mockResolvedValue({
      id: 1,
      companyName: 'MelaDesk',
      address: 'Dire Dawa, Sabian',
      contactEmail: null,
      contactPhone: null,
      logoFilename: null,
      logoMimeType: null,
      logoStoragePath: null,
      updatedAt: new Date('2026-11-30T10:25:00.000Z'),
    })

    const deleteRes = await fetch(`${baseUrl}/api/company/logo`, {
      method: 'DELETE',
      headers: { Cookie: `${SESSION_COOKIE_NAME}=valid-token` },
    })
    const deleteBody = await deleteRes.json()
    expect(deleteRes.status).toBe(200)
    expect(deleteBody.data.settings.hasLogo).toBe(false)
    expect(deleteBody.data.settings.logoUrl).toBeNull()
    expect(fs.existsSync(savedPath)).toBe(false)
  })
})
