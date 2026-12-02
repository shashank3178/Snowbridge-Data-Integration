import { db } from "@/lib/db";
import { decryptAirbyteCredentials } from "@/lib/airbyte-credentials";
import { AirbyteProvider, SelfHostedAirbyteProvider } from "@/providers/airbyte/client";

export async function getWorkspaceAirbyteProvider(workspaceId: string, deploymentId: string) {
  const deployment = await db.providerDeployment.findFirst({
    where: { id: deploymentId, workspaceId },
    select: { id: true, mode: true, externalWorkspaceId: true, baseUrl: true, credentialsCiphertext: true, credentialsIv: true, credentialsAuthTag: true, credentialKeyVersion: true },
  });
  if (!deployment) throw new Error("PROVIDER_DEPLOYMENT_NOT_FOUND");
  const credentials = deployment.mode === "MANAGED_CLOUD"
    ? { clientId: process.env.AIRBYTE_MANAGED_CLIENT_ID ?? "", clientSecret: process.env.AIRBYTE_MANAGED_CLIENT_SECRET ?? "" }
    : decryptAirbyteCredentials({
        ciphertext: deployment.credentialsCiphertext, iv: deployment.credentialsIv,
        authTag: deployment.credentialsAuthTag, keyVersion: deployment.credentialKeyVersion,
      });
  if (!credentials.clientId || !credentials.clientSecret) throw new Error("AIRBYTE_CREDENTIALS_NOT_CONFIGURED");
  if (deployment.mode === "SELF_MANAGED") {
    return new SelfHostedAirbyteProvider(deployment.externalWorkspaceId, credentials, deployment.baseUrl);
  }
  return new AirbyteProvider(
    deployment.externalWorkspaceId, credentials,
    `${deployment.baseUrl.replace(/\/+$/, "")}/v1`,
  );
}

export function validateSelfHostedAirbyteUrl(value: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("INVALID_SELF_HOSTED_AIRBYTE_URL"); }
  if (url.protocol !== "https:" && !(process.env.ALLOW_HTTP_SELF_HOSTED_AIRBYTE === "true" && url.protocol === "http:" && url.hostname === "localhost")) {
    throw new Error("SELF_HOSTED_AIRBYTE_HTTPS_REQUIRED");
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/") throw new Error("SELF_HOSTED_AIRBYTE_URL_MUST_BE_ORIGIN_ONLY");
  const allowed = (process.env.AIRBYTE_SELF_HOSTED_ALLOWED_HOSTS ?? "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes(url.hostname.toLowerCase())) throw new Error("SELF_HOSTED_AIRBYTE_HOST_NOT_ALLOWLISTED");
  return url;
}
