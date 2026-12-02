import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { db } from "@/lib/db";
import { getStripeClient } from "@/lib/stripe";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const signature = request.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !secret) return NextResponse.json({ error: "WEBHOOK_NOT_CONFIGURED" }, { status: 400 });
  let event: Stripe.Event;
  try { event = getStripeClient().webhooks.constructEvent(await request.text(), signature, secret); }
  catch { return NextResponse.json({ error: "INVALID_WEBHOOK_SIGNATURE" }, { status: 400 }); }

  try {
    await db.stripeEvent.create({ data: { id: event.id, type: event.type } });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return NextResponse.json({ received: true, duplicate: true });
    return NextResponse.json({ error: "WEBHOOK_DEDUPLICATION_FAILED" }, { status: 500 });
  }

  let workspaceId: string | null = null;
  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      workspaceId = session.metadata?.workspaceId ?? null;
      const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
      if (workspaceId && subscriptionId) {
        await db.workspace.update({ where: { id: workspaceId }, data: { stripeSubscriptionId: subscriptionId, subscriptionStatus: "active", planKey: session.metadata?.planKey ?? "pro" } });
      }
    }

    if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
      const subscription = event.data.object as Stripe.Subscription;
      workspaceId = subscription.metadata.workspaceId ?? null;
      const periodFields = subscription as unknown as { current_period_end?: number; items?: { data?: Array<{ current_period_end?: number }> } };
      const currentPeriodEnd = periodFields.current_period_end ?? periodFields.items?.data?.[0]?.current_period_end;
      if (workspaceId) await db.workspace.update({
        where: { id: workspaceId },
        data: {
          stripeSubscriptionId: event.type === "customer.subscription.deleted" ? null : subscription.id,
          subscriptionStatus: event.type === "customer.subscription.deleted" ? "canceled" : subscription.status,
          planKey: event.type === "customer.subscription.deleted" ? "free" : subscription.metadata.planKey ?? "pro",
          currentPeriodEnd: currentPeriodEnd ? new Date(currentPeriodEnd * 1000) : null,
        },
      });
    }

    if (event.type === "invoice.payment_failed" || event.type === "invoice.paid") {
      const invoice = event.data.object as Stripe.Invoice;
      const invoiceFields = invoice as unknown as { subscription?: string | { id?: string } | null; parent?: { subscription_details?: { subscription?: string | { id?: string } | null } } };
      const subscriptionValue = invoiceFields.subscription ?? invoiceFields.parent?.subscription_details?.subscription;
      const subscriptionId = typeof subscriptionValue === "string" ? subscriptionValue : subscriptionValue?.id;
      if (subscriptionId) {
        const workspace = await db.workspace.findFirst({ where: { stripeSubscriptionId: subscriptionId }, select: { id: true } });
        workspaceId = workspace?.id ?? null;
        if (workspaceId) await db.workspace.update({ where: { id: workspaceId }, data: { subscriptionStatus: event.type === "invoice.paid" ? "active" : "past_due" } });
      }
    }

    await db.stripeEvent.update({ where: { id: event.id }, data: { workspaceId, processedAt: new Date() } });
    return NextResponse.json({ received: true });
  } catch (error) {
    await db.stripeEvent.delete({ where: { id: event.id } }).catch(() => undefined);
    console.error("Stripe webhook processing failed", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "WEBHOOK_PROCESSING_FAILED" }, { status: 500 });
  }
}
