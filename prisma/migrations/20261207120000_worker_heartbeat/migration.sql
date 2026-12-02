CREATE TABLE "WorkerHeartbeat" (
  "name" TEXT NOT NULL,
  "lastSeenAt" TIMESTAMP(3) NOT NULL,
  "metadata" JSONB,
  CONSTRAINT "WorkerHeartbeat_pkey" PRIMARY KEY ("name")
);
