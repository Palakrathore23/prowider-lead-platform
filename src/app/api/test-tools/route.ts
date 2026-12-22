import { createHmac, randomInt, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { isTestAuthorized } from "@/lib/test-auth";
import { prisma } from "@/lib/prisma";
import { allocateEnquiry, inAllocationTransaction } from "@/lib/distribution";

export async function POST(request: Request) {
  if (!isTestAuthorized(request)) return NextResponse.json({ error: "Testing access is required." }, { status: 403 });
  const body = await request.json().catch(() => ({})) as { action?: string; count?: number; providerId?: number };
  if (body.action === "leads") {
    const count = Math.min(20, Math.max(1, Number(body.count) || 1));
    const serviceId = Math.floor(Math.random() * 3) + 1;
    const outcomes = await Promise.all(Array.from({ length: count }, async (_, i) => {
      const response = await fetch(new URL("/api/enquiries", request.url), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: `Sample Customer ${Date.now()}-${i}`, mobile: String(randomInt(1000000000, 9999999999)), city: "Bengaluru", serviceId, description: "Looking for a reliable provider for a new service requirement." }) });
      return { status: response.status, ...(await response.json()) as object };
    }));
    return NextResponse.json({ results: outcomes });
  }
  if (body.action === "retry-pending") {
    const items = await prisma.enquiry.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" } });
    const results = [];
    for (const item of items) results.push(await inAllocationTransaction((tx) => allocateEnquiry(tx, item.id, item.serviceId)));
    return NextResponse.json({ retried: results.length, results });
  }
  if (body.action === "notification-fail") {
    const changed = await prisma.leadAssignment.updateMany({ data: { notificationStatus: "FAILED", notificationError: "Simulated delivery failure" } });
    return NextResponse.json({ failedNotifications: changed.count });
  }
  if (body.action === "notification-retry") {
    const changed = await prisma.leadAssignment.updateMany({ where: { notificationStatus: "FAILED" }, data: { notificationStatus: "SENT", notificationError: null } });
    return NextResponse.json({ retriedNotifications: changed.count });
  }
  if (![1,2,3,4,5,6,7,8].includes(Number(body.providerId))) return NextResponse.json({ error: "Choose a provider." }, { status: 400 });
  const paymentResponse = await fetch(new URL("/api/subscribe", request.url), { method: "POST", headers: { "content-type": "application/json", "x-test-tools-key": request.headers.get("x-test-tools-key")! }, body: JSON.stringify({ providerId: body.providerId }) });
  const payment = await paymentResponse.json() as { paymentId?: string };
  if (!payment.paymentId) return NextResponse.json({ error: "Could not create payment." }, { status: 500 });
  const outcome = body.action === "payment-failed" ? "failed" : "success";
  const eventId = body.action === "payment-duplicate" ? `evt_repeat_${randomUUID()}` : `evt_${randomUUID()}`;
  const event = JSON.stringify({ eventId, paymentId: payment.paymentId, outcome });
  const signature = createHmac("sha256", process.env.WEBHOOK_SECRET ?? "").update(event).digest("hex");
  const headers = { "content-type": "application/json", "x-webhook-signature": signature };
  const call = () => fetch(new URL("/api/webhook/payment-success", request.url), { method: "POST", headers, body: event });
  if (body.action === "payment-invalid") { const bad = await fetch(new URL("/api/webhook/payment-success", request.url), { method: "POST", headers: { ...headers, "x-webhook-signature": "0".repeat(64) }, body: event }); return NextResponse.json({ invalid: await bad.json() }); }
  const first = await call();
  const firstResult = await first.json();
  if (body.action === "payment-duplicate") { const second = await call(); return NextResponse.json({ first: firstResult, second: await second.json() }); }
  return NextResponse.json(firstResult);
}
