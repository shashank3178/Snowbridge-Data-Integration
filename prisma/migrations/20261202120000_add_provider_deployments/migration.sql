CREATE TYPE "ProviderDeploymentMode" AS ENUM ('CLOUD', 'SELF_MANAGED');
CREATE TYPE "ProviderDeploymentStatus" AS ENUM ('PENDING', 'ACTIVE', 'ERROR');

CREATE TABLE "ProviderDeployment" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mode" "ProviderDeploymentMode" NOT NULL DEFAULT 'CLOUD',
    "baseUrl" TEXT NOT NULL DEFAULT 'https://api.airbyte.com',
    "externalWorkspaceId" TEXT NOT NULL,
    "credentialsCiphertext" TEXT NOT NULL,
    "credentialsIv" TEXT NOT NULL,
    "credentialsAuthTag" TEXT NOT NULL,
    "credentialKeyVersion" INTEGER NOT NULL DEFAULT 1,
    "status" "ProviderDeploymentStatus" NOT NULL DEFAULT 'PENDING',
    "lastVerifiedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProviderDeployment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProviderDeployment_workspaceId_name_key" ON "ProviderDeployment"("workspaceId", "name");
CREATE INDEX "ProviderDeployment_workspaceId_status_idx" ON "ProviderDeployment"("workspaceId", "status");

ALTER TABLE "ProviderDeployment"
ADD CONSTRAINT "ProviderDeployment_workspaceId_fkey"
FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
