import { PrismaClient } from "@prisma/client";
import { activeCredentialKeyVersion, decryptAirbyteCredentials, encryptAirbyteCredentials } from "../src/lib/airbyte-credentials";

const prisma = new PrismaClient();
async function main() {
  const targetVersion = activeCredentialKeyVersion();
  const deployments = await prisma.providerDeployment.findMany();
  let rotated = 0;
  for (const deployment of deployments) {
    if (deployment.credentialKeyVersion === targetVersion) continue;
    const credentials = decryptAirbyteCredentials({
      ciphertext: deployment.credentialsCiphertext, iv: deployment.credentialsIv,
      authTag: deployment.credentialsAuthTag, keyVersion: deployment.credentialKeyVersion,
    });
    const encrypted = encryptAirbyteCredentials(credentials);
    await prisma.providerDeployment.update({
      where: { id: deployment.id },
      data: { credentialsCiphertext: encrypted.ciphertext, credentialsIv: encrypted.iv, credentialsAuthTag: encrypted.authTag, credentialKeyVersion: encrypted.keyVersion },
    });
    rotated += 1;
  }
  console.info(`Re-encrypted ${rotated} Airbyte deployment credential records to key version ${targetVersion}.`);
}
main().catch(error => { console.error("Credential rotation failed", error); process.exitCode = 1; }).finally(async () => prisma.$disconnect());
