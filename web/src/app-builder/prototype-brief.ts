/**
 * The prototype the visitor tapped through, and their notes on it, as the brief carries them to
 * Claude: every part of the plan with the screens drawn in it, each note against its screen, so
 * the real app starts from what the owner saw and asked to change. In the markdown brief and in
 * brief.json, which `fohm-scaffold new --from` keeps in the new app (docs/PROTOTYPE.md). Server only.
 */
import type {Drawn, Frame, Job} from './prototype-doc'
import {screensOf} from './prototype-doc'
import type {ScreenNoteSaved} from './prototypes'

/** The heading both briefs give the notes; fohm-scaffold's new-app skill looks for it by name. */
export const NOTES_HEADING = 'My notes on the prototype'

export interface BriefScreen {
  id: string
  title: string
  unit: string
  frame: Frame
}

export interface BriefNote {
  /** The screen's id, when the note is on a screen the prototype still has. */
  screen?: string
  title: string
  text: string
}

export interface PrototypeBrief {
  summary: string
  decisions: string[]
  units: {id: string; title: string; frame: Frame; shows: string; layout?: string}[]
  screens: BriefScreen[]
  notes: BriefNote[]
}

const FRAMES: Frame[] = ['phone', 'laptop', 'web']
const FRAME_NAME: Record<Frame, string> = {phone: 'the app, on a phone', laptop: 'the dashboard', web: 'the landing page'}

/** Every screen the prototype draws, in the plan's order, with the part it's in. */
export function screensIn(job: Job, units: Drawn[]): BriefScreen[] {
  return job.plan.units.flatMap((u) => {
    const drawn = units.find((d) => d.id === u.id)
    if (!drawn) return []
    return FRAMES.flatMap((frame) => screensOf([drawn], frame).map((s) => ({id: s.id, title: s.title, unit: u.id, frame})))
  })
}

/** Lines sent whole, before notes were kept a screen at a time ("Title: note"), matched to a screen by its title where one fits. */
export function notesFromLines(text: string, screens: BriefScreen[]): BriefNote[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const at = line.indexOf(': ')
      const title = at > 0 ? line.slice(0, at) : ''
      const screen = title ? screens.find((s) => s.title === title) : undefined
      return title ? {screen: screen?.id, title, text: line.slice(at + 2)} : {title: 'The prototype', text: line}
    })
}

/** The notes kept a screen at a time, in the prototype's order; any on a screen it no longer has, after. */
export function notesInOrder(saved: Pick<ScreenNoteSaved, 'screen' | 'title' | 'text'>[], screens: BriefScreen[]): BriefNote[] {
  const order = new Map(screens.map((s, i) => [s.id, i]))
  return saved
    .map((n) => ({screen: order.has(n.screen) ? n.screen : undefined, title: n.title, text: n.text.trim(), i: order.get(n.screen) ?? Infinity}))
    .filter((n) => n.text)
    .sort((a, b) => a.i - b.i)
    .map(({i: _i, ...n}) => n)
}

export function prototypeBrief(job: Job, units: Drawn[], notes: (screens: BriefScreen[]) => BriefNote[]): PrototypeBrief {
  const screens = screensIn(job, units)
  return {
    summary: job.plan.summary,
    decisions: job.plan.decisions ?? [],
    units: job.plan.units.map(({id, title, frame, shows, layout}) => ({id, title, frame, shows, ...(layout ? {layout} : {})})),
    screens,
    notes: notes(screens),
  }
}

const clean = (s: string) => s.replace(/<[^>]*>/g, '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim()

/** The notes, a screen to a line, as Claude reads them; '' when there are none. */
export function notesMarkdown(notes: BriefNote[]) {
  if (!notes.length) return ''
  return `## ${NOTES_HEADING}

I tapped through the app builder's prototype and wrote these on its screens. They're changes I asked for, as much my answer as anything above: make each one on the real prototype, or tell me in a line why not, and list them on the checklist until each is done. Don't ask me to approve the prototype while one is open.

${notes.map((n) => `- [ ] **${clean(n.title)}**${n.screen ? ` (screen \`${n.screen}\`)` : ''}: ${clean(n.text)}`).join('\n')}
`
}

/** The prototype, part by part, with its screens and the note on each: what the real prototype starts from. */
export function prototypeMarkdown(p: PrototypeBrief, link?: string) {
  const noted = new Map(p.notes.filter((n) => n.screen).map((n) => [n.screen!, n]))
  const parts = p.units.map((u) => {
    const screens = p.screens.filter((s) => s.unit === u.id)
    const lines = screens.map((s) => {
      const n = noted.get(s.id)
      return `  - ${clean(s.title)} (\`${s.id}\`)${n ? `. **My note:** ${clean(n.text)}` : ''}`
    })
    return `- **${clean(u.title)}**, ${FRAME_NAME[u.frame]}: ${clean(u.shows)}${u.layout ? ` Layout: ${clean(u.layout)}` : ''}${lines.length ? `\n${lines.join('\n')}` : ''}`
  })
  return `## The prototype

The app builder drew this from my answers and I tapped through it${link ? ` (${link}, and the dashboard at ${link}${link.includes('?') ? '&' : '?'}view=laptop)` : ''}. It's the first draft of the real prototype, screen for screen: start from it, keep what I didn't ask to change, and build out what it doesn't have.

${clean(p.summary)}
${p.decisions.length ? `\nThe calls it made: ${p.decisions.map(clean).join(' ')}\n` : ''}
${parts.join('\n')}
`
}
