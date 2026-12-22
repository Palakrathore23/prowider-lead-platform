import { Prisma, type Provider } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const rules: Record<number, { fixed: number[]; pool: number[]; count: number }> = {
  1: { fixed: [1], pool: [2, 3, 4], count: 2 },
  2: { fixed: [5], pool: [6, 7, 8], count: 2 },
  3: { fixed: [1, 4], pool: [2, 3, 5, 6, 7, 8], count: 1 },
};

export async function allocateEnquiry(tx: Prisma.TransactionClient, enquiryId: string, serviceId: number) {
  const existing = await tx.enquiry.findUnique({ where: { id: enquiryId }, select: { status: true } });
  if (!existing) throw new Error("Enquiry does not exist");
  if (existing.status === "ALLOCATED") return { status: "ALLOCATED" as const, alreadyAllocated: true };
  const rule = rules[serviceId];
  if (!rule) throw new Error("Unknown service allocation rule");
  const all = await tx.provider.findMany({ where: { id: { in: [...rule.fixed, ...rule.pool] } }, orderBy: { id: "asc" } });
  const byId = new Map(all.map((p) => [p.id, p]));
  const period = new Date().toISOString().slice(0, 7);
  const fixed: Provider[] = rule.fixed.map((id) => byId.get(id)).filter((p): p is Provider => Boolean(p));
  const periodStart = new Date(`${period}-01T00:00:00.000Z`);
  // Quota checks are performed below in a transaction-serialized section.
  const fixedCounts = await Promise.all(fixed.map((p) => tx.leadAssignment.count({ where: { providerId: p.id, createdAt: { gte: p.quotaResetAt > periodStart ? p.quotaResetAt : periodStart } } })));
  const blocked = fixed.find((p, index) => !p.active || p.quotaPeriod !== period || fixedCounts[index] >= p.monthlyQuota);
  if (blocked || fixed.length !== rule.fixed.length) {
    const reason = blocked ? `${blocked.name} is ${!blocked.active ? "inactive" : blocked.quotaPeriod !== period ? "quota period expired" : "at monthly quota"}` : "Mandatory provider is unavailable";
    await tx.enquiry.update({ where: { id: enquiryId }, data: { status: "PENDING", pendingReason: reason } });
    return { status: "PENDING" as const, reason };
  }
  const pool = rule.pool.map((id) => byId.get(id)).filter((p): p is Provider => Boolean(p));
  const counts = await Promise.all(pool.map((p) => tx.leadAssignment.count({ where: { providerId: p.id, createdAt: { gte: p.quotaResetAt > periodStart ? p.quotaResetAt : periodStart } } })));
  const eligible = pool.filter((p, index) => p.active && p.quotaPeriod === period && counts[index] < p.monthlyQuota);
  const state = await tx.rotationState.upsert({ where: { serviceId }, create: { serviceId, cursor: 0 }, update: {} });
  const ordered = [...eligible].sort((a, b) => pool.findIndex((p) => p.id === a.id) - pool.findIndex((p) => p.id === b.id));
  if (ordered.length < rule.count) {
    const reason = `Only ${ordered.length} eligible rotation provider(s); ${rule.count} required`;
    await tx.enquiry.update({ where: { id: enquiryId }, data: { status: "PENDING", pendingReason: reason } });
    return { status: "PENDING" as const, reason };
  }
  const selected: Provider[] = [];
  for (let offset = 0; offset < ordered.length && selected.length < rule.count; offset++) selected.push(ordered[(state.cursor + offset) % ordered.length]);
  await tx.leadAssignment.createMany({ data: [...fixed, ...selected].map((provider) => ({ enquiryId, providerId: provider.id })) });
  await tx.rotationState.update({ where: { serviceId }, data: { cursor: (state.cursor + rule.count) % ordered.length } });
  await tx.enquiry.update({ where: { id: enquiryId }, data: { status: "ALLOCATED", pendingReason: null } });
  return { status: "ALLOCATED" as const, providerIds: [...fixed, ...selected].map((p) => p.id) };
}

export async function inAllocationTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  const period = new Date().toISOString().slice(0, 7);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(742901)`;
        await tx.provider.updateMany({ where: { quotaPeriod: { not: period } }, data: { quotaPeriod: period, quotaResetAt: new Date(`${period}-01T00:00:00.000Z`) } });
        return fn(tx);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15000 });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034" || attempt === 4) throw error;
    }
  }
  throw new Error("Allocation transaction could not be completed");
}
