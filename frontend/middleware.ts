import { NextRequest, NextResponse } from 'next/server';

// Define protected routes
const protectedRoutes = [
  '/dashboard',
  '/administration',
  '/products',
  '/customers',
  '/vendors',
  '/salesman',
  '/stock',
  '/expenses',
  '/cash-deposits',
  '/invoices',
  '/custom-invoice',
  '/view-custom-order',
  '/sales-view',
  '/duplicate-bill',
  '/refund',
  '/warehouse-dashboard',
  '/warehouse-products',
  '/shop-warehouse-products',
  '/warehouse-stock',
  '/warehouse-customers',
  '/warehouse-vendors',
  '/warehouse-batches',
  '/warehouse-vendor-payment',
  '/warehouse-vendor-payment-history'
];

// The login lasts 10 hours after the LAST use, not after login (sliding). The backend
// moves the session's end on every request; this keeps the browser cookies in step,
// so a cashier using the walk-in page all day is never logged out mid-shift.
const SESSION_COOKIE_MAX_AGE = 60 * 60 * 10; // 10 hours, same as the backend session

function refreshSessionCookies(request: NextRequest, response: NextResponse) {
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_COOKIE_MAX_AGE,
    path: '/',
    sameSite: 'lax' as const,
  };
  for (const name of ['session_token', 'branch']) {
    const cookie = request.cookies.get(name);
    if (cookie?.value) response.cookies.set(name, cookie.value, options);
  }
  return response;
}

export function middleware(request: NextRequest) {
  // Security: Check for credentials in URL parameters and remove them
  const urlParams = request.nextUrl.searchParams;
  if (urlParams.has('username') || urlParams.has('password')) {
    // Remove credentials from URL if they somehow got there
    urlParams.delete('username');
    urlParams.delete('password');
    
    // Create a new URL without the credentials
    const cleanUrl = request.nextUrl.clone();
    cleanUrl.search = urlParams.toString();
    
    // Redirect to the clean URL
    return NextResponse.redirect(cleanUrl);
  }

  // Check if the route is protected
  const isProtectedRoute = protectedRoutes.some(route =>
    request.nextUrl.pathname.startsWith(route)
  );

  if (isProtectedRoute) {
    // Check if session cookie exists
    const sessionToken = request.cookies.get('session_token');

    if (!sessionToken) {
      // Redirect to login if no session exists
      return NextResponse.redirect(new URL('/login', request.url));
    }

    // Verify the session with the backend
    // This is a simplified check - in a real app you'd make a request to verify the session
    // For now, we'll just check if the cookie exists
  }

  return refreshSessionCookies(request, NextResponse.next());
}

// Apply middleware to specific paths
export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    {
      // API calls included (they are what the walk-in page makes all day), except
      // /api/auth: login / logout / switch-branch set or delete these cookies themselves
      source: '/((?!api/auth|_next/static|_next/image|favicon\\.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};