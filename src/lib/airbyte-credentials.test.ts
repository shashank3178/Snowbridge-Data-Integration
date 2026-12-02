import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptAirbyteCredentials, encryptAirbyteCredentials } from "@/lib/airbyte-credentials";

describe("Airbyte credential encryption", () => {
  afterEach(() => {
    delete process.env.AIRBYTE_CREDENTIALS_ENCRYPTION_KEY;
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
    expect(() => encryptAirbyteCredentials({ clientId: "id", clientSecret: "secret" })).toThrow(
      "32-byte key",
    );
  });
});
