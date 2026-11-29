import type {Metadata} from 'next'
import {cookies} from 'next/headers'
import Link from 'next/link'
import {getSettings} from '@/sanity/settings'
import {TopBar} from '@/components/top-bar'
import {SiteFooter} from '@/components/site-footer'
import {AppsSignIn} from '@/components/apps-sign-in'
import {SESSION, appsOf, emailOfSession, privateLinks, type OwnedApp} from '@/app-builder/visitor'
import {readShare} from '@/app-builder/mcp-build'
import {readSent} from '@/app-builder/prototypes'
import {notesOfPrototype} from '@/app-builder/submissions'
import type {BriefNote} from '@/app-builder/prototype-brief'

/**
 * "Your apps": every app an email has designed with the builder, once it's signed in (visitor.ts),
 * each with its prototype, the notes written on it and whether it went to Rob. Their links never
 * run out for them. Signed out, the email to send a link to.
 */
export const dynamic = 'force-dynamic'
export const metadata: Metadata = {title: 'Your apps', robots: {index: false, follow: false}}

const day = new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', timeZone: 'Europe/London'})

interface AppRow extends OwnedApp {
  drawn: boolean
  notes: BriefNote[]
  sent: string | null
}

/** Each app with what the list shows of it: whether it was drawn, its notes, when it went to Rob. */
async function rowsOf(apps: OwnedApp[]): Promise<AppRow[]> {
  return Promise.all(
    apps.map(async (a) => {
      const share = await readShare(a.id).catch(() => null)
      const prototype = share?.prototype
      const [notes, sent] = prototype ? await Promise.all([notesOfPrototype(prototype).catch(() => []), readSent(prototype).catch(() => null)]) : [[], null]
      return {...a, drawn: Boolean(prototype && share?.status === 'done'), notes, sent}
    }),
  )
}

export default async function YourAppsPage({searchParams}: {searchParams: Promise<{expired?: string}>}) {
  const [settings, jar, {expired}] = await Promise.all([getSettings().catch(() => null), cookies(), searchParams])
  const email = emailOfSession(jar.get(SESSION)?.value)
  const apps = email ? await rowsOf(await appsOf(email)) : []

  return (
    <>
      <TopBar settings={settings} active="app-builder" />
      <main>
        <section className="blog">
          <div className="builder your-apps">
            <span className="label">The app builder</span>
            <h1 className="intro__title">Your apps</h1>
            {!privateLinks() ? (
              <p className="intro__lead">Each app’s link opens it from anywhere. Keep the link from the page that designed it.</p>
            ) : !email ? (
              <AppsSignIn
                next="/app-builder/mine"
                lead={
                  expired
                    ? 'That link has run out. Ask for a new one: we’ll email it to the address you designed your apps with.'
                    : 'Your apps open only for the email you designed them with. We’ll email you a link that signs you in on this device.'
                }
              />
            ) : (
              <>
                <p className="intro__lead">
                  Signed in as <strong>{email}</strong>. Every app you design stays here, with your notes on it. Open one to tap through it again
                  and add to your notes: they&apos;re saved as you type, and go to Rob with it.
                </p>
                {apps.length ? (
                  <ul className="your-apps__list">
                    {apps.map((a) => (
                      <li key={a.id}>
                        <div className="your-apps__app">
                          <strong>{a.name}</strong>
                          <span>
                            Designed {day.format(new Date(a.at))}
                            {' · '}
                            {a.notes.length ? `${a.notes.length} ${a.notes.length === 1 ? 'note' : 'notes'}` : 'No notes yet'}
                            {' · '}
                            {a.sent ? `Sent to Rob ${day.format(new Date(a.sent))}` : 'Not sent to Rob yet'}
                          </span>
                          {a.notes.length > 0 && (
                            <details className="your-apps__notes">
                              <summary>Your notes</summary>
                              <ol>
                                {a.notes.map((n, i) => (
                                  <li key={i}>
                                    <strong>{n.title}</strong>: {n.text}
                                  </li>
                                ))}
                              </ol>
                            </details>
                          )}
                        </div>
                        <Link href={`/app-builder/p/${a.id}`}>{a.drawn ? 'Open' : 'Open the sketch'}</Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No apps yet for this email.</p>
                )}
                <div className="interest__actions">
                  <Link className="btn btn-primary" href="/app-builder">
                    Design another app
                  </Link>
                  <form action="/app-builder/signout" method="post">
                    <button type="submit" className="btn btn-outline">
                      Sign out
                    </button>
                  </form>
                </div>
              </>
            )}
          </div>
        </section>
      </main>
      <SiteFooter settings={settings} />
    </>
  )
}
