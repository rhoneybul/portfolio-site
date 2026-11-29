import type {Metadata} from 'next'
import {notFound} from 'next/navigation'
import {DM_Sans, Space_Grotesk} from 'next/font/google'
import {getSettings} from '@/sanity/settings'
import {TopBar} from '@/components/top-bar'
import {SiteFooter} from '@/components/site-footer'
import {Showcase} from '@/components/showcase'
import {CopyButton} from '@/components/copy-button'
import {QUESTIONS, SECTIONS, asked, resolveOptions} from '@/app-builder/options'
import {addToSavedNotes, briefOf, drawnOf, prototypeUrlOf, readSubmission} from '@/app-builder/submissions'
import {readSent} from '@/app-builder/prototypes'
import {NotedPrototype} from '@/components/noted-prototype'
import {siteUrl} from '@/site-url'
import {keyedUrl} from '@/app-builder/owner'
import {fromCommand} from '@/app-builder/prompt'

// A submission is the owner's: behind their password (src/proxy.ts), never indexed, never cached.
export const dynamic = 'force-dynamic'
export const metadata: Metadata = {title: 'App builder submission', robots: {index: false, follow: false}}

const display = Space_Grotesk({subsets: ['latin'], weight: ['500', '600'], variable: '--x-display'})
const text = DM_Sans({subsets: ['latin'], weight: ['400', '500', '600'], variable: '--x-text'})
const when = new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London'})

export default async function SubmissionPage({params}: {params: Promise<{id: string}>}) {
  const {id} = await params
  const [s, settings] = await Promise.all([readSubmission(id), getSettings()])
  if (!s) notFound()
  // Notes sent with a lead from before they were kept with the prototype: kept with it now, so Your apps
  // and the prototype opened again show them too. A line already kept isn't kept twice.
  if (s.prototype && s.contact?.notes) await addToSavedNotes(s.prototype, s.contact.notes).catch(() => undefined)
  const {options} = resolveOptions(s.answers)
  const [brief, {notes, drawn, saved}, sent] = await Promise.all([briefOf(s), drawnOf(s), s.prototype ? readSent(s.prototype) : null])
  const prototype = prototypeUrlOf(s)
  // Claude can't type the password: the link it reads is keyed to the brief alone.
  const briefUrl = await keyedUrl(`${siteUrl}/app-builder/submissions/${id}/brief`)
  const ask = `Read ${briefUrl} and build this app with fohm-scaffold, following its new-app skill.`
  const create = fromCommand(await keyedUrl(`${siteUrl}/app-builder/submissions/${id}/brief.json`))
  const label = (key: string, v: string) => QUESTIONS.find((q) => q.key === key)?.choices?.find((c) => c.value === v)?.label ?? v

  return (
    <>
      <TopBar settings={settings} />
      <main>
        <section className="blog submission">
          <span className="label">
            {s.event === 'interest' ? 'A lead' : 'Built in the app builder'} · {when.format(new Date(s.at))}
          </span>
          <h1 className="case__title">{options.name}</h1>
          <div className="submission__who">
            {s.contact ? (
              <p>
                <strong>{s.contact.name || 'No name given'}</strong> · <a href={`mailto:${s.contact.email}`}>{s.contact.email}</a>
                {s.contact.note && <span className="submission__note">“{s.contact.note}”</span>}
              </p>
            ) : null}
            {s.answers.email && (
              <p>
                Email: <a href={`mailto:${s.answers.email}`}>{s.answers.email}</a>
              </p>
            )}
          </div>

          <div className="submission__block">
            <h2 className="manifest__title">Build it with Claude</h2>
            <ol className="submission__steps">
              <li>
                Clone the scaffold and open Claude Code in it, so its skills load:
                <code>git clone https://github.com/rhoneybul/fohm-scaffold && cd fohm-scaffold && claude</code>
              </li>
              <li>
                Give it this. The brief it links has every answer, the prototype and what&apos;s left to ask the owner:
                <code>{ask}</code>
                <CopyButton text={ask} label="Copy the prompt" />
              </li>
              <li>
                Once the owner approves the prototype, this makes the app with every answer, and keeps the brief as <code>docs/BRIEF.md</code>:
                <code>{create}</code>
                <CopyButton text={create} label="Copy the command" />
              </li>
            </ol>
          </div>

          <div className={`submission__block ${display.variable} ${text.variable}`}>
            <h2 className="manifest__title">The prototype, with their notes</h2>
            <span className="label">
              {notes.length ? `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}, the latest as they typed them` : 'No notes yet'}
              {sent ? ` · sent to Rob ${when.format(new Date(sent))}` : ''}
            </span>
            {saved && drawn ? (
              <>
                <p>
                  Step through what they tapped through: their note on each screen is beside it, and a dot marks every screen with one. Also{' '}
                  <a href={prototype}>on a phone</a> · <a href={`${prototype}?view=laptop`}>their dashboard</a>, on their own.
                </p>
                <NotedPrototype job={{look: saved.job.look, plan: saved.job.plan}} units={saved.units} screens={drawn.screens} notes={notes} />
              </>
            ) : null}
            {notes.length > 0 && (
              <details className="submission__all-notes" open={!saved}>
                <summary>Every note, in the prototype&apos;s order</summary>
                <ol className="submission__screen-notes">
                  {notes.map((n, i) => (
                    <li key={i}>
                      <strong>{n.title}</strong>
                      {!n.screen && n.title !== 'The prototype' && <em> (a screen it no longer has)</em>}: {n.text}
                    </li>
                  ))}
                </ol>
              </details>
            )}
            <p>They&apos;re in the brief below too, under each screen and as a checklist Claude works through before the prototype is approved.</p>
          </div>

          <div className="submission__block">
            <h2 className="manifest__title">Their answers</h2>
            {SECTIONS.map((section) => {
              const qs = asked(s.answers).filter((q) => q.section === section)
              if (!qs.length) return null
              return (
                <dl key={section} className="submission__answers">
                  <dt className="label">{section}</dt>
                  {qs.map((q) => (
                    <div key={q.key}>
                      <dt>{q.ask}</dt>
                      <dd>{s.answers[q.key] ? label(q.key, s.answers[q.key]) : <em>Not answered</em>}</dd>
                    </div>
                  ))}
                </dl>
              )
            })}
          </div>

          {!saved && (
            <div className={`submission__block ${display.variable} ${text.variable}`}>
              <h2 className="manifest__title">What they saw</h2>
              <Showcase o={options} gallery={[]} research={false} />
            </div>
          )}

          <div className="submission__block">
            <h2 className="manifest__title">The brief</h2>
            <CopyButton text={brief} label="Copy the brief" />
            <pre className="brief__text">{brief}</pre>
          </div>
        </section>
      </main>
      <SiteFooter settings={settings} />
    </>
  )
}
