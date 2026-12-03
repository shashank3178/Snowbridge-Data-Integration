import { afterEach, describe, expect, it } from "vitest";
import { decryptAirbyteCredentials, encryptAirbyteCredentials } from "@/lib/airbyte-credentials";

describe("Airbyte credential encryption", () => {
  afterEach(() => {
    delete process.env.AIRBYTE_CREDENTIALS_ENCRYPTION_KEY;
    delete process.env.AIRBYTE_CREDENTIALS_ENCRYPTION_KEYS;
    delete process.env.AIRBYTE_CREDENTIALS_ACTIVE_KEY_VERSION;
  });

  it("encrypts and decrypts credentials without storing plaintext", () => {
    process.env.AIRBYTE_CREDENTIALS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const credentials = { clientId: "client-id", clientSecret: "very-secret" };
    const encrypted = encryptAirbyteCredentials(credentials);
    expect(JSON.stringify(encrypted)).not.toContain(credentials.clientSecret);
    expect(decryptAirbyteCredentials(encrypted)).toEqual(credentials);
  });

  it("rejects keys that are not 32 bytes", () => {
    process.env.AIRBYTE_CREDENTIALS_ENCRYPTION_KEY = Buffer.alloc(16, 1).toString("base64");
    expect(() => encryptAirbyteCredentials({ clientId: "id", clientSecret: "secret" })).toThrow("32-byte key");
  });

  it("supports versioned key rotation without losing access to the old key", () => {
    const oldKey = Buffer.alloc(32, 1).toString("base64");
    const newKey = Buffer.alloc(32, 2).toString("base64");
    process.env.AIRBYTE_CREDENTIALS_ENCRYPTION_KEYS = JSON.stringify({ "1": oldKey, "2": newKey });
    const original = encryptAirbyteCredentials({ clientId: "id", clientSecret: "old-secret" });
    process.env.AIRBYTE_CREDENTIALS_ACTIVE_KEY_VERSION = "2";
    const rotated = encryptAirbyteCredentials(decryptAirbyteCredentials(original));
    expect(original.keyVersion).toBe(1);
    expect(rotated.keyVersion).toBe(2);
    expect(decryptAirbyteCredentials(original).clientSecret).toBe("old-secret");
    expect(decryptAirbyteCredentials(rotated).clientSecret).toBe("old-secret");
  });
});
