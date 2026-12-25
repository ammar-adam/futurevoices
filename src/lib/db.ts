import { BlobNotFoundError, head, list, put } from '@vercel/blob'
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'

// All documents are AES-256-GCM encrypted before hitting Blob storage,
// since Vercel Blob URLs are publicly fetchable.
function key(): Buffer {
  const secret = process.env.AUTH_SECRET
  if (!secret) throw new Error('AUTH_SECRET is not set')
  return createHash('sha256').update(secret).digest()
}

function encrypt(plain: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(), iv)
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64')
}

function decrypt(blob: string): string {
  const raw = Buffer.from(blob, 'base64')
  const iv = raw.subarray(0, 12)
  const tag = raw.subarray(12, 28)
  const enc = raw.subarray(28)
  const decipher = createDecipheriv('aes-256-gcm', key(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8')
}

/**
 * Every record is stored as its own blob under a deterministic key. Appending to
 * one shared JSON array would read-modify-write, so two submissions arriving
 * together would silently overwrite each other and lose a lead.
 */
async function putRecord(path: string, data: unknown, allowOverwrite = true): Promise<void> {
  await put(path, encrypt(JSON.stringify(data)), {
    access: 'public',
    addRandomSuffix: false,
    allowOverwrite,
    cacheControlMaxAge: 0,
  })
}

async function readBlob<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`Blob read failed with status ${res.status}`)
  return JSON.parse(decrypt(await res.text())) as T
}

/** Null means the record does not exist. Any other failure throws. */
async function getRecord<T>(path: string): Promise<T | null> {
  let url: string
  try {
    url = (await head(path)).url
  } catch (err) {
    if (err instanceof BlobNotFoundError) return null
    throw err
  }
  return readBlob<T>(url)
}

async function listUrls(prefix: string): Promise<string[]> {
  const urls: string[] = []
  let cursor: string | undefined
  do {
    const page = await list({ prefix, cursor, limit: 1000 })
    urls.push(...page.blobs.map(b => b.url))
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
  return urls
}

export interface Listing<T> {
  items: T[]
  /** Records that exist but could not be fetched or decrypted. */
  unreadable: number
}

async function listRecords<T>(prefix: string): Promise<Listing<T>> {
  const results = await Promise.allSettled((await listUrls(prefix)).map(url => readBlob<T>(url)))
  const items = results.flatMap(r => (r.status === 'fulfilled' ? [r.value] : []))
  return { items, unreadable: results.length - items.length }
}

// ── Document shapes ──────────────────────────────────────────

export interface PortalChild {
  name: string
  age: string
  program: string
}

export interface PortalUser {
  id: string
  email: string
  full_name: string
  password_hash: string
  created_at: string
  children: PortalChild[]
}

export interface Lead {
  id: string
  kind: 'intro-call' | 'pro' | 'signup' | 'newsletter'
  created_at: string
  name: string
  email: string
  phone?: string
  student?: string
  program?: string
  message?: string
}

const USERS_PREFIX = 'db/users/'
const LEADS_PREFIX = 'db/leads/'

/** Users are keyed by a hash of their email, so the key itself enforces uniqueness. */
function userPath(email: string): string {
  return `${USERS_PREFIX}${createHash('sha256').update(email).digest('hex')}.json`
}

export async function getUserByEmail(email: string): Promise<PortalUser | null> {
  return getRecord<PortalUser>(userPath(email))
}

/** Stores a new user. Returns false, changing nothing, if the email is already taken. */
export async function createUser(user: PortalUser): Promise<boolean> {
  if (await getUserByEmail(user.email)) return false
  try {
    await putRecord(userPath(user.email), user, false)
    return true
  } catch (err) {
    // A simultaneous signup may have stored the same email first.
    if (await getUserByEmail(user.email)) return false
    throw err
  }
}

export async function listUsers(): Promise<Listing<PortalUser>> {
  return listRecords<PortalUser>(USERS_PREFIX)
}

/** Counts accounts without downloading them. */
export async function countUsers(): Promise<number> {
  return (await listUrls(USERS_PREFIX)).length
}

export async function saveLead(lead: Lead): Promise<void> {
  await putRecord(`${LEADS_PREFIX}${lead.id}.json`, lead)
}

export async function listLeads(): Promise<Listing<Lead>> {
  const { items, unreadable } = await listRecords<Lead>(LEADS_PREFIX)
  return { items: items.sort((a, b) => b.created_at.localeCompare(a.created_at)), unreadable }
}
