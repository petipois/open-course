// Stripe payment checks. Access to the course is granted only when Stripe confirms a
// payment: through the signed webhook, or by asking Stripe's API directly. These helpers
// cover the second path, so a student who paid is never locked out because a webhook
// was late, lost or failed to save.
import Stripe from "stripe";
import { getStudent, updateStudent } from "@/lib/appwrite";

export const stripe = new Stripe(import.meta.env.STRIPE_SECRET_KEY!, {
  apiVersion: "2025-09-30.clover",
});

/** Checkout Session IDs look like cs_test_… or cs_live_…; anything else is never sent to Stripe. */
const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;

/** A Checkout Session that paid for the course on behalf of this user. */
function isPaidSessionFor(session: Stripe.Checkout.Session, userID: string): boolean {
  return (
    session.mode === "payment" &&
    session.payment_status === "paid" &&
    session.metadata?.userID === userID &&
    typeof session.payment_intent === "string"
  );
}

/**
 * Marks the student as paid. Safe to call more than once for the same payment:
 * the webhook and the API checks below may both record it.
 * Throws if the write fails, so callers can report the failure (the webhook returns 500).
 */
export async function recordPayment(userID: string, paymentIntentId: string) {
  const student = await getStudent(userID);
  if (student?.transaction_id) return; // already recorded
  await updateStudent(userID, {
    transaction_id: paymentIntentId,
    paymentDate: new Date().toISOString(),
  });
}

/** Records the payment from a webhook's Checkout Session. Returns false if it isn't a completed payment. */
export async function recordSessionPayment(session: Stripe.Checkout.Session): Promise<boolean> {
  const userID = session.metadata?.userID;
  if (!userID || !isPaidSessionFor(session, userID)) return false;
  await recordPayment(userID, session.payment_intent as string);
  return true;
}

/**
 * Checks the Checkout Session the student came back from (`?session_id=` on the success URL).
 * Unlocks the course only if Stripe says it is paid and it belongs to this signed-in user,
 * so a guessed or shared session ID unlocks nothing.
 */
export async function confirmCheckoutSession(sessionId: string, userID: string): Promise<boolean> {
  if (!SESSION_ID.test(sessionId)) return false;
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (!isPaidSessionFor(session, userID)) return false;
    await recordPayment(userID, session.payment_intent as string);
    return true;
  } catch (err) {
    console.error("Could not confirm checkout session:", err);
    return false;
  }
}

/**
 * Looks for a payment this user already made, for when the webhook never landed and the
 * student didn't come back through the success URL (for example, they closed the tab).
 * Called before showing or creating a checkout, so nobody is charged twice.
 */
export async function findExistingPayment(userID: string, email: string): Promise<boolean> {
  if (!email) return false;
  try {
    const sessions = await stripe.checkout.sessions.list({
      customer_details: { email },
      status: "complete",
      limit: 20,
    });
    const paid = sessions.data.find((s) => isPaidSessionFor(s, userID));
    if (!paid) return false;
    await recordPayment(userID, paid.payment_intent as string);
    return true;
  } catch (err) {
    console.error("Could not look up earlier payments:", err);
    return false;
  }
}
