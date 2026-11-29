import {NextResponse} from 'next/server'
import {cookies} from 'next/headers'
import {readShare} from '@/app-builder/mcp-build'
import {NOTE_MAX, saveScreenNote} from '@/app-builder/prototypes'
import {notesOfPrototype} from '@/app-builder/submissions'
import {DEVICE, SESSION, mayOpen, runOut} from '@/app-builder/visitor'

/**
 * The visitor's notes on their prototype's screens, kept with the prototype as they type them
 * (prototypes.ts): GET hands back every one, so a prototype opened again in any tab shows them,
 * and POST saves one screen's (the last save wins). Open to whoever may open the app (visitor.ts), found by its build's id.
 */

export const dynamic = 'force-dynamic'

async function prototypeOf(id: string) {
  const share = await readShare(id)
  if (!share?.prototype) return {error: NextResponse.json({error: 'No such app.'}, {status: 404})}
  const jar = await cookies()
  const c = {session: jar.get(SESSION)?.value, device: jar.get(DEVICE)?.value}
  if (runOut(share, c)) return {error: NextResponse.json({error: 'This link has expired.'}, {status: 410})}
  if (!mayOpen(share, c)) return {error: NextResponse.json({error: 'Sign in with the email it was designed with.'}, {status: 403})}
  return {prototype: share.prototype}
}

export async function GET(_: Request, {params}: {params: Promise<{id: string}>}) {
  const found = await prototypeOf((await params).id)
  if (found.error) return found.error
  // A note matched to no screen (saved whole, before notes were kept a screen at a time) can't fill a box: it's listed on Your apps.
  const notes = (await notesOfPrototype(found.prototype)).filter((n) => n.screen)
  return NextResponse.json({notes}, {headers: {'Cache-Control': 'no-store'}})
}

const clean = (v: unknown, most: number) => (typeof v === 'string' ? v.replace(/[<>]/g, '').slice(0, most) : '')

export async function POST(request: Request, {params}: {params: Promise<{id: string}>}) {
  const found = await prototypeOf((await params).id)
  if (found.error) return found.error
  const body = (await request.json().catch(() => null)) as {screen?: unknown; title?: unknown; text?: unknown} | null
  const screen = clean(body?.screen, 200)
  if (!screen) return NextResponse.json({error: 'Which screen?'}, {status: 400})
  const text = typeof body?.text === 'string' ? body.text.slice(0, NOTE_MAX) : ''
  const ok = await saveScreenNote(found.prototype, {screen, title: clean(body?.title, 120).trim() || screen, text})
  return ok ? NextResponse.json({ok: true}) : NextResponse.json({error: 'Not saved.'}, {status: 500})
}
