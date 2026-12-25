import { NextResponse } from 'next/server'
import { getUserByEmail, type PortalUser } from '@/lib/db'
import { verifyPassword, createSessionToken, sessionCookie } from '@/lib/auth'

export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const { email, password } = body ?? {}
  if (!email || !password) {
    return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 })
  }

  const normEmail = String(email).trim().toLowerCase()
  let user: PortalUser | null
  try {
    user = await getUserByEmail(normEmail)
  } catch (err) {
    console.error('Login could not read storage', err)
    return NextResponse.json({ error: 'Could not sign in. Please try again.' }, { status: 503 })
  }
  if (!user || !verifyPassword(String(password), user.password_hash)) {
    return NextResponse.json({ error: 'Incorrect email or password.' }, { status: 401 })
  }

  const res = NextResponse.json({ ok: true })
  res.cookies.set(sessionCookie.name, createSessionToken(normEmail), sessionCookie.options)
  return res
}
