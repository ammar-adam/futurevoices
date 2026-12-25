// Runs src/lib/db.ts against an in-memory stand-in for the Vercel Blob API.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { after, beforeEach, test } from 'node:test'

const store = new Map()
let readsFail = false
let base = ''

const server = createServer(async (req, res) => {
  const url = new URL(req.url, base)
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  const meta = path => ({ url: `${base}/blob/${path}`, pathname: path, uploadedAt: new Date(0).toISOString() })

  if (req.method === 'PUT') {
    let body = ''
    for await (const chunk of req) body += chunk
    const path = url.searchParams.get('pathname')
    if (store.has(path) && req.headers['x-allow-overwrite'] !== '1') {
      return send(400, { error: { code: 'bad_request', message: 'This blob already exists' } })
    }
    store.set(path, body)
    return send(200, meta(path))
  }
  if (url.pathname.startsWith('/blob/')) {
    return readsFail ? send(503, {}) : send(200, store.get(url.pathname.slice('/blob/'.length)))
  }
  const path = url.searchParams.get('url')
  if (path) return store.has(path) ? send(200, meta(path)) : send(404, { error: { code: 'not_found' } })
  const prefix = url.searchParams.get('prefix')
  send(200, { blobs: [...store.keys()].filter(k => k.startsWith(prefix)).map(meta), hasMore: false })
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
base = `http://127.0.0.1:${server.address().port}`

Object.assign(process.env, {
  AUTH_SECRET: 'test',
  BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_test_test',
  VERCEL_BLOB_API_URL: base,
  VERCEL_BLOB_RETRIES: '0',
})
const { countUsers, createUser, getUserByEmail, listLeads, listUsers, saveLead } = await import('../src/lib/db.ts')

const user = name => ({
  id: name, email: 'a@example.com', full_name: name, password_hash: 'x', created_at: '2026-01-01', children: [],
})

beforeEach(() => {
  store.clear()
  readsFail = false
})
after(() => server.close())

test('a missing user is null, and a second signup is refused', async () => {
  assert.equal(await getUserByEmail('a@example.com'), null)
  assert.equal(await createUser(user('first')), true)
  assert.equal(await createUser(user('second')), false)
  assert.equal((await getUserByEmail('a@example.com')).full_name, 'first')
})

test('a storage read error never replaces an existing account', async () => {
  await createUser(user('first'))
  readsFail = true
  await assert.rejects(getUserByEmail('a@example.com'))
  await assert.rejects(createUser(user('second')))
  readsFail = false
  assert.equal((await getUserByEmail('a@example.com')).full_name, 'first')
})

test('simultaneous signups for one email create one account', async () => {
  const results = await Promise.all([createUser(user('first')), createUser(user('second'))])
  assert.deepEqual(results.sort(), [false, true])
})

test('unreadable records are counted, not dropped', async () => {
  await createUser(user('first'))
  await saveLead({ id: '1', kind: 'pro', created_at: '2026-01-01', name: 'n', email: 'e' })
  assert.equal((await listLeads()).unreadable, 0)
  readsFail = true
  assert.deepEqual(await listLeads(), { items: [], unreadable: 1 })
  assert.deepEqual(await listUsers(), { items: [], unreadable: 1 })
  assert.equal(await countUsers(), 1)
})
