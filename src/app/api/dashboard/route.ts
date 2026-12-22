import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const search = url.searchParams.get("q")?.trim() ?? "";
  const serviceId = Number(url.searchParams.get("service") ?? 0);
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
  const take = 5;

  const enquiryFilter = {
    ...(serviceId ? { serviceId } : {}),
    ...(search
      ? {
          OR: [
            { customerName: { contains: search, mode: "insensitive" as const } },
            { mobile: { contains: search } },
            { city: { contains: search, mode: "insensitive" as const } },
            { description: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const providers = await prisma.provider.findMany({
    orderBy: { id: "asc" },
    include: {
      services: { include: { service: true } },
      assignments: {
        where: { enquiry: enquiryFilter },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * take,
        take,
        include: { enquiry: { include: { service: true } } },
      },
    },
  });

  const pending = await prisma.enquiry.findMany({
    where: { status: "PENDING" },
    include: { service: true },
    orderBy: { createdAt: "desc" },
  });

  const providersWithCounts = await Promise.all(
    providers.map(async (provider) => {
      const monthStart = new Date(`${new Date().toISOString().slice(0, 7)}-01T00:00:00.000Z`);
      const since = provider.quotaResetAt > monthStart ? provider.quotaResetAt : monthStart;
      const total = await prisma.leadAssignment.count({
        where: { providerId: provider.id, createdAt: { gte: since } },
      });
      return {
        id: provider.id,
        name: provider.name,
        active: provider.active,
        quota: provider.monthlyQuota,
        services: provider.services.map((item) => item.service.name),
        total,
        remaining: Math.max(0, provider.monthlyQuota - total),
        leads: provider.assignments.map((assignment) => ({
          id: assignment.id,
          name: assignment.enquiry.customerName,
          mobile: assignment.enquiry.mobile,
          city: assignment.enquiry.city,
          service: assignment.enquiry.service.name,
          description: assignment.enquiry.description,
          receivedAt: assignment.createdAt,
        })),
      };
    }),
  );

  return NextResponse.json({
    providers: providersWithCounts,
    pending: pending.map((enquiry) => ({
      id: enquiry.id,
      name: enquiry.customerName,
      service: enquiry.service.name,
      reason: enquiry.pendingReason,
    })),
  });
}
