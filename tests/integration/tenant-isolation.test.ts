import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const integration = describe.skipIf(!process.env.DATABASE_URL);

integration("database tenant isolation constraints", () => {
  const suffix = randomUUID();
  let workspaceA = "";
  let workspaceB = "";
  let sourceA = "";
  let destinationA = "";
  let sourceB = "";

  beforeAll(async () => {
    const a = await prisma.workspace.create({ data: { name: "Tenant A test", slug: `tenant-a-${suffix}` } });
    const b = await prisma.workspace.create({ data: { name: "Tenant B test", slug: `tenant-b-${suffix}` } });
    workspaceA = a.id;
    workspaceB = b.id;
    const [sa, da, sb] = await Promise.all([
      prisma.connection.create({ data: { workspaceId: workspaceA, name: "A source", provider: "airbyte", connectorType: "SOURCE" } }),
      prisma.connection.create({ data: { workspaceId: workspaceA, name: "A destination", provider: "airbyte", connectorType: "DESTINATION" } }),
      prisma.connection.create({ data: { workspaceId: workspaceB, name: "B source", provider: "airbyte", connectorType: "SOURCE" } }),
    ]);
    sourceA = sa.id;
    destinationA = da.id;
    sourceB = sb.id;
  });

  afterAll(async () => {
    if (workspaceA) await prisma.workspace.deleteMany({ where: { id: workspaceA } });
    if (workspaceB) await prisma.workspace.deleteMany({ where: { id: workspaceB } });
    await prisma.$disconnect();
  });

  it("allows pipelines to reference connections in the same workspace", async () => {
    const pipeline = await prisma.pipeline.create({
      data: { workspaceId: workspaceA, name: "Tenant A pipeline", sourceConnectionId: sourceA, destinationConnectionId: destinationA },
    });
    expect(pipeline.workspaceId).toBe(workspaceA);
    await prisma.pipeline.delete({ where: { id: pipeline.id } });
  });

  it("rejects a pipeline that references another tenant's source connection", async () => {
    await expect(prisma.pipeline.create({
      data: { workspaceId: workspaceA, name: "Cross tenant pipeline", sourceConnectionId: sourceB, destinationConnectionId: destinationA },
    })).rejects.toThrow();
  });
});
