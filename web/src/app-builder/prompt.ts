import {QUESTIONS, SECTIONS, asked, hasFeatures, inStores, onWeb, type Answers, type Options} from './options'
import {lookMarkdown, notesMarkdown, prototypeMarkdown, type BriefNote, type PrototypeBrief} from './prototype-brief'
import {marketSaid, type Market} from './market'

/**
 * The prompt the builder hands over: everything answered, ready to paste into Claude with
 * fohm-scaffold's new-app skill, so its first phase (Discover) is done. It follows the skill's
 * order: research, then the end-to-end prototype in Claude Design that the owner approves, and
 * only then the scaffold command. The builder's own prototype, when Claude drew one, is the
 * first sketch the real one starts from.
 */

/** A value for the command line: the scaffolder refuses quotes and backslashes, so they never get here. */
const arg = (v: string) => `"${v.replace(/["\\`$]/g, '')}"`

/** The answers as `fohm-scaffold new`'s flags, by its option keys (its lib/options.mjs QUESTIONS), only those set. */
function scaffoldFlags(o: Options): [key: string, flag: string, value: string][] {
  const flags: [string, string, string][] = [
    ['name', 'name', o.name],
    ['idea', 'idea', o.idea],
    ['business', 'business', o.business],
    ['kind', 'kind', o.kind],
    ['coach', 'coach', o.coach],
    ['routes', 'routes', o.routes],
    ['inspiration', 'inspiration', o.inspiration],
    ['tagline', 'tagline', o.tagline],
    ['memberWord', 'member-word', o.memberWord],
    ['ownerWord', 'owner-word', o.ownerWord],
    ['operator', 'operator', o.operator],
    ['country', 'country', o.country],
    ['registration', 'registration', o.registration],
    ['address', 'address', o.address],
    ['supportEmail', 'support-email', o.supportEmail],
    ['domain', 'domain', o.domain],
    ['bundleId', 'bundle-id', o.bundleId],
    ['accent', 'accent', o.accent.toUpperCase()],
  ]
  return flags.filter(([, , v]) => v)
}

/** What brief.json carries as `new`'s options (fohm-scaffold's lib/brief.mjs, version 1). */
export const scaffoldOptions = (o: Options) => Object.fromEntries(scaffoldFlags(o).map(([key, , v]) => [key, v]))

/** Every flag spelled out: the way to create it when there's no brief.json to read. */
export function scaffoldCommand(o: Options) {
  const parts = scaffoldFlags(o).map(([, flag, v]) => `  --${flag} ${arg(v)}`)
  return `npx github:rhoneybul/fohm-scaffold new ${o.slug} \\\n${parts.join(' \\\n')} \\\n  --json`
}

/** One command that makes the app from a submission's brief.json: every answer comes with it. */
export const fromCommand = (briefJsonUrl: string) => `npx github:rhoneybul/fohm-scaffold new --from "${briefJsonUrl}" --json`

/** Links the brief carries: the builder's prototype, and the brief.json `new --from` reads. */
export interface BriefLinks {
  prototype?: string
  briefJson?: string
  /** The subject researched while they answered (subject.ts's subjectSaid), when it was found. */
  subject?: string
  /** The prototype they tapped through, part by part with its screens (prototype-brief.ts). */
  drawn?: PrototypeBrief
  /** Their notes on its screens (the drawn prototype's, else those sent before notes were kept a screen at a time). */
  notes?: BriefNote[]
  /** The market the builder researched while they answered (market.ts), when it was found. */
  market?: Market | null
  /** When the owner said "this prototype, with my notes, is my app: build it" (the Build dialog), as an ISO date. */
  approved?: string
}

/** The market research as the brief's section: the builder's findings, each rival linked with its price, and the pages it read. */
export function marketMarkdown(m: Market) {
  const rivals = m.rivals
    .map((r) => `| ${r.url ? `[${r.name}](${r.url})` : r.name} | ${r.overlap ?? 'some'} | ${r.what} | ${r.price || 'not given'} | ${r.edge ?? ''} |`)
    .join('\n')
  const sources = m.sources.map((x) => `- [${x.title.replace(/[[\]]/g, '') || x.url}](${x.url})`).join('\n')
  return `## The market

The app builder researched the market from the web while I answered (${m.at.slice(0, 10)}). Start from it: check each claim against its source, and add what it leaves out (sizing from my audience, the categories next door), with a source for every number.

${marketSaid(m)}

| App | Overlap | What it does | Price | Where mine could differ |
| -- | -- | -- | -- | -- |
${rivals}
${sources ? `\nSources:\n${sources}\n` : ''}`
}

/** Where people use it, as what to build: the template makes the web app and the store apps from one codebase. */
function platformsLine(o: Options) {
  if (!inStores(o))
    return 'People use it on the web only, in a phone’s or a laptop’s browser: build and deploy the web app, leave the iPhone and Android builds, the store listings and store payments out of the launch, and have the landing page lead with Get started in the browser.'
  if (!onWeb(o))
    return 'People use it in the iPhone and Android apps only: the web build is the landing page that sends them to the App Store and Google Play, and the launch puts the store accounts, builds and listings first.'
  return 'People use it in the iPhone and Android apps and on the web: every feature works the same in both, the landing page leads with the App Store and Google Play, and the web app is a quiet link under them.'
}

export function claudePrompt(o: Options, raw: Answers, {prototype: prototypeUrl, briefJson, subject, drawn, notes = drawn?.notes ?? [], market, approved}: BriefLinks = {}) {
  const shown = asked(raw)
  const answered = (key: string) => {
    const q = QUESTIONS.find((x) => x.key === key)!
    const given = (raw[key] ?? '').trim()
    const label = q.choices?.filter((c) => given.split(',').map((x) => x.trim()).includes(c.value)).map((c) => c.label).join(', ')
    return label || given || (o[key] && o[key] !== given ? `${o[key]} (the default)` : '')
  }

  const sections = SECTIONS.map((section) => {
    const lines = shown
      .filter((q) => q.section === section)
      .map((q) => `- **${q.ask}** ${answered(q.key) || '_not answered: ask me_'}`)
    return lines.length ? `### ${section}\n\n${lines.join('\n')}` : ''
  }).filter(Boolean)

  const next = [
    o.nameSure === 'yes'
      ? `The name is final: ${o.name}.`
      : `The name isn't final: run the naming round first (reference/naming.md), in the direction above, and put **Name not final** on the checklist until I pick one.`,
    ...(raw.nameCheck?.trim() ? [`The builder checked the name as I gave it: ${raw.nameCheck.trim()}`] : []),
    ...(raw.marketNote?.trim() ? [`On the builder's market research I said: ${raw.marketNote.trim()} Research the market with that in mind, and where it and the research disagree, ask me.`] : []),
    ...(hasFeatures(o)
      ? [
          `My app's own features (${o.features.trim()}) are what it's for: before the prototype, check each against the skill's reference/borrow.md and tell me in a line which comes with the template, which is ported from Naz or Etapa, and which is built new, and that every source it reads (${o.featureData?.trim() || 'tides, weather, places'}) can be had, with its terms. Then design each as I walked it through, on the prototype, as its own screens, and build it as a feature (the skill's step 9) only once I've approved them.`,
          ...(o.routes === 'yes' ? ['Routes come with the template: create it with `--routes`, and set the line to follow what my members move along (water, paths or roads).'] : []),
        ]
      : []),
    ...(o.connects?.trim()
      ? [`Connect to what my members already track with (${o.connects.trim()}): find each one's API and its terms, import what they've done with its source, and keep each off until its keys are set.`]
      : []),
    o.logo === 'yes'
      ? 'I have a logo: ask me for the artwork and trace it into assets/brand/.'
      : drawn?.look.mark
        ? 'I picked my logo in the app builder (The look I approved): it’s the logo, with no logo round. Draw it on every screen of the Claude Design prototype that signs the app, and put it into src/lib/logo.ts as it is (`new --from` does), then `npm run brand`.'
        : `I have no logo: run the logo round (the app-design skill’s reference/logo.md) once the name is settled, and use the mark I pick there on every screen from then on.${o.logoLikes ? ` Logos I like, for the kind of mark (not its shape): ${o.logoLikes}.` : ''}`,
    o.photo
      ? `Lead the landing page, onboarding’s opening and Home’s goal card with this photo${o.photoCredit ? ` (${o.photoCredit}${/on Unsplash$/.test(o.photoCredit) ? ', under the Unsplash licence' : ', from Wikimedia Commons'})` : ', once its licence or my permission is recorded'}: ${o.photo}`
      : 'Find open-licence photos for every slot (reference/photos.md).',
    platformsLine(o),
    `It’s ${o.kind === 'game' ? 'a game' : o.coach === 'yes' ? 'programs to follow, and a real person who answers people: both' : 'programs to follow, with nobody pretending to be a coach'}.`,
  ]

  // What only the owner can say, asked in the Build dialog when they hand it over; listed only when it's still missing.
  const given = (key: string) => Boolean((raw[key] ?? '').trim())
  const charges = Boolean(raw.charge) && raw.charge !== 'free' && raw.charge !== 'unsure'
  const stillToAsk = [
    ...(given('operator') ? [] : ['the business’s legal name, for the privacy policy and terms']),
    ...(given('country') ? [] : ['the country it’s run from']),
    ...(given('operator') && !given('registration') ? ['its company number and registered office, if it’s registered (blank is fine if not yet)'] : []),
    ...(given('supportEmail') ? [] : ['the support email people write to']),
    ...(o.nameSure === 'yes' ? [] : ['the naming direction, and what I dislike in a name']),
    ...(charges && !given('proPrice') ? ['what Pro costs, a month and a year'] : []),
    ...(o.kind !== 'game' && !given('content') ? ['links to the videos, posts and courses I already publish, if any'] : []),
  ]
  // What Claude can settle from the subject and market research: drafted, decided and shown to me with the prototype, holding nothing up.
  const toDraft = [
    'what people are called in the app, and the person who runs it (I left them as said or the defaults)',
    ...(given('domain') ? [] : [`the domain, from the name and the builder's name check`]),
    ...(inStores(o) ? ['the app id, from the domain (com.<name>.app when the domain is the name)'] : []),
    ...(o.kind === 'game' ? [] : ['the one question the app answers for people, which opens onboarding over a photo']),
    ...(o.kind === 'coaching' ? ['the levels people move through, and the skills and drills at each, from the subject research (my method, for the path)', 'the questions that place someone at a level'] : []),
    ...(hasFeatures(o)
      ? ['for each of my own features: what happens when it goes wrong (no signal, the plan changes, a source is down), what is saved and shared, what my dashboard sees of it, and whether it’s free or Pro']
      : []),
    'the navigation, from the prototype and the apps I like',
    ...(o.kind === 'game' ? [] : ['how much time people can give it each week, and a first number they can measure']),
    ...(!raw.charge || raw.charge === 'unsure' ? ['whether anything is paid, and what, from the market research'] : []),
  ]

  const approvedOn = approved ? approved.slice(0, 10) : ''
  const order = [
    market
      ? `Check and finish the builder's market research (The market, above) before anything is drawn (the skill's step 2): from my audience and ambition above, with a source for every number.`
      : `Research the market first, before anything is drawn (the skill's step 2), from my audience and ambition above, with a source for every number.`,
    `Then prototype the whole app end to end in Claude Design (the skill's step 3 and its reference/prototype.md): every screen my members meet, and my dashboard, in the house style, my words and real photos, clickable from the first screen. Send me the link that plays it, with the calls you made and the research's open questions${approved ? '.' : ', and revise it until I say build it.'}${prototypeUrl ? ` The app builder already drew a first prototype from these answers: ${prototypeUrl} (the dashboard's screens: ${prototypeUrl}${prototypeUrl.includes('?') ? '&' : '?'}view=laptop). Start from it, but make the real one on a Claude Design canvas.` : ''}${drawn ? ` Draw it in the look I approved (below): ${drawn.look.display} and ${drawn.look.text}, ${drawn.look.mark ? 'the logo I picked, ' : ''}the same colours and corners, because the app ships exactly that and what I approve is what I get.` : ''}`,
    approved
      ? `I approved the builder's prototype, with my notes, on ${approvedOn}: that is my yes to build. Make every one of my notes on the Claude Design prototype, send me its link with the calls you made and what you decided (Decide and show me, above), then create the app (below) and carry on without waiting for another yes. I can still ask for changes, and they go in as features.`
      : 'Only once I’ve approved the prototype, create the app (below), with the flags the prototype settled.',
  ]

  return `I want to make a new app with fohm-scaffold (github.com/rhoneybul/fohm-scaffold), following its new-app skill end to end.
My answers to the Discover phase are below. Take them as answered, ask me only what's marked as not answered, then carry on with the playbook.

## The app

${sections.join('\n\n')}
${
    subject
      ? `
## The subject

The app builder researched the subject my app is about from the web while I answered: what an expert in it knows. Use it through the new-app skill (reference/discovery.md, *Know the subject*): offer its real sessions, goals and tests back to me as picks, and build the programs, onboarding and catalogues from it, checking each against its sources first. My answers above win where they differ.

${subject}
`
      : ''
  }${market ? `\n${marketMarkdown(market)}` : ''}${drawn ? `\n${prototypeMarkdown(drawn, prototypeUrl)}\n${lookMarkdown(drawn.look)}` : ''}${notes.length ? `\n${notesMarkdown(notes)}` : ''}
${
    approved
      ? `## Approved

I approved this prototype, with my notes on it, on ${approvedOn}, and asked for it to be built. Don't ask me to approve it again: make my notes on the Claude Design prototype and build it.
`
      : ''
  }
## Still to ask me

${stillToAsk.length ? `${stillToAsk.map((l) => `- ${l}`).join('\n')}\n\nAsk these in one message, and carry on while I answer: put a clear placeholder in their place and each on my checklist as not final.` : 'Nothing: everything only I could say is above.'}

## Decide and show me

Settle these yourself from my answers and the subject and market research, mark each decided, and show them to me with the prototype to confirm. Don't hold anything up for them.

${toDraft.map((l) => `- ${l}`).join('\n')}

## Before anything is created

${order.map((l, i) => `${i + 1}. ${l}`).join('\n')}

## Create it${approved ? '' : `, once I've approved the prototype`}

${
    briefJson
      ? `Every answer above is in the brief's JSON, so one command makes the app and keeps this brief as docs/BRIEF.md. A flag beside it wins over the brief: add one for each answer the chat or the prototype settled (\`--name\`, \`--operator\`, \`--country\`, \`--registration\`, \`--support-email\`, \`--domain\`, \`--bundle-id\`, \`--scheme\`):

\`\`\`bash
${fromCommand(briefJson)}
\`\`\``
      : `With the name settled and those answers in, create it with this, putting my answers in place of the placeholders (the operator, the support email and the app id):

\`\`\`bash
${scaffoldCommand(o)}
\`\`\``
  }

## What to do with these answers

${next.map((l) => `- ${l}`).join('\n')}
- Publish my checklist of what only I can do (the app-launch skill, step 1): the domain, the business and the store accounts take days, so they start today.
- Once the app exists, the research becomes docs/RESEARCH.md and the prototype's link goes in DESIGN.md under Prototype.
- Write the landing page's headline and description from what people should be doing in the app, and PRODUCT.md from my idea and business.
- Write onboarding's steps (\`ONBOARDING\` in src/lib/progression.ts) from my idea, what people are here for and what they work towards, as the template's docs/ONBOARDING.md says.${o.kind === 'coaching' ? `
- Put my method into src/lib/progression.ts once you have the levels and skills from me.` : ''}
- Research the catalogue of goals and the courses that prepare for them, with open-licence photos (reference/research.md).
- Design with the app-design skill, building the approved prototype for real: my references from Mobbin within the house style, in the look the prototype settled (its canvas, corners, ${drawn ? `${drawn.look.display} and ${drawn.look.text}` : 'faces'} and ${drawn?.look.mark ? 'the logo I picked' : 'icon'}, with the ${o.accent.toUpperCase()} accent), photos in every slot, and a fresh review against the prototype before I see anything.
- Then launch with the app-launch skill, each integration off until its key is set, and never ask me for a secret in the chat.
`
}
