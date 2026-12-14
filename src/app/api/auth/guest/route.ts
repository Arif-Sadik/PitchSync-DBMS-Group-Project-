import { NextResponse } from "next/server";
import { apiError, logServerError } from "@/lib/api/responses";
import { createSessionToken, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from "@/lib/auth/token";
import type { AuthSession } from "@/features/auth/types";

export const runtime = "nodejs";

// Starts a read-only guest session. It is not tied to any database account, and the
// proxy rejects every non-GET API request made with it.
export async function POST(request: Request) {
  try {
    const session: AuthSession = {
      accountId: "guest",
      personId: "guest",
      username: "guest",
      fullName: "Guest Visitor",
      role: "guest",
    };
    const token = await createSessionToken(session);
    const response = NextResponse.json({ data: session });
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: new URL(request.url).protocol === "https:",
      path: "/",
      maxAge: SESSION_MAX_AGE_SECONDS,
    });
    return response;
  } catch (error) {
    logServerError("guest sign in", error);
    return apiError("Unable to start guest mode right now.");
  }
}
