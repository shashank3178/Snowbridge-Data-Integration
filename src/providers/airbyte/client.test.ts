import { afterEach, describe, expect, it, vi } from "vitest";
import { AirbyteProvider, SelfHostedAirbyteProvider } from "@/providers/airbyte/client";

describe("Airbyte provider adapters", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("authenticates and checks the configured Cloud workspace", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "token", expires_in: 180 })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ workspaceId: "workspace-1", name: "Analytics" })));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new AirbyteProvider("workspace-1", { clientId: "client-id", clientSecret: "client-secret" });
    await expect(provider.testConnection()).resolves.toMatchObject({ healthy: true, provider: "airbyte", workspaceId: "workspace-1", workspaceName: "Analytics" });
    expect(fetchMock).toHaveBeenNthCalledWith(1, "https://api.airbyte.com/v1/applications/token", expect.objectContaining({ method: "POST" }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://api.airbyte.com/v1/workspaces/workspace-1", expect.objectContaining({ method: "GET" }));
  });

  it("refreshes an expired Cloud token once after a 401", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "old", expires_in: 180 })))
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "new", expires_in: 180 })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ workspaceId: "w1" })));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new AirbyteProvider("w1", { clientId: "id", clientSecret: "secret" });
    await expect(provider.testConnection()).resolves.toMatchObject({ healthy: true });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("uses a bearer token and the self-managed public API base path", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "local-token", expires_in: 180 })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ workspaceId: "default", name: "Local Airbyte" })));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new SelfHostedAirbyteProvider("default", { clientId: "local-id", clientSecret: "local-secret" }, "https://airbyte.example.com");
    await provider.testConnection().catch(() => undefined);
    expect(fetchMock).toHaveBeenNthCalledWith(1, "https://airbyte.example.com/api/public/v1/applications/token", expect.objectContaining({ method: "POST" }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://airbyte.example.com/api/public/v1/workspaces/default", expect.objectContaining({
      headers: expect.objectContaining({ authorization: "Bearer local-token" }),
    }));
  });

  it("rejects an insecure self-hosted URL", () => {
    expect(() => new SelfHostedAirbyteProvider("default", { clientId: "id", clientSecret: "secret" }, "http://airbyte.example.com")).toThrow("SELF_HOSTED_AIRBYTE_REQUIRES_HTTPS");
  });

  it("normalizes connector definitions from Airbyte", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "token", expires_in: 180 })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: "def-1", name: "Postgres", documentationUrl: "https://docs.example.com" }] })));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new AirbyteProvider("w1", { clientId: "id", clientSecret: "secret" });
    await expect(provider.listSourceDefinitions()).resolves.toEqual([{ id: "def-1", name: "Postgres", connectorType: "source", documentationUrl: "https://docs.example.com" }]);
  });
});
