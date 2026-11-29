/**
 * The prototypes Claude draws, kept for Fohm beside the submissions: the plan (with the facts and
 * photos it was drawn from) and each part as it's drawn, as private blobs in the same Vercel Blob
 * store (BLOB_READ_WRITE_TOKEN). The submission's page shows what the visitor tapped through.
 * Saving never holds up or fails a drawing. Server only.
 */
import {createHash} from 'node:crypto'
import {get, list, put} from '@vercel/blob'
import {submissionsOn} from './submissions'
import type {Drawn, Job} from './prototype-doc'
import type {Market} from './market'
import type {Subject} from './subject'
import {NOTE_MAX} from './note-limits'

const dir = (id: string) => `prototypes/${id}`
// Without the Blob store (development), one map every route sees, as the shares keep theirs (mcp-build.ts).
const memory: Map<string, string> = ((globalThis as {fohmPrototypes?: Map<string, string>}).fohmPrototypes ??= new Map())
export const isPrototypeId = (id: string) => /^[a-f0-9]{32}$/.test(id)

/** Saves one file; false when the save failed (it's logged, and never throws). */
async function keep(path: string, body: string, contentType: string): Promise<boolean> {
  if (!submissionsOn()) return void memory.set(path, body), true
  try {
    await put(path, body, {access: 'private', contentType, addRandomSuffix: false, allowOverwrite: true})
    return true
  } catch (error) {
    console.error('[prototype] save', path, error)
    return false
  }
}

export const saveJob = (job: Job) => keep(`${dir(job.id)}/plan.json`, JSON.stringify({at: new Date().toISOString(), ...job}), 'application/json')

/** A drawn part, saved; throws when it couldn't be, so a build never counts a part nobody can open. */
export async function saveUnit(id: string, unit: Drawn) {
  if (!(await keep(`${dir(id)}/${unit.id}.html`, unit.html, 'text/html'))) throw new Error(`Couldn’t save ${unit.id}`)
}

async function read(path: string) {
  if (!submissionsOn()) return memory.get(path) ?? null
  const found = await get(path, {access: 'private', useCache: false}).catch(() => null)
  return found?.stream ? new Response(found.stream).text() : null
}

/** A saved prototype's plan alone, as it is now (the logo picked last included). */
export async function readJob(id: string): Promise<Job | null> {
  if (!isPrototypeId(id)) return null
  const plan = await read(`${dir(id)}/plan.json`)
  return plan ? (JSON.parse(plan) as Job) : null
}

/** One part of a saved prototype, as drawn. */
export async function readUnit(id: string, unitId: string): Promise<Drawn | null> {
  if (!isPrototypeId(id) || !/^[a-z0-9-]{1,40}$/.test(unitId)) return null
  const html = await read(`${dir(id)}/${unitId}.html`)
  return html ? {id: unitId, html} : null
}

/** A saved prototype: its plan, and the parts that were drawn, in the plan's order. */
export async function readPrototype(id: string): Promise<{job: Job; units: Drawn[]} | null> {
  if (!isPrototypeId(id)) return null
  const plan = await read(`${dir(id)}/plan.json`)
  if (!plan) return null
  const job = JSON.parse(plan) as Job
  const units = await Promise.all(job.plan.units.map(async (u) => ({id: u.id, html: (await read(`${dir(id)}/${u.id}.html`)) ?? ''})))
  return {job, units: units.filter((u) => u.html)}
}

/** The market research found for a prototype, once (market.ts); kept so it's searched once per app. */
export const saveMarket = (id: string, market: Market) => (isPrototypeId(id) ? keep(`${dir(id)}/market.json`, JSON.stringify(market), 'application/json') : Promise.resolve(false))

export async function readMarket(id: string): Promise<Market | null> {
  if (!isPrototypeId(id)) return null
  const found = await read(`${dir(id)}/market.json`)
  return found ? (JSON.parse(found) as Market) : null
}

/** The subject researched for an idea (subject.ts), kept by its key so each idea is searched once, whoever asks. */
const isSubjectKey = (key: string) => /^[a-f0-9]{32}$/.test(key)

export const saveSubject = (key: string, subject: Subject) => (isSubjectKey(key) ? keep(`subjects/${key}.json`, JSON.stringify(subject), 'application/json') : Promise.resolve(false))

export async function readSubject(key: string): Promise<Subject | null> {
  if (!isSubjectKey(key)) return null
  const found = await read(`subjects/${key}.json`).catch(() => null)
  return found ? (JSON.parse(found) as Subject) : null
}

/** The market researched for an idea in the conversation (market.ts), kept by the idea's key (subjectKey), like its subject. */
export const saveIdeaMarket = (key: string, market: Market) => (isSubjectKey(key) ? keep(`markets/${key}.json`, JSON.stringify(market), 'application/json') : Promise.resolve(false))

export async function readIdeaMarket(key: string): Promise<Market | null> {
  if (!isSubjectKey(key)) return null
  const found = await read(`markets/${key}.json`).catch(() => null)
  return found ? (JSON.parse(found) as Market) : null
}

// ---------- The visitor's notes on its screens ----------

/** One screen's note, as the visitor last wrote it; an empty text is a note they deleted. */
export interface ScreenNoteSaved {
  screen: string
  title: string
  text: string
  at: string
}

export {NOTE_MAX, NOTES_MAX} from './note-limits'

/** A screen's id as a file name: as it is when it's plain, else its hash (the file keeps the id). */
const noteFile = (screen: string) => (/^[A-Za-z0-9_-]{1,80}$/.test(screen) ? screen : createHash('sha256').update(screen).digest('hex').slice(0, 32))
const notesDir = (id: string) => `${dir(id)}/notes/`

/** Saves one screen's note in a file of its own, so two screens saved at once never undo each other. True once it's kept. */
export async function saveScreenNote(id: string, note: Omit<ScreenNoteSaved, 'at'>): Promise<boolean> {
  if (!isPrototypeId(id) || !note.screen || note.screen.length > 200) return false
  const saved: ScreenNoteSaved = {...note, text: note.text.slice(0, NOTE_MAX), at: new Date().toISOString()}
  return keep(`${notesDir(id)}${noteFile(note.screen)}.json`, JSON.stringify(saved), 'application/json')
}

/** Every note on a prototype's screens, deleted ones left out, oldest screen first. */
export async function readScreenNotes(id: string): Promise<ScreenNoteSaved[]> {
  return (await readScreenNoteFiles(id)).filter((n) => n.text.trim())
}

/** Every screen's note file, a deleted note (its text empty) included: a screen with a file has the visitor's latest word on it. */
export async function readScreenNoteFiles(id: string): Promise<ScreenNoteSaved[]> {
  if (!isPrototypeId(id)) return []
  const prefix = notesDir(id)
  let paths: string[]
  if (!submissionsOn()) paths = [...memory.keys()].filter((k) => k.startsWith(prefix))
  else {
    paths = []
    let cursor: string | undefined
    do {
      const page = await list({prefix, cursor, limit: 1000})
      paths.push(...page.blobs.map((b) => b.pathname))
      cursor = page.hasMore ? page.cursor : undefined
    } while (cursor)
  }
  const read_ = await Promise.all(paths.map((p) => read(p).catch(() => null)))
  return read_
    .filter((x): x is string => Boolean(x))
    .map((x) => JSON.parse(x) as ScreenNoteSaved)
    .sort((a, b) => a.at.localeCompare(b.at))
}

/** When the visitor sent this prototype to Rob (Build it with Rob), the latest time. */
export const saveSent = (id: string) => (isPrototypeId(id) ? keep(`${dir(id)}/sent.json`, JSON.stringify({at: new Date().toISOString()}), 'application/json') : Promise.resolve(false))

export async function readSent(id: string): Promise<string | null> {
  if (!isPrototypeId(id)) return null
  const found = await read(`${dir(id)}/sent.json`).catch(() => null)
  return found ? (JSON.parse(found) as {at: string}).at : null
}
