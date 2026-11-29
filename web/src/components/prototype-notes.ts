'use client'

import {useEffect, useRef, useSyncExternalStore} from 'react'

/**
 * The visitor's notes on their prototype, one per screen, as they tap through it: shared by every
 * phone on the page (the reveal's and the deck's), kept in this tab, saved to the server as they
 * type (useSavedNotes, under the prototype's id) and sent again with their interest
 * (components/build-dialog.tsx), so Rob reads what they thought of each screen.
 */

export interface ScreenNote {
  title: string
  text: string
}

const KEY = 'fohm-app-builder-notes'
let notes: Record<string, ScreenNote> = {}
const listeners = new Set<() => void>()

try {
  notes = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Record<string, ScreenNote>
} catch {
  // No storage on the server or in a locked-down browser: notes live in memory.
}

function emit() {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(notes))
  } catch {
    // Not kept: they still go with this page's interest.
  }
  listeners.forEach((l) => l())
}

/** The most one note can hold, and all of them together as Rob gets them (the server keeps no more: api/builder-event). */
export const NOTE_MAX = 600
export const NOTES_MAX = 4000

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
  emit()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const EMPTY: Record<string, ScreenNote> = {}

export const useNotes = () => useSyncExternalStore(subscribe, () => notes, () => EMPTY)

/** The notes as Rob reads them: a screen to a line. */
export const notesText = (all: Record<string, ScreenNote>) =>
  Object.values(all)
    .map((n) => `${n.title}: ${n.text.trim()}`)
    .join('\n')
    .slice(0, NOTES_MAX)

/** How long typing has to pause before the notes are saved. */
const PAUSE = 1500

/** Never the text of any notes: what was last saved, once a save has failed, so the next one sends again. */
const UNSAVED = '\u0000'

/**
 * Saves the notes to the server as they're typed: after a pause, and at once when the tab is hidden
 * or closed (keepalive, so that save still lands). Only a change since the last save is sent, and
 * nothing before the first note.
 */
export function useSavedNotes(prototype?: string) {
  const text = notesText(useNotes())
  const saved = useRef('')
  const save = useRef(() => {})
  save.current = () => {
    if (!prototype || text === saved.current) return
    saved.current = text
    const failed = () => {
      if (saved.current === text) saved.current = UNSAVED
    }
    fetch('/api/builder-event', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({event: 'notes', prototype, contact: {notes: text}}),
      keepalive: true,
    })
      .then((res) => res.ok || failed())
      .catch(failed)
  }

  useEffect(() => {
    if (text === saved.current) return
    const timer = setTimeout(() => save.current(), PAUSE)
    return () => clearTimeout(timer)
  }, [text])

  useEffect(() => {
    const now = () => save.current()
    const hidden = () => document.visibilityState === 'hidden' && now()
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', now)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', now)
    }
  }, [])
}
