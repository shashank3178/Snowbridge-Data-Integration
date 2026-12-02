import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { db } from "@/lib/db";
import { getStripeClient } from "@/lib/stripe";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const signature = request.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !secret) {
    return NextResponse.json({ error: "WEBHOOK_NOT_CONFIGURED" }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = getStripeClient().webhooks.constructEvent(await request.text(), signature, secret);
  } catch {
    return NextResponse.json({ error: "INVALID_WEBHOOK_SIGNATURE" }, { status: 400 });
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      const workspaceId = session.metadata?.workspaceId;
      const subscriptionId =
        typeof session.subscription === "string"
          ? session.subscription
          : session.subscription?.id;

      if (workspaceId && subscriptionId) {
        await db.workspace.update({
          where: { id: workspaceId },
          data: {
            stripeSubscriptionId: subscriptionId,
            subscriptionStatus: "active",
            planKey: "pro",
          },
        });
      }
    }

    if (
      event.type === "customer.subscription.updated" ||
      event.type === "customer.subscription.deleted"
    ) {
      const subscription = event.data.object as Stripe.Subscription;
      const workspaceId = subscription.metadata.workspaceId;

      // Stripe's newer API versions expose billing-period dates on subscription
      // items; older versions exposed current_period_end on the subscription.
      const periodFields = subscription as unknown as {
        current_period_end?: number;
        items?: { data?: Array<{ current_period_end?: number }> };
      };
      const currentPeriodEnd =
        periodFields.current_period_end ??
        periodFields.items?.data?.[0]?.current_period_end;

      if (workspaceId) {
        await db.workspace.update({
          where: { id: workspaceId },
          data: {
            stripeSubscriptionId:
              event.type === "customer.subscription.deleted" ? null : subscription.id,
            subscriptionStatus: subscription.status,
            planKey:
              event.type === "customer.subscription.deleted"
                ? "free"
                : subscription.metadata.planKey ?? "pro",
            currentPeriodEnd: currentPeriodEnd ? new Date(currentPeriodEnd * 1000) : null,
          },
        });
      }
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("Stripe webhook processing failed", error);
    return NextResponse.json({ error: "WEBHOOK_PROCESSING_FAILED" }, { status: 500 });
  }
}
