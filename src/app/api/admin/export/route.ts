import { NextResponse } from 'next/server'
import { listUsers, listLeads } from '@/lib/db'

export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get('key')
  if (!key || key !== process.env.ADMIN_KEY) {
    return NextResponse.json({ error: 'Not authorised' }, { status: 401 })
  }
  const [users, leads] = await Promise.all([listUsers(), listLeads()])
  // Strip password hashes from the export: a backup never needs them in the clear
  const safeUsers = users.items.map(u => ({ ...u, password_hash: undefined }))
  const unreadable = { users: users.unreadable, leads: leads.unreadable }
  const suffix = unreadable.users || unreadable.leads ? '-INCOMPLETE' : ''
  return new NextResponse(
    JSON.stringify({ exported_at: new Date().toISOString(), unreadable, users: safeUsers, leads: leads.items }, null, 2),
    {
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="futurevoices-backup-${new Date().toISOString().slice(0, 10)}${suffix}.json"`,
      },
    }
  )
}
