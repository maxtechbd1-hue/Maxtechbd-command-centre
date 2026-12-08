import { NextResponse, type NextRequest } from "next/server";

/** Password gate. Browser shows its own login box; user name can be anything. */
export function middleware(req: NextRequest) {
  const password = process.env.DASHBOARD_PASSWORD || "";
  const onVercel = !!process.env.VERCEL;

  if (!password) {
    if (onVercel) {
      return new NextResponse("Set DASHBOARD_PASSWORD in the Vercel project settings. This page holds lead names, so it stays closed until you do.", { status: 503 });
    }
    return NextResponse.next(); // localhost without a password is fine
  }

  const header = req.headers.get("authorization") || "";
  if (header.startsWith("Basic ")) {
    try {
      const decoded = atob(header.slice(6));
      const given = decoded.slice(decoded.indexOf(":") + 1);
      if (given === password) return NextResponse.next();
    } catch { /* fall through */ }
  }
  return new NextResponse("Password needed", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="MaxTech Command Center"' } });
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
