import { completeAuthAction } from '@/app/actions'

export const dynamic = 'force-dynamic'

/**
 * Registered as the Callback URL on the Last.fm API account, so Last.fm sends
 * the one-time token back here after the user grants access.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const token = url.searchParams.get('token')

  if (!token) {
    return Response.redirect(new URL('/connect?error=missing_token', url.origin), 302)
  }

  await completeAuthAction(token)

  return Response.redirect(new URL('/dashboard', url.origin), 302)
}