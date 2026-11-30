# Fohm's website

The site at https://www.fohm.io: Next.js in `web/` (with the app builder and its MCP server), Sanity Studio in `studio/`.
`README.md` has the layout, local setup and deploys.
Vercel's project `fohm-site` deploys `main` to production and builds a preview for every pull request.

## How every change ships

Nothing lands on `main` except through a rebased PR, as in Naz and Etapa.

1. Branch off the latest `main`.
2. Commit there, push, and open the PR into `main`.
3. Let CI run, rebase onto the latest `main`, and **Rebase and merge** once `All tests` is green.
   Rebase is the only merge method: no merge commits, no squash.
   A branch that merged an old `main` and was then merged back can silently revert newer work; requiring a fresh rebase makes that impossible.
   If the merge button is blocked because the branch is behind, rebase onto `origin/main` and `git push --force-with-lease`: a merge commit is never the way past it.
   The ruleset and merge-button settings are in `docs/branch-protection.md`.

When resolving rebase conflicts, keep the intent of both sides: the branch's change applied on top of `main` as it is now.
Never resolve by taking one side of a file wholesale, and never paste in a copy of a file from before the rebase.
After the rebase, `git diff origin/main...HEAD` shows only what the PR means to change: a line it removes that the PR didn't set out to remove is `main`'s work being dropped, so put it back.

## Design review

`/charles-unslop` reviews every change to how a page looks, beside `/impeccable` (Robert, Nov 2026; vendored in `.claude/skills/charles-unslop/`).
Render the changed pages at phone and laptop widths, walk its signs (`references/signs.md`) and fix the ones found; the PR lists the signs found and fixed, or that there were none.
The app builder's prototypes get the same review in code: `REVIEW` in `web/src/app-builder/prototype.ts` walks unslop's tells on every unit before the owner sees it.

`/charles-color-analysis` measures colour, from choosing a scheme to the prototype (Robert, Nov 2026; vendored in `.claude/skills/charles-color-analysis/`).
A change to the app builder's schemes (`web/src/app-builder/schemes.ts`) or the kit's colours (`prototype-doc.ts`) runs `scripts/color.py palette` on each scheme it touches and `measure` on a stand-in screen in it, and the PR gives the numbers.
In code, the label on an accent is chosen by APCA (`onAccent`, `apcaLc` in `options.ts`), and the prototype's prompts carry the skill's routes: colour blocks on the landing, onboarding and paywall, one coloured thing on a working screen, the accent under a tenth.
A change to the website's own colours is measured the same way, by the LANDING route.

`/charles-unreasonable-craft` is the skill for logos (Robert, Nov 2026; vendored in `.claude/skills/charles-unreasonable-craft/`): the app builder's logo round and any logo work on the site.
In code, the round (`web/src/app-builder/logos.ts`) goes breadth first past the obvious mark, with one creative risk, and a fresh critic with no stake scores every mark (29 and 58 px, clip-art and AI tells, fit, optical balance) and fixes or drops it; a failed critic pass keeps the marks as drawn.
The prototype's landing page is drawn as a web page, never a generated image (Robert, Nov 2026): `LANDING_CRAFT` in `web/src/app-builder/prototype.ts` holds it to `/charles-unreasonable-craft` (three compositions weighed, the obvious one passed, a poster-like cover cropped from the strongest photo, one moment only that app has), with unslop's tells, the LANDING colour route and `/charles-polish`'s details (vendored in `.claude/skills/charles-polish/`), and the review checks the cover isn't the template every app gets.

## Tests

CI runs the website's typecheck on every PR (`.github/workflows/test.yml`).
Locally, run `npm run typecheck` in `web/`, and check a change to a page in a browser at phone sizes (393×852, 412×915) and a laptop's.
