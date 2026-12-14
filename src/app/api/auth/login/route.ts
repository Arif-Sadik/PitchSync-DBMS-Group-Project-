import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, logServerError } from "@/lib/api/responses";
import { createSessionToken, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from "@/lib/auth/token";
import { authenticateWithFailover } from "@/lib/db/failover/auth-repository";

export const runtime = "nodejs";
const loginSchema = z.object({ identifier: z.string().trim().min(1).max(100), password: z.string().min(1).max(200) });

export async function POST(request: Request) {
  const parsed = loginSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("Enter a valid username and password.", 400);
  try {
    const account = await authenticateWithFailover(parsed.data.identifier, parsed.data.password);
    if (!account) return apiError("Invalid username or password.", 401);
    const session = { accountId: account.accountId, personId: account.personId, username: account.username, fullName: account.fullName, role: account.role, ...(account.integrityScope ? { integrityScope: account.integrityScope } : {}) };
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
    logServerError("sign in", error);
    return apiError("Unable to sign in right now.");
  }
}
