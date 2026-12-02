import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const auth0Id = process.env.SEED_AUTH0_SUB;
  const email = process.env.SEED_USER_EMAIL;
  if (!auth0Id || !email) {
    console.info("Seed skipped: set SEED_AUTH0_SUB and SEED_USER_EMAIL to create a local owner workspace.");
    return;
  }
  const user = await prisma.user.upsert({
    where: { auth0Id },
    create: { auth0Id, email, name: process.env.SEED_USER_NAME ?? "Snowbridge Local Admin" },
    update: { email },
  });
  const slug = process.env.SEED_WORKSPACE_SLUG ?? "snowbridge-local";
  const workspace = await prisma.workspace.upsert({
    where: { slug },
    create: { name: process.env.SEED_WORKSPACE_NAME ?? "Snowbridge Local", slug },
    update: {},
  });
  await prisma.membership.upsert({
    where: { userId_workspaceId: { userId: user.id, workspaceId: workspace.id } },
    create: { userId: user.id, workspaceId: workspace.id, role: "OWNER" },
    update: { role: "OWNER" },
  });
  console.info("Seeded local owner workspace", { workspaceId: workspace.id });
}

main().finally(async () => prisma.$disconnect());
