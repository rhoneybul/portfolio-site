import {readHero} from '@/app-builder/hero'

/**
 * A prototype landing page's mocked-up hero (app-builder/hero.ts), kept private in the Blob store
 * and shown here by the prototype's unguessable id, as its parts are.
 */
export async function GET(_request: Request, {params}: {params: Promise<{id: string}>}) {
  const image = await readHero((await params).id)
  if (!image) return new Response('Not found', {status: 404})
  return new Response(image as BodyInit, {headers: {'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=604800, immutable'}})
}
