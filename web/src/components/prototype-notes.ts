'use client'

import {useEffect, useSyncExternalStore} from 'react'
import {NOTE_MAX, NOTES_MAX} from '@/app-builder/note-limits'

/**
 * The visitor's notes on their prototype, one per screen, as they tap through it. They belong to one
 * prototype: shared by every phone on its page (the reveal's and the tour's), kept in this tab, and
 * saved to the server a screen at a time as they type (/api/prototype/build/<id>/notes), so the
 * prototype opened again later, in any tab or from Your apps, shows them all. They're sent again
 * with the visitor's interest (components/build-dialog.tsx), and they're in the brief Claude builds from.
 */

export {NOTE_MAX, NOTES_MAX}

export interface ScreenNote {
  title: string
  text: string
}

type Saving = 'idle' | 'saving' | 'saved' | 'failed'

const LEGACY = 'fohm-app-builder-notes'
const keyOf = (prototype: string) => `${LEGACY}:${prototype}`
const dirtyKeyOf = (prototype: string) => `${keyOf(prototype)}:unsaved`
/** How long typing has to pause before a screen's note is saved. */
const PAUSE = 1200
/** How long a save that failed (offline, the server down) waits before it's tried again. */
const RETRY = 8000

let scope = ''
let build = ''
let notes: Record<string, ScreenNote> = {}
let saving: Saving = 'idle'
let savedOnce = false
const listeners = new Set<() => void>()
/** The screens changed in this tab that the server hasn't yet said it has: they win over its copy, and are sent again. Kept in the tab. */
let unsaved = new Set<string>()
/** Each screen's edits in this tab since its notes were opened, counted, so a save or a load knows whether it's stale. */
let edits = new Map<string, number>()
/** The screens waiting for their pause, each with its timer; those being sent; those changed again while being sent; those whose save failed. */
const pending = new Map<string, ReturnType<typeof setTimeout>>()
const sending = new Set<string>()
const sendAgain = new Set<string>()
const failed = new Set<string>()

function keepInTab() {
  if (!scope) return
  try {
    sessionStorage.setItem(keyOf(scope), JSON.stringify(notes))
    sessionStorage.setItem(dirtyKeyOf(scope), JSON.stringify([...unsaved]))
  } catch {
    // No storage in a locked-down browser: the server keeps them.
  }
}

const emit = () => listeners.forEach((l) => l())

function updateSaving() {
  // A save that failed says so until it goes through, even while it's being tried again.
  saving = failed.size ? 'failed' : pending.size || sending.size ? 'saving' : savedOnce ? 'saved' : 'idle'
  emit()
}

/**
 * Sends one screen's note, one save at a time per screen, so two can't land out of order; a change
 * made while one is on its way is sent once it's back. `now` (the tab closing) sends at once, with
 * keepalive, so it still lands.
 */
function send(id: string, now = false) {
  clearTimeout(pending.get(id))
  pending.delete(id)
  if (!build) return updateSaving()
  if (sending.has(id) && !now) {
    sendAgain.add(id)
    return
  }
  const note = notes[id]
  const from = build
  const version = edits.get(id) ?? 0
  const retry = () => {
    failed.add(id)
    if (build === from && !pending.has(id)) pending.set(id, setTimeout(() => send(id), RETRY))
  }
  sending.add(id)
  updateSaving()
  fetch(`/api/prototype/build/${from}/notes`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({screen: id, title: note?.title ?? id, text: note?.text ?? ''}),
    keepalive: true,
  })
    .then((res) => {
      if (res.ok) {
        failed.delete(id)
        savedOnce = true
        // Saved as it is now: nothing of this tab's left to send for it.
        if (build === from && (edits.get(id) ?? 0) === version) {
          unsaved.delete(id)
          keepInTab()
        }
      } else if (res.status >= 500) retry()
      // Signed out, or the link run out: trying again won't help; the box says it isn't saved, and the tab keeps it.
      else failed.add(id)
    })
    .catch(retry)
    .finally(() => {
      sending.delete(id)
      if (sendAgain.delete(id) && build === from) send(id)
      updateSaving()
    })
}

/** Saves every screen still waiting, at once (the tab is being hidden or closed). */
function flush() {
  for (const id of [...pending.keys()]) send(id, true)
}

/** How long this screen's note may be, so that every note together, as notesText writes them, stays within NOTES_MAX. */
export function roomFor(all: Record<string, ScreenNote>, id: string, title: string) {
  const others = Object.entries(all).filter(([k]) => k !== id)
  const used = others.reduce((n, [, x]) => n + x.title.length + 2 + x.text.trim().length + 1, 0)
  return Math.max(0, Math.min(NOTE_MAX, NOTES_MAX - used - title.length - 2))
}

export function setNote(id: string, title: string, text: string) {
  const next = {...notes}
  if (text.trim()) next[id] = {title, text: text.slice(0, roomFor(notes, id, title))}
  else delete next[id]
  notes = next
  unsaved.add(id)
  edits.set(id, (edits.get(id) ?? 0) + 1)
  keepInTab()
  emit()
  clearTimeout(pending.get(id))
  pending.set(
    id,
    setTimeout(() => send(id), PAUSE),
  )
  updateSaving()
}

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    return (JSON.parse(sessionStorage.getItem(key) ?? 'null') as T) ?? fallback
  } catch {
    return fallback
  }
}

/**
 * Opens a prototype's notes: this tab's first, then the server's. A screen changed in this tab and not
 * yet saved, or changed while the server's were on their way, keeps this tab's and is sent again;
 * every other screen takes the server's, and a note only this tab has is sent too. Nothing is lost.
 */
async function open(prototype: string, buildId: string) {
  flush()
  scope = prototype
  build = buildId
  savedOnce = false
  failed.clear()
  edits = new Map()
  let kept = readJson<Record<string, ScreenNote>>(keyOf(prototype), {})
  unsaved = new Set(readJson<string[]>(dirtyKeyOf(prototype), []))
  // Notes from before they belonged to a prototype: this tab's, so this prototype's, and none saved one at a time.
  const legacy = readJson<Record<string, ScreenNote> | null>(LEGACY, null)
  if (legacy && !Object.keys(kept).length) {
    kept = legacy
    for (const id of Object.keys(legacy)) unsaved.add(id)
  }
  try {
    sessionStorage.removeItem(LEGACY)
  } catch {
    // Nothing kept to tidy.
  }
  notes = kept
  keepInTab()
  updateSaving()
  if (!buildId) return
  try {
    const res = await fetch(`/api/prototype/build/${buildId}/notes`, {cache: 'no-store'})
    if (!res.ok || scope !== prototype) return
    const {notes: saved} = (await res.json()) as {notes: {screen: string; title: string; text: string}[]}
    const onServer = new Set<string>()
    const next = {...notes}
    for (const n of saved) {
      onServer.add(n.screen)
      if (!unsaved.has(n.screen) && !edits.has(n.screen)) next[n.screen] = {title: n.title, text: n.text}
    }
    // A note this tab has and the server doesn't: send it rather than lose it.
    for (const id of Object.keys(notes)) if (!onServer.has(id)) unsaved.add(id)
    notes = next
    keepInTab()
    emit()
    for (const id of unsaved) if (!pending.has(id) && !sending.has(id)) send(id)
  } catch {
    // Offline: this tab's notes show, and are sent once a save goes through.
  }
}

/**
 * Mounted once on a prototype's page (build-dialog.tsx): opens its notes, and saves what's waiting
 * when the tab is hidden or closed. `build` is the build's id on the server, `prototype` the prototype's.
 */
export function useNotesFor(prototype?: string, buildId?: string) {
  useEffect(() => {
    if (prototype) void open(prototype, buildId ?? '')
  }, [prototype, buildId])

  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && flush()
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', flush)
    }
  }, [])
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const EMPTY: Record<string, ScreenNote> = {}

export const useNotes = () => useSyncExternalStore(subscribe, () => notes, () => EMPTY)

/** Whether the notes are saved on the server: for the line under the note box. */
export const useNotesSaving = () => useSyncExternalStore(subscribe, () => saving, () => 'idle' as Saving)

/** The notes as Rob reads them: a screen to a line. */
export const notesText = (all: Record<string, ScreenNote>) =>
  Object.values(all)
    .map((n) => `${n.title}: ${n.text.trim()}`)
    .join('\n')
    .slice(0, NOTES_MAX)
