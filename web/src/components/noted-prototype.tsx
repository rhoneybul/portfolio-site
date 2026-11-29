'use client'

import {useState} from 'react'
import {PrototypeFrame} from '@/components/prototype-frame'
import type {Drawn, Frame, Job} from '@/app-builder/prototype-doc'
import type {BriefNote, BriefScreen} from '@/app-builder/prototype-brief'

/**
 * The prototype a visitor tapped through, with their note beside each screen, for Fohm on the
 * submission's page: step through it, or tap a screen in the list (a dot on each with a note), and
 * the note on the screen showing is beside it, as they wrote it. Read only.
 */

const VIEWS: {frame: Frame; label: string}[] = [
  {frame: 'phone', label: 'The app'},
  {frame: 'laptop', label: 'The dashboard'},
  {frame: 'web', label: 'The landing page'},
]

export function NotedPrototype({job, units, screens, notes}: {job: Pick<Job, 'look' | 'plan'>; units: Drawn[]; screens: BriefScreen[]; notes: BriefNote[]}) {
  const noteOn = new Map(notes.filter((n) => n.screen).map((n) => [n.screen!, n]))
  const views = VIEWS.filter((v) => screens.some((s) => s.frame === v.frame))
  // The first view with a note on it, and the first noted screen in it: where the visitor had most to say.
  const firstNoted = screens.find((s) => noteOn.has(s.id))
  const [view, setView] = useState<Frame>(firstNoted?.frame ?? views[0]?.frame ?? 'phone')
  const inView = screens.filter((s) => s.frame === view)
  const [at, setAt] = useState(firstNoted?.frame === view ? firstNoted.id : (inView[0]?.id ?? ''))
  const i = Math.max(0, inView.findIndex((s) => s.id === at))
  const here = inView[i]
  const note = here ? noteOn.get(here.id) : undefined
  const frameUnits = units.filter((u) => job.plan.units.find((p) => p.id === u.id)?.frame === view)
  const counts = (frame: Frame) => screens.filter((s) => s.frame === frame && noteOn.has(s.id)).length
  const offScreen = notes.filter((n) => !n.screen)

  const show = (frame: Frame) => {
    setView(frame)
    const list = screens.filter((s) => s.frame === frame)
    setAt((list.find((s) => noteOn.has(s.id)) ?? list[0])?.id ?? '')
  }

  if (!views.length) return null
  return (
    <div className="noted">
      {views.length > 1 && (
        <div className="noted__views" role="tablist" aria-label="Which part of the prototype">
          {views.map((v) => (
            <button key={v.frame} type="button" role="tab" aria-selected={v.frame === view} className={v.frame === view ? 'is-active' : undefined} onClick={() => show(v.frame)}>
              {v.label}
              {counts(v.frame) > 0 && <span className="noted__count">{counts(v.frame)}</span>}
            </button>
          ))}
        </div>
      )}
      <div className={`noted__body noted__body--${view}`}>
        <PrototypeFrame key={view} look={job.look} units={frameUnits} view={view} title={`The prototype: ${VIEWS.find((v) => v.frame === view)?.label}`} tour={{at, onAt: setAt}} />
        <div className="noted__side">
          <div className="noted__here">
            <span className="label">
              Screen {i + 1} of {inView.length}
            </span>
            <strong>{here?.title ?? 'Loading its screens'}</strong>
            {note ? (
              <blockquote className="noted__note">
                <span>Their note</span>
                {note.text}
              </blockquote>
            ) : (
              <p className="noted__none">No note on this screen.</p>
            )}
            <div className="noted__steps">
              <button type="button" className="btn btn-outline" disabled={i === 0} onClick={() => setAt(inView[i - 1].id)}>
                ← Back
              </button>
              <button type="button" className="btn btn-outline" disabled={i >= inView.length - 1} onClick={() => setAt(inView[i + 1].id)}>
                Next →
              </button>
            </div>
          </div>
          <nav className="gen__screens noted__screens" aria-label="Its screens: a dot on each with a note">
            {inView.map((s) => (
              <button
                key={s.id}
                type="button"
                className={[s.id === here?.id && 'is-active', noteOn.has(s.id) && 'has-note'].filter(Boolean).join(' ') || undefined}
                aria-current={s.id === here?.id ? 'true' : undefined}
                onClick={() => setAt(s.id)}
              >
                {s.title}
                {noteOn.has(s.id) && <span className="sr-only"> (has a note)</span>}
              </button>
            ))}
          </nav>
        </div>
      </div>
      {offScreen.length > 0 && (
        <div className="noted__off">
          <span className="label">Notes on no one screen</span>
          <ul>
            {offScreen.map((n, k) => (
              <li key={k}>
                <strong>{n.title}</strong>: {n.text}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
