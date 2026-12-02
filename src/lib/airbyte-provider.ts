import { db } from "@/lib/db";
import { decryptAirbyteCredentials } from "@/lib/airbyte-credentials";
import { AirbyteProvider } from "@/providers/airbyte/client";

export async function getWorkspaceAirbyteProvider(workspaceId: string, deploymentId: string) {
  const deployment = await db.providerDeployment.findFirst({
    where: { id: deploymentId, workspaceId },
    select: {
      id: true,
      mode: true,
      externalWorkspaceId: true,
      baseUrl: true,
      credentialsCiphertext: true,
      credentialsIv: true,
      credentialsAuthTag: true,
      credentialKeyVersion: true,
    },
  });

  if (!deployment) throw new Error("PROVIDER_DEPLOYMENT_NOT_FOUND");
  if (deployment.mode !== "CLOUD") throw new Error("PROVIDER_MODE_NOT_SUPPORTED");

  const credentials = decryptAirbyteCredentials({
    ciphertext: deployment.credentialsCiphertext,
    iv: deployment.credentialsIv,
    authTag: deployment.credentialsAuthTag,
    keyVersion: deployment.credentialKeyVersion,
  });

  return new AirbyteProvider(
    deployment.externalWorkspaceId,
    credentials,
    `${deployment.baseUrl.replace(/\/+$/, "")}/v1`,
  );
}
