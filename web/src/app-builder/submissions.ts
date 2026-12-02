/**
 * Submissions from the app builder, kept for Fohm only: every answer, the visitor's email and, when
 * they get in touch, their details, as a private blob in the site's Vercel Blob store (read and
 * written with BLOB_READ_WRITE_TOKEN; never readable by a public link). Each has a random id, and
 * only the Fohm Slack channel is told it: the visitor never sees the id, the page or the brief, and
 * the pages open only for the owner (owner.ts, src/proxy.ts).
 */
import {randomBytes} from 'node:crypto'
import {get, put} from '@vercel/blob'
import {claudePrompt, scaffoldOptions} from './prompt'
import {resolveOptions, type Answers} from './options'
import {siteUrl} from '@/site-url'
import {keyedUrl} from './owner'
import {plain} from './next-question'
import {readIdeaMarket, readMarket, readPrototype, readScreenNoteFiles, readSubject} from './prototypes'
import {mergeNotes, notesFromLines, notesInOrder, prototypeBrief, screensIn, type BriefNote, type PrototypeBrief} from './prototype-brief'
import {subjectKey, subjectSaid} from './subject'

export interface Contact {
  name: string
  email: string
  note: string
  /** Their notes on the prototype's screens, a screen to a line (components/prototype-notes.ts). */
  notes?: string
  /** What only they can say, given when they hand the app over (the Build dialog): the build carries these. */
  facts?: HandoverFacts
  /** When they said "this prototype, with my notes, is my app: build it", as an ISO date. */
  approved?: string
}

/** The facts only the owner can give, asked in the Build dialog: the business behind the legal pages, its support inbox, Pro's price. */
export interface HandoverFacts {
  operator?: string
  country?: string
  registration?: string
  address?: string
  supportEmail?: string
  proPrice?: string
}
export const FACT_KEYS = ['operator', 'country', 'registration', 'address', 'supportEmail', 'proPrice'] as const

/** The answers with the facts given at the handover over them: what they said last wins. */
export const answersOf = (s: Pick<Submission, 'answers' | 'contact'>): Answers => {
  const facts = Object.fromEntries(FACT_KEYS.flatMap((k) => (s.contact?.facts?.[k]?.trim() ? [[k, s.contact.facts[k]!.trim()]] : [])))
  return {...s.answers, ...facts}
}

export interface Submission {
  id: string
  at: string
  event: 'used' | 'interest'
  answers: Answers
  contact?: Contact
  /** The prototype Claude drew for them (app-builder/prototypes.ts), when it did. */
  prototype?: string
}

/** A visitor's notes on their prototype's screens, saved as they type them, a screen to a line. */
export interface SavedNotes {
  at: string
  text: string
}

export const submissionsOn = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN)
const path = (id: string) => `submissions/${id}.json`
export const isId = (id: string) => /^[a-f0-9]{32}$/.test(id)

/**
 * A visitor's session in the builder has a random reference of its own (made in their browser), so a call they book
 * from it can be traced to what they built without the visitor ever holding the submission's id: the reference
 * points to their latest submission, and only the server can follow it.
 */
const refPath = (ref: string) => `refs/${ref}.json`
export const isRef = isId

export async function saveSubmission(
  event: Submission['event'],
  answers: Answers,
  contact?: Contact,
  prototype?: string,
  ref?: string,
): Promise<string> {
  const id = randomBytes(16).toString('hex')
  const s: Submission = {id, at: new Date().toISOString(), event, answers, ...(contact ? {contact} : {}), ...(prototype ? {prototype} : {})}
  await put(path(id), JSON.stringify(s), {access: 'private', contentType: 'application/json', addRandomSuffix: false})
  if (ref && isRef(ref))
    await put(refPath(ref), JSON.stringify({id}), {access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true})
  return id
}

/** A prototype's notes are kept by the prototype's id, which a refresh or a shared link keeps, unlike the session's reference. */
const notesPath = (prototype: string) => `notes/${prototype}.json`

/** Saves a prototype's notes over the last save: the newest text is all of them (an empty one is all deleted). */
export async function saveNotes(prototype: string, text: string) {
  const n: SavedNotes = {at: new Date().toISOString(), text}
  await put(notesPath(prototype), JSON.stringify(n), {access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true})
}

/** Adds notes sent whole to those kept whole before, never over them: a line already there isn't kept twice. */
export async function addToSavedNotes(prototype: string, text: string) {
  const was = (await savedNotes({prototype}).catch(() => null))?.text ?? ''
  const have = new Set(was.split('\n').map((l) => l.trim()))
  const more = text.split('\n').filter((l) => l.trim() && !have.has(l.trim()))
  if (more.length) await saveNotes(prototype, [was, ...more].filter(Boolean).join('\n').slice(0, 100_000))
}

/** The notes saved on a prototype whole as they were typed (before they were kept a screen at a time), when there are any. */
export async function savedNotes(s: Pick<Submission, 'prototype'>): Promise<SavedNotes | null> {
  if (!s.prototype || !isId(s.prototype) || !submissionsOn()) return null
  const found = await get(notesPath(s.prototype), {access: 'private', useCache: false})
  if (!found?.stream) return null
  const n = JSON.parse(await new Response(found.stream).text()) as SavedNotes
  return n.text ? n : null
}

/** The latest submission a builder session made, from its reference. */
export async function submissionOfRef(ref: string): Promise<Submission | null> {
  if (!isRef(ref) || !submissionsOn()) return null
  const found = await get(refPath(ref), {access: 'private', useCache: false})
  if (!found?.stream) return null
  const {id} = JSON.parse(await new Response(found.stream).text()) as {id: string}
  return readSubmission(id)
}

export async function readSubmission(id: string): Promise<Submission | null> {
  if (!isId(id) || !submissionsOn()) return null
  const found = await get(path(id), {access: 'private', useCache: false})
  if (!found?.stream) return null
  return JSON.parse(await new Response(found.stream).text()) as Submission
}

/** The submission's own page: behind the owner's password. */
export const submissionUrl = (id: string) => `${siteUrl}/app-builder/submissions/${id}`

/**
 * The one thing to give Claude to build a submission's app: a prompt naming the brief by a link keyed
 * to it alone (Claude can't type the password). The submission page and the Slack ping both show it,
 * so there's never a question which link to send.
 */
export async function buildPrompt(id: string) {
  const brief = await keyedUrl(`${submissionUrl(id)}/brief`)
  return `Read ${brief} and build this app with fohm-scaffold, following its new-app skill.`
}

/** Where Claude Code runs the prompt: in fohm-scaffold, so its skills load. */
export const OPEN_SCAFFOLD = 'git clone https://github.com/rhoneybul/fohm-scaffold && cd fohm-scaffold && claude'

/**
 * A submission's links in a Slack ping, each saying what it's for. The brief isn't one of them: it's
 * inside the prompt, and is what Claude reads, not a person.
 */
export function submissionLinks(id: string, prototype?: string): [label: string, url: string][] {
  const page = submissionUrl(id)
  return [
    ['Open the submission (prompt, answers, notes)', page],
    ...(prototype ? ([['Tap through the prototype', `${page}/prototype`]] as [string, string][]) : []),
  ]
}

/** The page of the prototype Claude drew for a submission, when it did. */
export const prototypeUrlOf = (s: Submission) => (s.prototype ? `${siteUrl}/app-builder/submissions/${s.id}/prototype` : undefined)

/** Where a submission's brief lives: the markdown Claude reads, and the JSON `fohm-scaffold new --from` reads. */
const briefUrl = (s: Submission) => `${siteUrl}/app-builder/submissions/${s.id}/brief`

/** The keyed links a brief carries (owner.ts): each opens its one path without the password. */
async function linksOf(s: Submission) {
  const prototype = prototypeUrlOf(s)
  return {
    prototype: prototype ? await keyedUrl(prototype) : undefined,
    briefJson: await keyedUrl(`${briefUrl(s)}.json`),
  }
}

/** The subject researched for a submission's idea (subject.ts), with its sources, for the brief; empty when none was found. */
async function subjectOf(s: Submission) {
  const idea = plain(s.answers.idea, 600)
  const found = idea.length >= 12 ? await readSubject(subjectKey(idea)).catch(() => null) : null
  if (!found) return ''
  const sources = found.sources.map((x) => `- [${x.title.replace(/[[\]]/g, '')}](${x.url})`).join('\n')
  return `${subjectSaid(found)}${sources ? `\n\nSources:\n${sources}` : ''}`
}

/** The market researched for a submission: its prototype's, else what was found for its idea in the conversation (market.ts). */
async function marketOf(s: Submission) {
  const kept = s.prototype ? await readMarket(s.prototype).catch(() => null) : null
  if (kept) return kept
  const idea = plain(s.answers.idea, 600)
  return idea.length >= 12 ? await readIdeaMarket(subjectKey(idea)).catch(() => null) : null
}

/**
 * Every note on a prototype, in its order, none dropped: each screen's own (kept as typed), then any
 * sent whole before and not since written over on its screen (saved as typed whole, then those sent
 * with a submission's details). The notes are the prototype's, so every submission of it shows the latest.
 */
async function notesOn(prototype: string | undefined, screens: ReturnType<typeof screensIn>, sentWith = '') {
  const [files, sentWhole] = prototype ? await Promise.all([readScreenNoteFiles(prototype).catch(() => []), savedNotes({prototype}).catch(() => null)]) : [[], null]
  return notesInOrder(mergeNotes(files, [notesFromLines(sentWhole?.text ?? '', screens), notesFromLines(sentWith, screens)]), screens)
}

/** The prototype they tapped through, and every note on it. */
export async function drawnOf(s: Submission): Promise<{drawn?: PrototypeBrief; notes: BriefNote[]; saved: Awaited<ReturnType<typeof readPrototype>>}> {
  const saved = s.prototype ? await readPrototype(s.prototype).catch(() => null) : null
  const notes = await notesOn(s.prototype, saved ? screensIn(saved.job, saved.units) : [], s.contact?.notes)
  return {drawn: saved ? prototypeBrief(saved.job, saved.units, () => notes) : undefined, notes, saved}
}

/** A prototype's notes as the visitor sees them again (Your apps, the prototype opened again). */
export async function notesOfPrototype(prototype: string): Promise<BriefNote[]> {
  const saved = await readPrototype(prototype).catch(() => null)
  return notesOn(prototype, saved ? screensIn(saved.job, saved.units) : [])
}

/** The brief to give Claude, made from what was saved. */
export async function briefOf(s: Submission) {
  const answers = answersOf(s)
  return claudePrompt(resolveOptions(answers).options, answers, {
    ...(await linksOf(s)),
    subject: await subjectOf(s),
    ...(await drawnOf(s)),
    market: await marketOf(s),
    approved: s.contact?.approved,
  })
}

/** The keyed link to the brief's markdown: what a Claude session is handed to build the app from. */
export const keyedBriefUrl = (s: Submission) => keyedUrl(briefUrl(s))

/**
 * The brief as `fohm-scaffold new --from` reads it (its lib/brief.mjs, version 1): the answers as its options,
 * the rest of the answers and the prototype's link for the new-app skill, and the markdown brief, which the new
 * app keeps as docs/BRIEF.md. Never the visitor's email or contact details, and never a link to the submission's
 * page or to this file: the brief is committed into the new app.
 */
export async function briefJson(s: Submission) {
  const given = answersOf(s)
  const {options} = resolveOptions(given)
  const {email: _email, ...answers} = given
  const [{prototype}, {drawn, notes}, market] = await Promise.all([linksOf(s), drawnOf(s), marketOf(s)])
  const approved = s.contact?.approved
  return {
    fohm: 'app-builder-brief',
    version: 1,
    at: s.at,
    // The faces the prototype was drawn in, as `new`'s option, so the app ships the type the owner approved.
    options: {...scaffoldOptions(options), ...(drawn ? {faces: drawn.look.faces} : {})},
    answers,
    ...(prototype ? {prototype} : {}),
    // The prototype part by part with its screens, and the owner's notes on them: kept in the new app as docs/PROTOTYPE.md.
    ...(drawn ? {plan: {summary: drawn.summary, decisions: drawn.decisions, units: drawn.units}, screens: drawn.screens} : {}),
    // The look they approved: the faces and the logo they picked go into the app as they are (src/lib/fonts.ts, src/lib/logo.ts).
    ...(drawn ? {look: drawn.look} : {}),
    notes,
    // The market the builder researched, kept in the new app as the start of docs/RESEARCH.md.
    ...(market ? {market} : {}),
    // When the owner approved the prototype with their notes and asked for it to be built: the build doesn't wait for another yes.
    ...(approved ? {approved} : {}),
    brief: claudePrompt(options, given, {prototype, subject: await subjectOf(s), drawn, notes, market, approved}),
  }
}
