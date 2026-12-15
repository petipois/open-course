// Auth guards for API routes. Pages do their own checks; every route under
// /api (except the Stripe webhook, which verifies its signature) must call one.
import type { APIContext } from "astro";
import { instructorCheck } from "@/lib/helper";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

type CurrentUser = NonNullable<Awaited<ReturnType<APIContext["locals"]["currentUser"]>>>;

export type AuthResult =
  | { ok: true; user: CurrentUser; email: string; isInstructor: boolean }
  | { ok: false; response: Response };

/** Requires a signed-in Clerk user. */
export async function requireUser(locals: APIContext["locals"]): Promise<AuthResult> {
  const { userId } = locals.auth();
  if (!userId) return { ok: false, response: json(401, { error: "Not signed in" }) };

  const user = await locals.currentUser();
  if (!user) return { ok: false, response: json(401, { error: "Not signed in" }) };

  const email =
    user.primaryEmailAddress?.emailAddress ?? user.emailAddresses[0]?.emailAddress ?? "";
  const isInstructor = email !== "" && (await instructorCheck(email));
  return { ok: true, user, email, isInstructor };
}

/** Requires the signed-in user to be the instructor (INSTRUCTOR_EMAIL). */
export async function requireInstructor(locals: APIContext["locals"]): Promise<AuthResult> {
  const result = await requireUser(locals);
  if (result.ok && !result.isInstructor) {
    return { ok: false, response: json(403, { error: "Instructor only" }) };
  }
  return result;
}
