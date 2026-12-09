import { NextResponse } from "next/server";

/**
 * Where exports are made. The desktop app has no render server: its exports are made in the app itself (lib/export/exportHere.ts).
 * With the Django backend (Docker, the CB server) every /api address goes to Django, which has no such address: exports go there.
 */
export function GET() {
  return NextResponse.json({ mode: "here" });
}
