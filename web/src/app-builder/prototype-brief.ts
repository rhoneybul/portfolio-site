/**
 * The prototype the visitor tapped through, and their notes on it, as the brief carries them to
 * Claude: every part of the plan with the screens drawn in it, each note against its screen, so
 * the real app starts from what the owner saw and asked to change. In the markdown brief and in
 * brief.json, which `fohm-scaffold new --from` keeps in the new app (docs/PROTOTYPE.md). Server only.
 */
import type {Drawn, Frame, Job, Style} from './prototype-doc'
import {HOUSE, TYPE_FACES, cleanMarkPath, screensOf} from './prototype-doc'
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

/**
 * The look the owner approved on the prototype, as the real one and the app must keep it: the faces
 * (fohm-scaffold's `faces`, the same pairing the prototype was drawn in) and the logo they picked (its
 * path on a 100 square, fohm-scaffold's src/lib/logo.ts), with the canvas, corners and colours.
 */
export interface BriefLook {
  faces: Style['type']
  display: string
  text: string
  /** The mark picked in the logo round, when one was: one SVG path on a 100 square, filled even-odd. */
  mark?: string
  /** The stand-in drawn when none was picked: a shape, or a monogram's letters. */
  icon?: string
  accent: string
  canvas: Style['canvas']
  corners: Style['corners']
  home: Style['home']
  palette?: Style['palette']
}

export function lookOf(job: Job): BriefLook {
  const st = job.look.style ?? HOUSE
  const mark = st.icon.shape === 'svg' ? cleanMarkPath(st.icon.d) : ''
  const faces = TYPE_FACES[st.type] ? st.type : HOUSE.type
  return {
    faces,
    display: TYPE_FACES[faces].display,
    text: TYPE_FACES[faces].text,
    ...(mark ? {mark} : {icon: st.icon.shape === 'monogram' ? `a monogram, ${st.icon.letters}` : `a ${st.icon.shape === 'svg' ? HOUSE.icon.shape : st.icon.shape}`}),
    accent: job.look.accent.toUpperCase(),
    canvas: st.canvas,
    corners: st.corners,
    home: st.home,
    ...(st.palette ? {palette: st.palette} : {}),
  }
}

export interface PrototypeBrief {
  summary: string
  decisions: string[]
  units: {id: string; title: string; frame: Frame; shows: string; layout?: string}[]
  screens: BriefScreen[]
  notes: BriefNote[]
  look: BriefLook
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

/**
 * Notes sent whole, before notes were kept a screen at a time ("Title: note", a screen to a line),
 * matched to a screen by its title where one fits. A line that doesn't start a note (a note that ran
 * over several lines) stays with the note before it.
 */
export function notesFromLines(text: string, screens: BriefScreen[]): BriefNote[] {
  const titles = new Set(screens.map((s) => s.title))
  const notes: BriefNote[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const at = line.indexOf(': ')
    const title = at > 0 ? line.slice(0, at) : ''
    const starts = Boolean(title) && title.length <= 60 && (titles.has(title) || !titles.size || !notes.length)
    if (starts) notes.push({screen: screens.find((s) => s.title === title)?.id, title, text: line.slice(at + 2)})
    else if (notes.length) notes[notes.length - 1].text += `\n${line}`
    else notes.push({title: 'The prototype', text: line})
  }
  return notes
}

/**
 * Every note on a prototype, none dropped: each screen's own file (its latest word, a deletion
 * included), then the notes sent whole before (`older`, newest first), each kept for a screen with no
 * file of its own, and kept whole where it matched no screen. The same note twice is kept once.
 */
export function mergeNotes(files: Pick<ScreenNoteSaved, 'screen' | 'title' | 'text'>[], older: BriefNote[][]): BriefNote[] {
  const covered = new Set(files.map((f) => f.screen))
  const notes: BriefNote[] = files.filter((f) => f.text.trim()).map(({screen, title, text}) => ({screen, title, text: text.trim()}))
  const seen = new Set(notes.map((n) => `${n.title}\u0000${n.text}`))
  for (const batch of older)
    for (const n of batch) {
      if (n.screen && covered.has(n.screen)) continue
      const key = `${n.title}\u0000${n.text.trim()}`
      if (seen.has(key)) continue
      seen.add(key)
      if (n.screen) covered.add(n.screen)
      notes.push({...n, text: n.text.trim()})
    }
  return notes
}

/** The notes in the prototype's order; any on a screen it no longer has, or on none, after. */
export function notesInOrder(notes: BriefNote[], screens: BriefScreen[]): BriefNote[] {
  const order = new Map(screens.map((s, i) => [s.id, i]))
  return notes
    .map((n, k) => ({n: {...n, screen: n.screen && order.has(n.screen) ? n.screen : undefined}, i: n.screen ? (order.get(n.screen) ?? Infinity) : Infinity, k}))
    .filter(({n}) => n.text)
    .sort((a, b) => a.i - b.i || a.k - b.k)
    .map(({n}) => n)
}

export function prototypeBrief(job: Job, units: Drawn[], notes: (screens: BriefScreen[]) => BriefNote[]): PrototypeBrief {
  const screens = screensIn(job, units)
  return {
    summary: job.plan.summary,
    decisions: job.plan.decisions ?? [],
    units: job.plan.units.map(({id, title, frame, shows, layout}) => ({id, title, frame, shows, ...(layout ? {layout} : {})})),
    screens,
    notes: notes(screens),
    look: lookOf(job),
  }
}

/** A note as markdown keeps it: HTML tags taken out, everything else (a "<" or ">" in a sentence included) as written, on one line. */
const clean = (s: string) => s.replace(/<\/?[a-z][a-z0-9-]*(\s[^<>]*)?\/?>/gi, '').replace(/\s+/g, ' ').trim()

/** The notes, a screen to a line, as Claude reads them; '' when there are none. */
export function notesMarkdown(notes: BriefNote[]) {
  if (!notes.length) return ''
  return `## ${NOTES_HEADING}

I tapped through the app builder's prototype and wrote these on its screens. They're changes I asked for, as much my answer as anything above: make each one on the real prototype, or tell me in a line why not, and list them on the checklist until each is done. Don't ask me to approve the prototype while one is open.

${notes.map((n) => `- [ ] **${clean(n.title)}**${n.screen ? ` (screen \`${n.screen}\`)` : ''}: ${clean(n.text)}`).join('\n')}
`
}

/**
 * The look, as the brief tells Claude: the faces and the logo are settled, so the Claude Design prototype
 * is drawn in them and the app ships them, and what the owner approved is what they get.
 */
export function lookMarkdown(l: BriefLook) {
  const shades = l.palette ? `, the scheme's shades ${l.palette.bg} (canvas), ${l.palette.surface} (cards), ${l.palette.deep} (deep) and ${l.palette.tint} (tint)` : ''
  return `## The look I approved

The app builder's prototype was drawn in this, and it's what I approved: the Claude Design prototype is drawn in it, and the app ships it, so what I saw is what I get. Change none of it unless I ask.

- **Faces:** ${l.display} for titles, headings, numbers and buttons; ${l.text} for the rest (fohm-scaffold's \`faces\`: \`${l.faces}\`). Load these on the Claude Design canvas from Google Fonts; never another face.
- **Logo:** ${
    l.mark
      ? `the mark I picked in the builder's logo round, one SVG path on a 100 square, filled with the even-odd rule, in white on the accent's square. It's my logo: no logo round. Use it wherever the app signs itself (the icon, the launch screen, the landing page, sign-in, loading, the dashboard), and it goes into src/lib/logo.ts as it is.\n\n  \`\`\`svg\n  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill-rule="evenodd" d="${l.mark}"/></svg>\n  \`\`\``
      : `none picked: the prototype showed ${l.icon} as a stand-in, so the logo round decides it, and the mark picked there is used everywhere from then on.`
  }
- **Colours:** the accent ${l.accent}, on a ${l.canvas} canvas${shades}.
- **Shape:** ${l.corners} corners; Home leads with ${l.home === 'photo' ? 'a photo of the goal' : 'the list of what’s next'}.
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
