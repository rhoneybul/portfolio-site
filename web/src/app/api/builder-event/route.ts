import {NextResponse} from 'next/server'
import {QUESTIONS, resolveOptions, type Answers} from '@/app-builder/options'
import {appRows, message, toSlack} from '@/app-builder/slack'
import {FACT_KEYS, addToSavedNotes, buildPrompt, saveSubmission, submissionLinks, submissionUrl, submissionsOn, type HandoverFacts} from '@/app-builder/submissions'
import {NOTES_MAX, isPrototypeId, saveSent} from '@/app-builder/prototypes'

/**
 * What people do in the app builder, for Fohm only. A finished build and a lead are saved whole
 * (app-builder/submissions.ts) and the Fohm Slack channel gets a summary with a link to the
 * submission's page, where the brief for Claude is. A tap on WhatsApp is just a ping. Notes on
 * the prototype's screens are saved as they're typed, under the prototype's id, with no ping
 * (the submission's page shows them). Nothing comes back to the visitor but ok.
 */
const EVENTS = {
  used: ':hammer_and_wrench: Someone built an app in the app builder',
  whatsapp: ':speech_balloon: Someone tapped WhatsApp from the app builder',
  interest: ':raised_hand: Someone wants to build their app with Fohm',
  message: ':speech_balloon: A message after booking a call',
} as const

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

// One instance's memory: enough to stop a page that loops from flooding the channel.
const recent = new Map<string, number>()

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    event?: string
    answers?: Answers
    contact?: {name?: string; email?: string; note?: string; notes?: string; website?: string; facts?: Record<string, unknown>; approved?: boolean}
    ref?: string
    prototype?: string
    /** The build window sent again: details added or changed after the first message. */
    again?: boolean
    /** A message's call: when it's booked for. */
    when?: string
  } | null
  if (body?.event === 'notes') return notes(body)
  const event = body?.event as keyof typeof EVENTS
  if (!event || !(event in EVENTS)) return NextResponse.json({error: 'Unknown event.'}, {status: 400})
  // The form's hidden field: a person never fills it in.
  if (body?.contact?.website) return NextResponse.json({ok: true})

  // Beside the questions: the photo's credit, and how they heard about Fohm (asked while it builds).
  const keys = [...QUESTIONS.map((q) => q.key), 'photoCredit', 'heard', 'scheme', 'nameCheck', 'marketNote']
  const answers = Object.fromEntries(keys.map((k) => [k, String(body?.answers?.[k] ?? '').trim().slice(0, 600)])) as Answers
  const contact = {
    name: String(body?.contact?.name ?? '').trim().slice(0, 100),
    email: String(body?.contact?.email ?? '').trim().slice(0, 200),
    note: String(body?.contact?.note ?? '').trim().slice(0, 1000),
    notes: String(body?.contact?.notes ?? '').trim().slice(0, NOTES_MAX),
    // What only they can say, for the build (the Build dialog): kept as typed, cut to size, nothing else.
    facts: Object.fromEntries(
      FACT_KEYS.flatMap((k) => {
        const v = String(body?.contact?.facts?.[k] ?? '').replace(/[<>]/g, '').trim().slice(0, 300)
        return v ? [[k, v]] : []
      }),
    ) as HandoverFacts,
    // "This prototype, with my notes, is my app: build it": when they said it.
    ...(body?.contact?.approved === true ? {approved: new Date().toISOString()} : {}),
  }
  if (event === 'used' && !EMAIL.test(answers.email ?? '')) return NextResponse.json({error: 'An email address, please.'}, {status: 400})
  if (event === 'interest' && !EMAIL.test(contact.email)) return NextResponse.json({error: 'An email address, so I can get back to you.'}, {status: 400})
  if (event === 'message' && !contact.note) return NextResponse.json({error: 'A message, please.'}, {status: 400})

  // The same message twice in a minute is a loop; adding a name, a note or notes is a new one.
  const key = `${event}:${answers.name}:${answers.email}:${contact.email}:${contact.name}:${contact.note.length}:${contact.notes.length}:${JSON.stringify(contact.facts)}:${Boolean(contact.approved)}`
  if (Date.now() - (recent.get(key) ?? 0) < 60_000) return NextResponse.json({ok: true})
  recent.set(key, Date.now())

  const {options} = resolveOptions(answers)
  // The prototype Claude drew for them, if it did: its id, never its contents.
  const prototype = isPrototypeId(String(body?.prototype ?? '')) ? String(body?.prototype) : undefined
  // Your apps says which apps were sent to Rob. Notes sent with it by a page that kept them only in its tab
  // (from before they were saved a screen at a time) are kept with the prototype too, so they're seen again.
  if (event === 'interest' && prototype) {
    await saveSent(prototype).catch(() => false)
    if (contact.notes && submissionsOn()) await addToSavedNotes(prototype, contact.notes).catch(() => undefined)
  }
  let id = ''
  let notSaved = 'BLOB_READ_WRITE_TOKEN isn’t set.'
  if ((event === 'used' || event === 'interest') && submissionsOn()) {
    try {
      id = await saveSubmission(event, answers, event === 'interest' ? contact : undefined, prototype, String(body?.ref ?? ''))
    } catch (error) {
      console.error('[builder] save', error)
      notSaved = `the save failed: ${error instanceof Error ? error.message : String(error)}`
    }
  }

  const page = id ? submissionUrl(id) : ''
  const who = contact.name || contact.email || answers.email || 'Someone'
  const title = {
    used: `:hammer_and_wrench: ${answers.email || 'Someone'} built ${options.name} in the app builder`,
    whatsapp: `:speech_balloon: Someone tapped WhatsApp about ${options.name}`,
    interest: body?.again ? `:pencil2: ${who} updated their details for ${options.name}` : `:raised_hand: ${who} wants to build ${options.name}`,
    message: `:speech_balloon: ${contact.email || 'Someone'} sent a message after booking a call${answers.name ? ` about ${answers.name}` : ''}`,
  }[event]
  const feedback = contact.notes.split('\n').filter(Boolean)
  await toSlack(
    message(
      title,
      [
        ['Email', event === 'interest' || event === 'message' ? contact.email : answers.email],
        ['Call', event === 'message' && body?.when ? String(body.when).slice(0, 40) : ''],
        ['Their note', contact.note],
        ['Approved', contact.approved ? 'Yes: the prototype with their notes is their app, build it' : ''],
        ['For the build', Object.entries(contact.facts).map(([k, v]) => `${k}: ${v}`).join(' / ')],
        ['Feedback on screens', feedback.length ? `${feedback.slice(0, 3).join(' / ')}${feedback.length > 3 ? ` (+${feedback.length - 3} more in the submission)` : ''}` : ''],
        ...appRows(options, answers),
        ['Heard about Fohm', answers.heard],
        ['Name check', answers.nameCheck],
        ['On the market research', answers.marketNote],
        ['Not saved', !page && event !== 'whatsapp' && notSaved],
      ],
      id ? submissionLinks(id, prototype) : [],
      id && (event === 'used' || event === 'interest') ? await buildPrompt(id) : undefined,
    ),
  )
  return NextResponse.json({ok: true})
}

// Notes sent whole, as a page from before they were saved a screen at a time does (/api/prototype/build/<id>/notes now).
// When each prototype's notes were last saved: the page waits for a pause in typing, so this only stops a loop.
const notesSaved = new Map<string, number>()

async function notes(body: {prototype?: string; contact?: {notes?: string}}) {
  const prototype = String(body.prototype ?? '')
  if (!isPrototypeId(prototype)) return NextResponse.json({error: 'Unknown prototype.'}, {status: 400})
  if (!submissionsOn()) return NextResponse.json({ok: true, saved: false})
  if (Date.now() - (notesSaved.get(prototype) ?? 0) < 500) return NextResponse.json({error: 'Too soon.'}, {status: 429})
  notesSaved.set(prototype, Date.now())
  try {
    await addToSavedNotes(prototype, String(body.contact?.notes ?? '').trim().slice(0, 4000))
  } catch (error) {
    console.error('[builder] notes', error)
    return NextResponse.json({error: 'Not saved.'}, {status: 500})
  }
  return NextResponse.json({ok: true, saved: true})
}
