import type { APIRoute } from "astro";
import type Stripe from "stripe";
import { stripe, recordSessionPayment } from "@/lib/payments";

export const POST: APIRoute = async ({ request }) => {
  // 1️⃣ Get the raw request body
  const payload = await request.text();
  const sig = request.headers.get("stripe-signature");

  if (!sig) {
    console.error("Missing stripe-signature header");
    return new Response(JSON.stringify({ error: "Missing signature" }), { status: 400 });
  }

  let event: Stripe.Event;

  // 2️⃣ Verify the webhook signature
  try {
    event = stripe.webhooks.constructEvent(payload, sig, import.meta.env.STRIPE_WEBHOOK_SECRET);
  } catch (err: any) {
    console.error("Webhook signature verification failed:", err.message);
    return new Response(JSON.stringify({ error: `Webhook Error: ${err.message}` }), { status: 400 });
  }

  console.log("Webhook received:", event.type);

  // 3️⃣ Handle the different event types
  switch (event.type) {
    // async_payment_succeeded covers payment methods that confirm later; cards complete at once.
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      try {
        if (await recordSessionPayment(session)) {
          console.log(`✅ Student ${session.metadata?.userID} marked as paid`);
        }
      } catch (err) {
        // Tell Stripe it failed, so it retries (for up to 3 days in live mode).
        // Acknowledging a failed write would leave a paying student locked out.
        console.error("Error recording payment:", err);
        return new Response(JSON.stringify({ error: "Could not record payment" }), { status: 500 });
      }
      break;
    }

    case "payment_intent.payment_failed": {
      const paymentIntent = event.data.object as Stripe.PaymentIntent;
      const userID = paymentIntent.metadata?.userID;
      // Nothing to store: access is granted only when checkout.session.completed sets
      // transaction_id, and the students table has no payment-status column.
      if (userID) console.log(`⚠️ Payment failed for user: ${userID}`);
      break;
    }

    case "payment_intent.succeeded": {
      const paymentIntent = event.data.object as Stripe.PaymentIntent;
      const userID = paymentIntent.metadata?.userID;
      if (userID) console.log(`✅ Payment succeeded for user: ${userID}`);
      break;
    }

    case "checkout.session.expired": {
      const session = event.data.object as Stripe.Checkout.Session;
      const userID = session.metadata?.userID;
      if (userID) console.log(`⏱️ Checkout session expired for user: ${userID}`);
      break;
    }

    default:
      console.log(`Unhandled event type: ${event.type}`);
  }

  // 4️⃣ Acknowledge the event once it has been handled
  return new Response(JSON.stringify({ received: true }), { status: 200 });
};
