import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type EncryptedSecret = { ciphertext: string; iv: string; authTag: string; keyVersion: number };
type Credentials = { clientId: string; clientSecret: string };

function keyForVersion(version: number): Buffer {
  const keyring = process.env.AIRBYTE_CREDENTIALS_ENCRYPTION_KEYS;
  if (keyring) {
    let parsed: Record<string, string>;
    try { parsed = JSON.parse(keyring) as Record<string, string>; }
    catch { throw new Error("AIRBYTE_CREDENTIALS_ENCRYPTION_KEYS must be a JSON object"); }
    const encoded = parsed[String(version)];
    if (!encoded) throw new Error(`AIRBYTE_CREDENTIALS_KEY_VERSION_${version}_MISSING`);
    const key = Buffer.from(encoded, "base64");
    if (key.length !== 32) throw new Error("Airbyte credential encryption keys must decode to 32 bytes");
    return key;
  }
  if (version !== 1) throw new Error(`AIRBYTE_CREDENTIALS_KEY_VERSION_${version}_MISSING`);
  const encoded = process.env.AIRBYTE_CREDENTIALS_ENCRYPTION_KEY;
  if (!encoded) throw new Error("AIRBYTE_CREDENTIALS_ENCRYPTION_KEY is required");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("AIRBYTE_CREDENTIALS_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  return key;
}

export function activeCredentialKeyVersion(): number {
  const version = Number(process.env.AIRBYTE_CREDENTIALS_ACTIVE_KEY_VERSION ?? "1");
  if (!Number.isInteger(version) || version < 1) throw new Error("AIRBYTE_CREDENTIALS_ACTIVE_KEY_VERSION must be a positive integer");
  keyForVersion(version);
  return version;
}

export function encryptAirbyteCredentials(value: Credentials): EncryptedSecret {
  const keyVersion = activeCredentialKeyVersion();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyForVersion(keyVersion), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return { ciphertext: ciphertext.toString("base64"), iv: iv.toString("base64"), authTag: cipher.getAuthTag().toString("base64"), keyVersion };
}

export function decryptAirbyteCredentials(value: EncryptedSecret): Credentials {
  const decipher = createDecipheriv("aes-256-gcm", keyForVersion(value.keyVersion), Buffer.from(value.iv, "base64"));
  decipher.setAuthTag(Buffer.from(value.authTag, "base64"));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "base64")), decipher.final()]).toString("utf8");
  const parsed: unknown = JSON.parse(plaintext);
  if (typeof parsed !== "object" || parsed === null || !("clientId" in parsed) || !("clientSecret" in parsed) || typeof parsed.clientId !== "string" || typeof parsed.clientSecret !== "string") {
    throw new Error("INVALID_STORED_AIRBYTE_CREDENTIALS");
  }
  return { clientId: parsed.clientId, clientSecret: parsed.clientSecret };
}
