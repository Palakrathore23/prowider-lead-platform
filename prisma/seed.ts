import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
async function main() {
  for (const name of ["Service 1", "Service 2", "Service 3"]) await prisma.service.upsert({ where: { name }, create: { name }, update: {} });
  const matrix: Record<number, number[]> = { 1: [1, 2, 3, 4], 2: [5, 6, 7, 8], 3: [1, 2, 3, 4, 5, 6, 7, 8] };
  const period = new Date().toISOString().slice(0, 7);
  for (let id = 1; id <= 8; id++) {
    const provider = await prisma.provider.upsert({ where: { name: `Provider ${id}` }, create: { name: `Provider ${id}`, quotaPeriod: period }, update: {} });
    for (const serviceId of Object.keys(matrix).map(Number).filter((s) => matrix[s].includes(id))) await prisma.providerService.upsert({ where: { providerId_serviceId: { providerId: provider.id, serviceId } }, create: { providerId: provider.id, serviceId }, update: {} });
  }
}
main().finally(() => prisma.$disconnect());
