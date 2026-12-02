import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const KEY_VERSION = 1;

export type EncryptedSecret = {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
};

function encryptionKey(): Buffer {
  const encoded = process.env.AIRBYTE_CREDENTIALS_ENCRYPTION_KEY;
  if (!encoded) throw new Error("AIRBYTE_CREDENTIALS_ENCRYPTION_KEY is required");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) {
    throw new Error("AIRBYTE_CREDENTIALS_ENCRYPTION_KEY must be a base64-encoded 32-byte key");
  }
  return key;
}

export function encryptAirbyteCredentials(value: { clientId: string; clientSecret: string }): EncryptedSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyVersion: KEY_VERSION,
  };
}

export function decryptAirbyteCredentials(value: EncryptedSecret): { clientId: string; clientSecret: string } {
  if (value.keyVersion !== KEY_VERSION) throw new Error("UNSUPPORTED_CREDENTIAL_KEY_VERSION");
  const decipher = createDecipheriv(
    ALGORITHM,
    encryptionKey(),
    Buffer.from(value.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(value.authTag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(value.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
  const parsed: unknown = JSON.parse(plaintext);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("clientId" in parsed) ||
    !("clientSecret" in parsed) ||
    typeof parsed.clientId !== "string" ||
    typeof parsed.clientSecret !== "string"
  ) {
    throw new Error("INVALID_STORED_AIRBYTE_CREDENTIALS");
  }
  return { clientId: parsed.clientId, clientSecret: parsed.clientSecret };
}
