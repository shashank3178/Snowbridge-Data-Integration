import { afterEach, describe, expect, it, vi } from "vitest";
import { AirbyteProvider } from "@/providers/airbyte/client";

describe("AirbyteProvider", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("authenticates and verifies access to the configured workspace", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "token", expires_in: 180 })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ workspaceId: "workspace-1", name: "Analytics" })));
    vi.stubGlobal("fetch", fetchMock);

    const provider = new AirbyteProvider("workspace-1", {
      clientId: "client-id",
      clientSecret: "client-secret",
    });
    await expect(provider.testConnection()).resolves.toEqual({
      id: "workspace-1",
      name: "Analytics",
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://api.airbyte.com/v1/applications/token",
      expect.objectContaining({ method: "POST" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.airbyte.com/v1/workspaces/workspace-1",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("does not report success when Airbyte rejects authentication", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("{}", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new AirbyteProvider("workspace-1", {
      clientId: "bad-id",
      clientSecret: "bad-secret",
    });
    await expect(provider.testConnection()).rejects.toThrow("AIRBYTE_AUTH_FAILED");
  });
});
