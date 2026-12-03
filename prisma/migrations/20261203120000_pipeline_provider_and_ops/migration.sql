CREATE TYPE "ConnectionKind" AS ENUM ('SOURCE', 'DESTINATION');
ALTER TABLE "ProviderDeployment" ADD CONSTRAINT "ProviderDeployment_id_workspaceId_key" UNIQUE ("id", "workspaceId");

ALTER TABLE "Connection"
  ADD COLUMN "providerDeploymentId" TEXT,
  ADD COLUMN "connectorType" "ConnectionKind" NOT NULL DEFAULT 'SOURCE',
  ADD COLUMN "connectorDefinitionId" TEXT;
ALTER TABLE "Connection" ADD CONSTRAINT "Connection_id_workspaceId_key" UNIQUE ("id", "workspaceId");
ALTER TABLE "Connection" ADD CONSTRAINT "Connection_providerDeploymentId_workspaceId_fkey"
  FOREIGN KEY ("providerDeploymentId", "workspaceId")
  REFERENCES "ProviderDeployment"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Pipeline" ADD COLUMN "providerDeploymentId" TEXT;
ALTER TABLE "Pipeline" ADD CONSTRAINT "Pipeline_providerDeploymentId_workspaceId_fkey"
  FOREIGN KEY ("providerDeploymentId", "workspaceId")
  REFERENCES "ProviderDeployment"("id", "workspaceId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Pipeline" DROP CONSTRAINT "Pipeline_sourceConnectionId_fkey";
ALTER TABLE "Pipeline" DROP CONSTRAINT "Pipeline_destinationConnectionId_fkey";
ALTER TABLE "Pipeline" ADD CONSTRAINT "Pipeline_sourceConnectionId_workspaceId_fkey"
  FOREIGN KEY ("sourceConnectionId", "workspaceId")
  REFERENCES "Connection"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Pipeline" ADD CONSTRAINT "Pipeline_destinationConnectionId_workspaceId_fkey"
  FOREIGN KEY ("destinationConnectionId", "workspaceId")
  REFERENCES "Connection"("id", "workspaceId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PipelineRun"
  ADD COLUMN "providerJobId" TEXT,
  ADD COLUMN "providerJobStatus" TEXT,
  ADD COLUMN "lastPolledAt" TIMESTAMP(3),
  ADD COLUMN "logs" JSONB;
CREATE INDEX "PipelineRun_providerJobId_idx" ON "PipelineRun"("providerJobId");

CREATE TABLE "StripeEvent" (
  "id" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "workspaceId" TEXT,
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StripeEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StripeEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "StripeEvent_workspaceId_createdAt_idx" ON "StripeEvent"("workspaceId", "createdAt");

CREATE TABLE "Notification" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "readAt" TIMESTAMP(3),
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Notification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Notification_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "Notification_workspaceId_readAt_createdAt_idx" ON "Notification"("workspaceId", "readAt", "createdAt");
