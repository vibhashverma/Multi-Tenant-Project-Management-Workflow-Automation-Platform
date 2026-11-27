import { NextResponse, type NextRequest } from 'next/server';

/**
 * Next.js 16 proxy (formerly "middleware"): OPTIMISTIC route protection only.
 * It checks for the non-sensitive `ws_session` presence cookie to redirect
 * signed-out visitors before rendering. Real authentication happens in the
 * API on every request (bearer token + server-side session check).
 */
const PROTECTED = ['/orgs', '/admin', '/account'];
const AUTH_PAGES = ['/login', '/register'];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has('ws_session');
  if (PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`)) && !hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  if (AUTH_PAGES.includes(pathname) && hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = '/orgs';
    url.search = '';
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ['/orgs/:path*', '/admin/:path*', '/account/:path*', '/login', '/register'] };
