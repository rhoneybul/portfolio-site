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
import {readPrototype, readScreenNotes, readSubject} from './prototypes'
import {notesFromLines, notesInOrder, prototypeBrief, screensIn, type BriefNote, type PrototypeBrief} from './prototype-brief'
import {subjectKey, subjectSaid} from './subject'

export interface Contact {
  name: string
  email: string
  note: string
  /** Their notes on the prototype's screens, a screen to a line (components/prototype-notes.ts). */
  notes?: string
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

/**
 * The prototype they tapped through, and their notes on its screens: as kept a screen at a time,
 * else as last sent whole (the notes saved as typed before that, or those sent with their details).
 * The notes are the prototype's, so every submission of one prototype shows the latest.
 */
export async function drawnOf(s: Submission): Promise<{drawn?: PrototypeBrief; notes: BriefNote[]}> {
  const [saved, kept] = await Promise.all([
    s.prototype ? readPrototype(s.prototype).catch(() => null) : null,
    s.prototype ? readScreenNotes(s.prototype).catch(() => []) : [],
  ])
  const screens = saved ? screensIn(saved.job, saved.units) : []
  let notes = notesInOrder(kept, screens)
  if (!notes.length) {
    const sentWhole = await savedNotes(s).catch(() => null)
    notes = notesFromLines(sentWhole?.text || s.contact?.notes || '', screens)
  }
  return {drawn: saved ? prototypeBrief(saved.job, saved.units, () => notes) : undefined, notes}
}

/**
 * A prototype's notes as the visitor sees them again (Your apps, the prototype opened again): kept a
 * screen at a time, else those it saved whole before, matched to their screens by title.
 */
export async function notesOfPrototype(prototype: string): Promise<BriefNote[]> {
  const kept = await readScreenNotes(prototype).catch(() => [])
  if (kept.length) return kept.map(({screen, title, text}) => ({screen, title, text}))
  const sentWhole = await savedNotes({prototype}).catch(() => null)
  if (!sentWhole?.text) return []
  const saved = await readPrototype(prototype).catch(() => null)
  return notesFromLines(sentWhole.text, saved ? screensIn(saved.job, saved.units) : [])
}

/** The brief to give Claude, made from what was saved. */
export async function briefOf(s: Submission) {
  return claudePrompt(resolveOptions(s.answers).options, s.answers, {...(await linksOf(s)), subject: await subjectOf(s), ...(await drawnOf(s))})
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
  const {options} = resolveOptions(s.answers)
  const {email: _email, ...answers} = s.answers
  const [{prototype}, {drawn, notes}] = await Promise.all([linksOf(s), drawnOf(s)])
  return {
    fohm: 'app-builder-brief',
    version: 1,
    at: s.at,
    options: scaffoldOptions(options),
    answers,
    ...(prototype ? {prototype} : {}),
    // The prototype part by part with its screens, and the owner's notes on them: kept in the new app as docs/PROTOTYPE.md.
    ...(drawn ? {plan: {summary: drawn.summary, decisions: drawn.decisions, units: drawn.units}, screens: drawn.screens} : {}),
    notes,
    brief: claudePrompt(options, s.answers, {prototype, subject: await subjectOf(s), drawn, notes}),
  }
}
