/**
 * The logo round, for an owner without a logo: Claude draws a few marks for the app while it is
 * being designed, the visitor picks one, and it becomes the app's icon on every screen
 * (Style['icon'] with shape 'svg', drawn by prototype-doc.ts's iconMarkCss). Each mark is one
 * path on a 100 square, filled in one colour on the accent's square, as an app icon is.
 * Server only.
 */
import {askClaude, ClaudeError, DRAW_MODEL} from './claude'
import {cleanMarkPath} from './prototype-doc'
import {logoLines} from './references'
import type {Answers, Options} from './options'

export interface Mark {
  /** A word or two naming the idea: "Rising swell". */
  name: string
  /** What it stands for, in a line. */
  idea: string
  /** One SVG path on a 100 by 100 square, filled even-odd. */
  d: string
}

/**
 * The round follows charles-unreasonable-craft (LemonFace0309/charles-skills, MIT; vendored in
 * .claude/skills/charles-unreasonable-craft/): breadth first, past the first idea and the obvious
 * mark, then a fresh critic with no stake in the drawing scores every mark harshly and fixes or
 * drops it (CRITIC, below). Robert, Nov 2026.
 */
const SYSTEM = `You are a senior brand designer drawing logo marks for a new app's icon, held to an unreasonable bar: a mark good enough to sit on an Apple Design Award winner's home-screen icon. The first idea and what every other AI would draw are not good enough.

First, breadth (in your head, not in the answer): for this app, name the obvious mark (the clip-art one everyone else's AI would draw) so you can go past it, then list ideas along distinct axes: what members do, the goal or the place, the feeling the app gives, the name's letterform, and one creative risk that might take the brand somewhere unexpected. Keep the four strongest, from four different axes, and make one of them the creative risk.

Each is a symbol only (no words, no letters unless it is a monogram), drawn as ONE SVG path on a 100 by 100 square, filled in a single colour with the even-odd rule (so a shape inside another cuts a hole). It sits in white on the app's coloured square, at home-screen size (about 60 pixels) and in a 29 pixel settings row, so:
- Bold, simple geometry that reads at 29 pixels: a few confident shapes, no hairlines, no detail under 6 units wide, counters at least 8 units open.
- Optically centred and balanced, not just mathematically: fill most of the square from about 12 to 88 on both axes, a round or pointed shape reaching a little further than a flat one.
- Absolute commands (M, L, H, V, C, Q, A, Z), numbers with at most one decimal, closed shapes.
- Never a cliché clip-art icon (a dumbbell, a generic heart, a lightbulb, a leaf in a circle, a swoosh), never an AI-logo tell (a sparkle, a gradient orb, interlocking rings, a hexagon of nothing), and never another brand's mark.

Reply with the four marks as JSON: {"marks": [{"name": "Rising swell", "idea": "A wave building under a horizon line: the step up to bigger surf.", "d": "M 12 70 C ... Z"}]}. Put the creative risk last, and say in its idea what it risks.`

/**
 * The critic: a fresh pass with no stake in the drawing, as charles-unreasonable-craft's critique
 * asks. It scores each mark out of 10 and returns the marks that meet the bar, fixed where it can.
 */
const CRITIC = `You are a harsh, independent critic on an Apple Design Award jury, reviewing logo marks another designer drew for an app's icon. You have no stake in them. Each mark is one SVG path on a 100 by 100 square, filled white (even-odd) on the app's coloured square.

Score each mark out of 10 against:
- Legibility at 29 and 58 pixels: does it still read when each unit is a third of a pixel? Thin parts, tight counters and small details fail.
- Distinctiveness: could it be clip-art, a stock icon or what any AI would draw for this kind of app (a dumbbell, a heart, a leaf, a swoosh, a sparkle, an orb)? Would someone remember it?
- Fit: does it belong to this app, its members and its colour, and say something true about it?
- Craft: optical balance and centring, consistent stroke weights, curves that flow, no accidental slivers or kinks.

Then return only the marks that score 7 or more, in the order you rank them, each improved where you can make it better without changing its idea (thicken, open a counter, rebalance, simplify): give its full corrected path in the same rules (absolute commands, at most one decimal, closed shapes, inside 0 to 100). Keep its name; you may sharpen its idea line. Never invent a new mark. If none reaches 7, return the best two, fixed.

Reply as JSON: {"marks": [{"name": "...", "idea": "...", "d": "M ... Z"}]}`

/** The answer's shape, held by the API (structured outputs): a stray quote in an idea once broke the whole round. */
const MARKS_SCHEMA = {
  type: 'object',
  properties: {
    marks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {name: {type: 'string'}, idea: {type: 'string'}, d: {type: 'string'}},
        required: ['name', 'idea', 'd'],
        additionalProperties: false,
      },
    },
  },
  required: ['marks'],
  additionalProperties: false,
}

const plainText = (v: unknown, most: number) => (typeof v === 'string' ? v.replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim().slice(0, most) : '')

/** Claude's marks, checked: real path data only, a name and a line each, four at most. */
export function parseMarks(answer: string): Mark[] {
  const raw = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)) as {marks?: unknown}
  const marks = (Array.isArray(raw.marks) ? raw.marks : [])
    .map((m: Record<string, unknown>) => ({name: plainText(m?.name, 40), idea: plainText(m?.idea, 160), d: cleanMarkPath(m?.d)}))
    .filter((m) => m.d)
    .slice(0, 4)
  if (!marks.length) throw new Error('No marks in the answer')
  return marks
}

export async function drawMarks(o: Options, answers: Answers, deadline: number): Promise<Mark[]> {
  const about = [
    `The app: ${o.name}.`,
    answers.idea && `What it does, and for whom: ${answers.idea}`,
    answers.business && `The business: ${answers.business}`,
    answers.doing && `What people do in it: ${answers.doing}`,
    answers.goals && `What they work towards: ${answers.goals}`,
    answers.inspiration && `Apps the owner likes the look of: ${answers.inspiration}`,
    logoLines(answers.logoLikes).length &&
      `App icons the owner likes, so lean the four concepts towards these kinds of mark (never their shapes):\n${logoLines(answers.logoLikes).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n')
  // Asked twice at most: an answer with no usable path is drawn again rather than left empty, and
  // if the API turns the schema down (a 400), the second time goes without it.
  let schema: Record<string, unknown> | undefined = MARKS_SCHEMA
  for (let attempt = 0; ; attempt++) {
    try {
      const drawn = parseMarks(await askClaude({model: DRAW_MODEL(), system: [SYSTEM], user: about, maxTokens: 6_000, deadline, schema}))
      return await critiqued(drawn, about, deadline, schema)
    } catch (e) {
      if (attempt >= 1 || deadline - Date.now() < 30_000) throw e
      if (e instanceof ClaudeError && e.status === 400) schema = undefined
      console.warn('[logos] again:', e instanceof Error ? e.message : e)
    }
  }
}

/** Time the critic needs to answer; with less left, the marks go out as drawn. */
const CRITIC_NEEDS_MS = 35_000

/**
 * The fresh critic's pass over the drawn marks. It never costs the visitor their marks: out of
 * time, or any failure, and they get the marks as drawn.
 */
async function critiqued(drawn: Mark[], about: string, deadline: number, schema?: Record<string, unknown>): Promise<Mark[]> {
  if (deadline - Date.now() < CRITIC_NEEDS_MS) return drawn
  try {
    const user = `${about}\n\nThe marks drawn for it:\n${JSON.stringify({marks: drawn})}`
    const kept = parseMarks(await askClaude({model: DRAW_MODEL(), system: [CRITIC], user, maxTokens: 6_000, deadline, schema}))
    console.info('[logos] critic kept', kept.length, 'of', drawn.length, kept.map((m) => m.name).join(', '))
    return kept
  } catch (e) {
    console.warn('[logos] critic:', e instanceof Error ? e.message : e)
    return drawn
  }
}
