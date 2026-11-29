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
/** How long typing has to pause before a screen's note is saved. */
const PAUSE = 1200

let scope = ''
let build = ''
let notes: Record<string, ScreenNote> = {}
let saving: Saving = 'idle'
const listeners = new Set<() => void>()
/** The screens changed here and not yet saved, each with its timer. */
const pending = new Map<string, ReturnType<typeof setTimeout>>()

function keepInTab() {
  if (!scope) return
  try {
    sessionStorage.setItem(keyOf(scope), JSON.stringify(notes))
  } catch {
    // No storage in a locked-down browser: the server keeps them.
  }
}

const emit = () => listeners.forEach((l) => l())

function setSaving(s: Saving) {
  saving = s
  emit()
}

/** How long a save that failed (offline, the server down) waits before it's tried again. */
const RETRY = 8000

/** Sends one screen's note; keepalive, so a save begun as the tab closes still lands. */
function send(id: string) {
  pending.delete(id)
  if (!build) return
  const note = notes[id]
  const from = build
  const again = () => {
    setSaving('failed')
    if (build === from && !pending.has(id)) pending.set(id, setTimeout(() => send(id), RETRY))
  }
  setSaving('saving')
  fetch(`/api/prototype/build/${from}/notes`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({screen: id, title: note?.title ?? id, text: note?.text ?? ''}),
    keepalive: true,
  })
    .then((res) => {
      if (res.ok) setSaving(pending.size ? 'saving' : 'saved')
      // Signed out or the link run out: trying again won't help, and the box says it isn't saved.
      else if (res.status >= 500) again()
      else setSaving('failed')
    })
    .catch(again)
}

/** Saves every screen still waiting, at once (the tab is being hidden or closed). */
function flush() {
  for (const [id, timer] of pending) {
    clearTimeout(timer)
    send(id)
  }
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
  keepInTab()
  emit()
  clearTimeout(pending.get(id))
  pending.set(
    id,
    setTimeout(() => send(id), PAUSE),
  )
}

/** Opens a prototype's notes: this tab's first, then the server's for every screen not changed here since. */
async function open(prototype: string, buildId: string) {
  flush()
  scope = prototype
  build = buildId
  saving = 'idle'
  let kept: Record<string, ScreenNote> = {}
  try {
    kept = JSON.parse(sessionStorage.getItem(keyOf(prototype)) ?? 'null') ?? {}
    // Notes from before they belonged to a prototype: this tab's, so this prototype's.
    const legacy = sessionStorage.getItem(LEGACY)
    if (legacy && !Object.keys(kept).length) kept = JSON.parse(legacy) as Record<string, ScreenNote>
    sessionStorage.removeItem(LEGACY)
  } catch {
    kept = {}
  }
  notes = kept
  emit()
  // A note kept only in this tab (from before notes were saved a screen at a time) goes to the server.
  const local = new Set(Object.keys(kept))
  if (!buildId) return
  try {
    const res = await fetch(`/api/prototype/build/${buildId}/notes`, {cache: 'no-store'})
    if (!res.ok || scope !== prototype) return
    const {notes: saved} = (await res.json()) as {notes: {screen: string; title: string; text: string}[]}
    const next = {...notes}
    for (const n of saved) {
      if (!pending.has(n.screen)) next[n.screen] = {title: n.title, text: n.text}
      local.delete(n.screen)
    }
    notes = next
    keepInTab()
    emit()
    for (const id of local) if (notes[id] && !pending.has(id)) send(id)
  } catch {
    // Offline: this tab's notes show, and save once it's back.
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
