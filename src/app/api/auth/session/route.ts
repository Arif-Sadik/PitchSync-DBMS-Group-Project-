import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/auth/server";

// A signed-out visitor is a normal state on public pages, so it is reported as
// `{ data: null }` with 200 instead of a 401 that shows up as a console error.
export async function GET() {
  const session = await getServerSession();
  return NextResponse.json({ data: session ?? null });
}
