import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isTestAuthorized } from "@/lib/test-auth";

export async function POST(request: Request) {
  if (!isTestAuthorized(request)) return NextResponse.json({ error: "Testing access is required." }, { status: 403 });
  const parsed = z.object({ providerId: z.coerce.number().int().min(1).max(8) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a valid provider." }, { status: 400 });
  const payment = await prisma.payment.create({ data: { providerId: parsed.data.providerId } });
  return NextResponse.json({ paymentId: payment.id, status: payment.status, amount: payment.amount, currency: payment.currency }, { status: 201 });
}
