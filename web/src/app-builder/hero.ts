/**
 * The prototype landing page's hero, mocked up as one image the way charles-hero-mockups does it
 * (LemonFace0309/charles-skills, MIT; vendored in .claude/skills/charles-hero-mockups/, its prompt
 * text ported from scripts/heroes.py): one poster subject big enough to leave the frame, under a
 * named light, on a material field, a headline tied to the subject, a quiet real-site interface,
 * and one bold accent. Robert, Nov 2026.
 *
 * Claude writes the one page as the skill's concepts.json entry (heroConcept), the image model
 * renders it (renderHero), and the landing unit's drawn top is swapped for it (withHero). It is off
 * until OPENAI_API_KEY is set: with no key nothing here runs, and any failure leaves the landing
 * page as drawn, with its photo. Server only.
 */
import {get, put} from '@vercel/blob'
import {askClaude, DRAW_MODEL} from './claude'
import {submissionsOn} from './submissions'
import type {Job} from './prototype-doc'

export const heroOn = () => Boolean(process.env.OPENAI_API_KEY)

/** The skill's model (heroes.py MODEL), chosen there over Nano Banana in a side-by-side test. */
export const HERO_MODEL = () => process.env.PROTOTYPE_HERO_MODEL || 'gpt-image-2.6-sunburst'
const SIZE = '1536x1024'

/** craft.md's layouts, as heroes.py writes them into a prompt without a reference. */
export const LAYOUTS = {
  'left-headline': 'the headline fills the left half and the subject the right half',
  'word-behind': 'one giant word across the full width, the subject in front of it',
  split: 'the headline split across the frame, the subject between its words',
  centred: 'a symmetrical poster, the subject centred and the headline centred above or below it',
  vertical: 'the headline set vertically or on a curve beside the subject',
  macro: 'an extreme close-up of the subject filling the frame, the headline over a quiet part of it',
} as const

/** One page, in the skill's concepts.json shape (without a reference or variations: one render). */
export interface HeroConcept {
  brand: string
  what: string
  layout: keyof typeof LAYOUTS
  subject: string
  background: string
  light: string
  headline: string
  headline_note: string
  ui: string
  /** Field, second colour (type and quiet surfaces), accent: [name, hex] each. */
  palette: [string, string][]
  route?: 'tonal' | 'loud-field'
}

// ---------- The concept ----------

const CONCEPT = `You art-direct the first screen of a landing page as an image, by charles-hero-mockups' bar. The page sells the app described below; the image is a picture of its website hero, made by an image model.

The bar, every point:
1. A real business, clear in a second: a stranger names the offer from the picture, the wordmark and the button. Nav and button use the trade's own words.
2. One poster subject, big enough to leave the frame: one product, object or person, cropped by the frame, or one long part of it (silk, a rope, a wake, light rays, a splash) sweeping across and off an edge. Movement is welcome shot as a poster: one figure mid-movement filling the frame on a plain field. Never a small figure in a wide scene, never a whole product floating mid-frame.
3. One bold accent on a quiet field: the accent is the most vivid colour, 120-180 degrees around the wheel from the other two (75 at least), covering 15-30% of the frame, and it is the subject's own main colour (its light, paint or material). The field keeps at most 55% of the accent's chroma. The two regular colours are one dark and one light, far apart in lightness.
4. A headline tied to the subject: its light falls on the letters, it sweeps in front of some letters and behind others, its material runs into them, or one word takes the accent.
5. Type that runs behind the subject evenly spaced, as if the subject stepped in front afterwards; the subject may hide one letter of a word that stays readable, never more.
6. A material field from the brand's world (limewash, handmade paper, plaster, linen, brushed aluminium, frosted glass, snow grain, sandstone, rubber, enamel, risograph ink...), never a flat digital colour.
7. Photographed, not rendered, under one named light: two coloured gels from each side, god rays through haze, hard on-camera flash, the product's own glow, one stage spot on a dark stage, light through the accent material, or high sun with hard shadows. No fire, lava or lightning unless it is the product.
8. Three small captions at most, each real information (a date, a spec, a price, a place); none invented as fact (a price stays a [placeholder] word like "From £9 a month" only if the owner gave it).

The type system by what it sells: calm, wellness, craft: a high-contrast serif, light weight; technology, hardware: a wide, extended, heavy sans; tools and software: a heavy grotesk in sentence case, the last word in the accent; food, drink, festivals: one ultra-condensed giant word; fashion, dance, culture: a tall condensed italic serif split across the frame; sport and the outdoors: what fits the feeling.

Never another company's name, logo or product, and never a real person. The brand is the app's own name. The headline is one to four words: a plain promise, a name or a place, never an idiom pun. Prefer the app's own accent as the accent when it passes the formula; otherwise keep its hue family and choose the field and second colour so it does.

Reply as JSON: {"brand": "...", "what": "what it sells and to whom", "layout": one of ${Object.keys(LAYOUTS).join(', ')} (prefer the less obvious ones: split, vertical, macro, centred), "subject": "the poster subject in one sentence, its materials and light named", "background": "the field's material", "light": "the named setup and where it falls", "headline": "...", "headline_note": "instructions to the image model: the type system, which word takes the accent, what the subject does to the letters, the one letter it hides", "ui": "every small text quoted: the wordmark, three to five nav links, one button, up to three captions; say what is absent", "palette": [["Field name", "#hex"], ["Second name", "#hex"], ["Accent name", "#hex"]], "route": omit, or "tonal" when the accent is the light itself in the field's family, or "loud-field" when the field is the product's own colour at full strength}`

const CONCEPT_SCHEMA = {
  type: 'object',
  properties: {
    brand: {type: 'string'},
    what: {type: 'string'},
    layout: {type: 'string', enum: Object.keys(LAYOUTS)},
    subject: {type: 'string'},
    background: {type: 'string'},
    light: {type: 'string'},
    headline: {type: 'string'},
    headline_note: {type: 'string'},
    ui: {type: 'string'},
    palette: {type: 'array', items: {type: 'array', items: {type: 'string'}}},
    route: {type: 'string', enum: ['tonal', 'loud-field', 'none']},
  },
  required: ['brand', 'what', 'layout', 'subject', 'background', 'light', 'headline', 'headline_note', 'ui', 'palette', 'route'],
  additionalProperties: false,
}

const line = (v: unknown, most: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '')
const HEX = /^#[0-9a-fA-F]{6}$/

/** Claude's concept, checked: every field there, the layout one of craft.md's, three real colours. */
export function parseConcept(answer: string): HeroConcept {
  const raw = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)) as Record<string, unknown>
  const palette = (Array.isArray(raw.palette) ? raw.palette : [])
    .map((p) => (Array.isArray(p) ? [line(p[0], 40), line(p[1], 7)] : ['', '']) as [string, string])
    .filter(([name, hex]) => name && HEX.test(hex))
  const layout = line(raw.layout, 20) as HeroConcept['layout']
  const c: HeroConcept = {
    brand: line(raw.brand, 60),
    what: line(raw.what, 200),
    layout: layout in LAYOUTS ? layout : 'split',
    subject: line(raw.subject, 500),
    background: line(raw.background, 300),
    light: line(raw.light, 300),
    headline: line(raw.headline, 60),
    headline_note: line(raw.headline_note, 600),
    ui: line(raw.ui, 600),
    palette: palette.slice(0, 3),
    ...(raw.route === 'tonal' || raw.route === 'loud-field' ? {route: raw.route} : {}),
  }
  const missing = (['brand', 'what', 'subject', 'background', 'headline', 'ui'] as const).filter((k) => !c[k])
  if (missing.length || c.palette.length < 3) throw new Error(`Hero concept incomplete: ${[...missing, c.palette.length < 3 ? 'palette' : ''].filter(Boolean).join(', ')}`)
  return c
}

// ---------- The prompt (heroes.py, ported) ----------

const WRITTEN = `Design a single desktop website hero section, shown as a flat full-bleed screenshot at 3:2, with no browser window, device or mockup frame.

Brand: {brand}, {what}.
Subject: {subject}
Composition: {layout}.
Background: {background}
{light}Headline: "{headline}". {headline_note} Every letter stays whole and readable.
Small text and interface, small, quiet and crisp: {ui}
Colours: {colours}
{photo}

Craft: award-winning art direction, the kind of hero that wins Awwwards Site of the Day; precise kerning and alignment on a 12-column grid with generous margins.
Spell every word exactly as written. Add no other text, numbers, logos or watermarks.`

const PHOTO = 'Photographed, not rendered: any person has real skin with pores and film grain; objects keep real proportions and crisp small parts.'

export function coloursLine(c: HeroConcept) {
  const [[fn, fh], [sn, sh], [an, ah]] = c.palette
  if (c.route === 'loud-field')
    return `${fn} ${fh} is the field, the product's own colour at full strength; ${sn} ${sh} the type and quiet surfaces; ${an} ${ah} the one accent: as vivid as the field but far from it in hue and in lightness, about 15 to 30% of the frame, part of the subject (its light, paint or material), and it may colour part of the headline.`
  const role =
    c.route === 'tonal'
      ? `${an} ${ah} the one accent, in the field's own colour family but far brighter and more vivid: it is the light itself (a glow, sun through haze, its reflection in metal), about 15 to 30% of the frame, and it may colour part of the headline.`
      : `${an} ${ah} the one accent: the most saturated colour, about 15 to 30% of the frame, part of the subject (its light, paint or material), glowing or vivid against the field, and it may colour part of the headline.`
  return `${fn} ${fh} is the field; ${sn} ${sh} the type and quiet surfaces; ${role}`
}

/** heroes.py's written_prompt, for one page with no reference screenshot. */
export function heroPrompt(c: HeroConcept) {
  const fill: Record<string, string> = {
    brand: c.brand,
    what: c.what,
    subject: c.subject,
    layout: LAYOUTS[c.layout],
    background: c.background,
    light: c.light ? `Light: ${c.light}\n` : '',
    headline: c.headline,
    headline_note: c.headline_note,
    ui: c.ui,
    colours: coloursLine(c),
    photo: PHOTO,
  }
  return WRITTEN.replace(/\{(\w+)\}/g, (_, k: string) => fill[k] ?? '')
}

// ---------- Rendering and keeping it ----------

const heroPath = (id: string) => `prototypes/${id}/hero.webp`
// Without the Blob store (development), kept in memory like the prototypes (prototypes.ts).
const memory: Map<string, Uint8Array> = ((globalThis as {fohmHeroes?: Map<string, Uint8Array>}).fohmHeroes ??= new Map())

/** The URL the landing page shows it at (app/api/prototype/hero/[id]). */
export const heroUrl = (id: string) => `/api/prototype/hero/${id}`

/**
 * Writes the concept and renders it, then keeps the image beside the prototype. Resolves to the
 * concept when the hero is ready, null when it's off, out of time or failed: it never throws.
 */
export async function renderHero(job: Job, deadline: number): Promise<HeroConcept | null> {
  if (!heroOn()) return null
  const started = Date.now()
  try {
    const landing = job.plan.units.find((u) => u.id === 'landing')
    const concept = parseConcept(
      await askClaude({
        model: DRAW_MODEL(),
        system: [CONCEPT],
        user: `THE APP\n${job.facts}\n\nIts name: ${job.look.name}. Its accent: ${job.look.accent}.${job.look.style?.palette ? ` Its scheme's canvas ${job.look.style.palette.bg} and deep shade ${job.look.style.palette.deep}.` : ''}\n\nWhat the landing page shows: ${landing?.shows ?? 'the promise, Get started, how it works'}`,
        maxTokens: 4_000,
        deadline,
        schema: CONCEPT_SCHEMA,
      }),
    )
    const left = deadline - Date.now()
    if (left < 45_000) return null
    const res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json'},
      body: JSON.stringify({model: HERO_MODEL(), prompt: heroPrompt(concept), size: SIZE, quality: 'high', n: 1, output_format: 'webp', output_compression: 85}),
      signal: AbortSignal.timeout(left - 5_000),
    })
    if (!res.ok) throw new Error(`images ${res.status}: ${(await res.text()).slice(0, 200)}`)
    const j = (await res.json()) as {data?: {b64_json?: string}[]; usage?: unknown}
    const b64 = j.data?.[0]?.b64_json
    if (!b64) throw new Error('No image in the answer')
    const image = Buffer.from(b64, 'base64')
    if (submissionsOn()) await put(heroPath(job.id), image, {access: 'private', contentType: 'image/webp', addRandomSuffix: false, allowOverwrite: true})
    else memory.set(heroPath(job.id), image)
    // What it cost: the model, its time and the usage the API reports.
    console.info('[hero]', job.id, HERO_MODEL(), `${Math.round((Date.now() - started) / 1000)}s`, `${Math.round(image.length / 1024)} KB`, JSON.stringify(j.usage ?? {}), concept.layout, concept.headline)
    return concept
  } catch (e) {
    console.warn('[hero]', job.id, e instanceof Error ? e.message : e)
    return null
  }
}

/** The kept image, for the route that shows it. */
export async function readHero(id: string): Promise<Uint8Array | null> {
  if (!/^[a-f0-9]{32}$/.test(id)) return null
  if (!submissionsOn()) return memory.get(heroPath(id)) ?? null
  const found = await get(heroPath(id), {access: 'private'}).catch(() => null)
  return found?.stream ? new Uint8Array(await new Response(found.stream).arrayBuffer()) : null
}

/**
 * The landing page with the mocked-up hero in place of its drawn top: the image whole, and one
 * tap over it going where the drawn top's Get started went. Without a drawn top, unchanged.
 */
export function withHero(html: string, url: string, c: HeroConcept) {
  const top = html.match(/<header class="site-cover">[\s\S]*?<\/header>/)
  if (!top) return html
  const go = top[0].match(/class="pill"[^>]*data-go="([a-z0-9-]+)"|data-go="([a-z0-9-]+)"[^>]*class="pill"/)
  const to = go?.[1] ?? go?.[2] ?? top[0].match(/data-go="([a-z0-9-]+)"/)?.[1]
  const alt = `${c.brand}: ${c.headline}`.replace(/[<>"&]/g, '')
  const hero = `<header class="site-mock"><img src="${url}" alt="${alt}">${to ? `<a data-go="${to}" aria-label="Get started"></a>` : ''}</header>`
  return html.replace(top[0], hero)
}
