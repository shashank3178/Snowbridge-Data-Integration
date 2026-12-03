ALTER TABLE "Pipeline" ADD COLUMN "externalId" TEXT;
CREATE UNIQUE INDEX "Pipeline_providerDeploymentId_externalId_key" ON "Pipeline"("providerDeploymentId", "externalId");
