'use client'

import {useEffect, useMemo, useRef, useState} from 'react'
import {SIZE, prototypeDocument, type Drawn, type Frame, type Look} from '@/app-builder/prototype-doc'
import {NOTE_MAX, roomFor, setNote, useNotes, useNotesSaving} from '@/components/prototype-notes'

/**
 * Claude's prototype of the visitor's app, in a sandboxed frame (scripts only, no same origin:
 * nothing in it reaches the page), drawn at the real size of the phone or the laptop and scaled to
 * fit. Its screens are listed beside it, and a tap on one goes there.
 */

/** The width a box has, as it changes. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const watch = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return [ref, width] as const
}

/** The tour driving a frame: the screen to show, and where a tap inside it went. */
export interface Tour {
  at?: string
  onAt: (id: string) => void
  /** The screens it found, for a prototype whose screens can't be read before it loads (screensOf). */
  onScreens?: (list: {id: string; title: string}[]) => void
}

/**
 * With `notes`, a box beside the screens takes the visitor's note on the screen showing
 * (prototype-notes.ts). With `tour`, the deck moves it from screen to screen and hears where a tap
 * went, so it has no list of its own; `bare` shows the device alone.
 */
export function PrototypeFrame({
  look,
  units,
  view,
  title,
  notes = false,
  tour,
  bare = false,
}: {
  look: Look
  units: Drawn[]
  view: Frame
  title: string
  notes?: boolean
  tour?: Tour
  bare?: boolean
}) {
  // It opens on the screen the tour is at, so coming back to it never starts it over.
  const [start] = useState(tour?.at ?? '')
  const doc = useMemo(() => prototypeDocument({look, units, view, start}), [look, units, view, start])
  const frame = useRef<HTMLIFrameElement>(null)
  const [box, width] = useWidth()
  const [screens, setScreens] = useState<{id: string; title: string}[]>([])
  const [at, setAt] = useState('')
  const [round, setRound] = useState(0)
  const {w, h} = SIZE[view]
  const scale = width ? Math.min(1, width / w) : 0
  const noted = useNotes()
  const onAt = useRef(tour?.onAt)
  onAt.current = tour?.onAt
  const onScreens = useRef(tour?.onScreens)
  onScreens.current = tour?.onScreens
  const wanted = tour?.at
  const wantedRef = useRef(wanted)
  wantedRef.current = wanted

  const go = (id: string) => frame.current?.contentWindow?.postMessage({fohm: 'go', id}, '*')

  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return
      const d = e.data as {fohm?: string; id?: string; tap?: boolean; list?: {id: string; title: string}[]}
      if (d?.fohm === 'screens' && Array.isArray(d.list)) {
        const list = d.list.slice(0, 60).map((s) => ({id: String(s.id), title: String(s.title).slice(0, 60)}))
        setScreens(list)
        onScreens.current?.(list)
        // The tour may have moved on while it loaded.
        if (wantedRef.current) go(wantedRef.current)
      }
      if (d?.fohm === 'at' && typeof d.id === 'string') {
        setAt(d.id)
        // Only a tap inside moves the tour: the echo of a move the tour asked for can arrive after
        // Back or Next has moved on again, and would drag the tour back to it.
        if (d.tap) onAt.current?.(d.id)
      }
    }
    window.addEventListener('message', hear)
    return () => window.removeEventListener('message', hear)
  }, [])

  useEffect(() => {
    if (wanted && wanted !== at) go(wanted)
    // Only a move of the tour sends it on; a tap inside has already put it there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted])
  const here = screens.find((s) => s.id === at)

  return (
    <div className={`gen gen--${view}`}>
      <div className="gen__device">
        <div className="gen__screen" ref={box} style={{aspectRatio: `${w} / ${h}`}}>
          {scale > 0 && (
            <iframe
              key={round}
              ref={frame}
              title={title}
              srcDoc={doc}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              style={{width: w, height: h, transform: `scale(${scale})`}}
            />
          )}
        </div>
      </div>
      {!tour && !bare && screens.length > 1 && (
        <div className="gen__side">
          <nav className="gen__screens" aria-label={`${title}: screens`}>
            {screens.map((s) => (
              <button
                key={s.id}
                type="button"
                className={[s.id === at && 'is-active', notes && noted[s.id] && 'has-note'].filter(Boolean).join(' ') || undefined}
                aria-current={s.id === at ? 'true' : undefined}
                onClick={() => go(s.id)}
              >
                {s.title}
              </button>
            ))}
            <button type="button" className="gen__again" onClick={() => setRound(round + 1)}>
              Start again
            </button>
          </nav>
          {notes && here && <ScreenNote id={here.id} title={here.title} />}
        </div>
      )}
    </div>
  )
}

/** The visitor's note on one screen, saved for Rob as they type it (prototype-notes.ts). */
export function ScreenNote({id, title}: {id: string; title: string}) {
  const noted = useNotes()
  const saving = useNotesSaving()
  const count = Object.keys(noted).length
  const room = roomFor(noted, id, title)
  const left = room - (noted[id]?.text.length ?? 0)
  return (
    <label className="gen__note">
      <span className="gen__note-title">Feedback on this screen: “{title}”</span>
      <span className="gen__note-help">Tell Rob what you’d change or keep here. It’s saved for him as you type.</span>
      <textarea
        rows={3}
        maxLength={room}
        placeholder="e.g. Make the sign-in buttons bigger, and lead with Apple"
        value={noted[id]?.text ?? ''}
        onChange={(e) => setNote(id, title, e.target.value)}
      />
      {count > 0 && (
        <em aria-live="polite">
          {count} {count === 1 ? 'note' : 'notes'} so far
          {saving === 'saving' ? ', saving…' : saving === 'failed' ? ': not saved yet, kept in this tab' : ', saved for Rob'}
        </em>
      )}
      {left <= 100 && (
        <em className="gen__note-room" aria-live="polite">
          {room === 0 ? 'Your notes are full: shorten another to add one here.' : `${left} ${left === 1 ? 'character' : 'characters'} left${room < NOTE_MAX ? ' across your notes' : ''}`}
        </em>
      )}
    </label>
  )
}

/** One drawn part, small and still: for the progress while the rest are drawn. */
export function PrototypeThumb({look, unit, view}: {look: Look; unit: Drawn; view: Frame}) {
  const doc = useMemo(() => prototypeDocument({look, units: [unit], view}), [look, unit, view])
  const [box, width] = useWidth()
  const {w, h} = SIZE[view]
  const scale = width ? width / w : 0
  return (
    <div className={`gen-thumb gen-thumb--${view}`} ref={box} style={{aspectRatio: `${w} / ${h}`}} aria-hidden>
      {scale > 0 && <iframe srcDoc={doc} sandbox="allow-scripts" tabIndex={-1} title="" style={{width: w, height: h, transform: `scale(${scale})`}} />}
    </div>
  )
}
