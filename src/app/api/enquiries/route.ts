import { NextResponse } from "next/server";
import { z } from "zod";
import { allocateEnquiry, inAllocationTransaction } from "@/lib/distribution";

const schema = z.object({ name: z.string().trim().min(2).max(100), mobile: z.string().trim().regex(/^\+?[0-9\s()-]{8,18}$/), city: z.string().trim().min(2).max(100), serviceId: z.coerce.number().int().min(1).max(3), description: z.string().trim().min(10).max(2000) });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please check all fields and try again.", details: parsed.error.flatten().fieldErrors }, { status: 400 });
  const data = parsed.data;
  const mobile = data.mobile.replace(/\D/g, "");
  try {
    const result = await inAllocationTransaction(async (tx) => {
      const service = await tx.service.findUniqueOrThrow({ where: { id: data.serviceId } });
      const enquiry = await tx.enquiry.create({ data: { customerName: data.name, mobile, city: data.city, description: data.description, serviceId: service.id } });
      const allocation = await allocateEnquiry(tx, enquiry.id, service.id);
      return { enquiryId: enquiry.id, service: service.name, ...allocation };
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "P2002") return NextResponse.json({ error: "This mobile number already has an enquiry for that service." }, { status: 409 });
    if (typeof error === "object" && error && "code" in error && (error as { code?: string }).code === "P2034") return NextResponse.json({ error: "Another request was being processed. Please submit again." }, { status: 409 });
    console.error("enquiry submission failed", error);
    return NextResponse.json({ error: "We could not save your enquiry. Please try again." }, { status: 500 });
  }
}
