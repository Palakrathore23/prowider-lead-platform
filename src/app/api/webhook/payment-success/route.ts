import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const schema = z.object({ eventId: z.string().min(8).max(160), paymentId: z.string().min(8), outcome: z.enum(["success", "failed"]) });
function validSignature(body: string, signature: string | null) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(body).digest("hex");
  const supplied = signature.replace(/^sha256=/, "");
  return /^[a-f0-9]{64}$/i.test(supplied) && timingSafeEqual(Buffer.from(expected), Buffer.from(supplied));
}

export async function POST(request: Request) {
  const body = await request.text();
  if (!validSignature(body, request.headers.get("x-webhook-signature"))) return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(body); } catch { return NextResponse.json({ error: "Invalid payment event." }, { status: 400 }); }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return NextResponse.json({ error: "Invalid payment event." }, { status: 400 });
  const event = parsed.data;
  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(742902)`;
      const existing = await tx.paymentEvent.findUnique({ where: { id: event.eventId } });
      if (existing) return { duplicate: true };
      const payment = await tx.payment.findUniqueOrThrow({ where: { id: event.paymentId } });
      await tx.paymentEvent.create({ data: { id: event.eventId, paymentId: payment.id, eventType: `payment.${event.outcome}`, payload: event } });
      if (payment.status === "PENDING") {
        await tx.payment.update({ where: { id: payment.id }, data: { status: event.outcome === "success" ? "SUCCEEDED" : "FAILED" } });
        if (event.outcome === "success") await tx.provider.update({ where: { id: payment.providerId }, data: { subscriptionActive: true, monthlyQuota: 10, quotaPeriod: new Date().toISOString().slice(0, 7), quotaResetAt: new Date() } });
      }
      return { duplicate: false, status: event.outcome === "success" ? "SUCCEEDED" : "FAILED" };
    }, { isolationLevel: "ReadCommitted" });
    return NextResponse.json(result);
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "P2002") return NextResponse.json({ duplicate: true });
    console.error("payment webhook failed", error);
    return NextResponse.json({ error: "Payment event could not be processed." }, { status: 500 });
  }
}
