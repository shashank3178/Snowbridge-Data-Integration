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
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://api.airbyte.com/v1/workspaces/workspace-1", expect.objectContaining({ headers: expect.objectContaining({ accept: "application/json" }) }));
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
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] })));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new SelfHostedAirbyteProvider("default", { clientId: "local-id", clientSecret: "local-secret" }, "https://airbyte.example.com");
    await provider.testConnection().catch(() => undefined);
    expect(fetchMock).toHaveBeenNthCalledWith(1, "https://airbyte.example.com/api/public/v1/applications/token", expect.objectContaining({ method: "POST" }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://airbyte.example.com/api/public/v1/sources?limit=1", expect.objectContaining({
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
  it("provisions source and destination resources, creates a connection, and normalizes sync jobs", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "token", expires_in: 180 })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ sourceId: "src-1" })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ destinationId: "dst-1" })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ connectionId: "conn-1", status: "active" })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ job: { id: "job-1", status: "pending" } })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ job: { id: "job-1", status: "succeeded", connectionId: "conn-1" } })));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new AirbyteProvider("w1", { clientId: "id", clientSecret: "secret" });
    await expect(provider.createSource({ name: "Postgres source", definitionId: "src-def", configuration: { host: "db" } })).resolves.toMatchObject({ id: "src-1", connectorType: "source" });
    await expect(provider.createDestination({ name: "Warehouse", definitionId: "dst-def", configuration: { host: "warehouse" } })).resolves.toMatchObject({ id: "dst-1", connectorType: "destination" });
    await expect(provider.createConnection({ name: "replicate", sourceId: "src-1", destinationId: "dst-1" })).resolves.toMatchObject({ id: "conn-1", status: "active" });
    await expect(provider.triggerSync("conn-1")).resolves.toMatchObject({ id: "job-1", connectionId: "conn-1" });
    await expect(provider.getJob("job-1")).resolves.toMatchObject({ id: "job-1", connectionId: "conn-1", status: "succeeded" });
  });

  it("loads connector specifications from the provider API", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "token", expires_in: 180 })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ connectionSpecification: { type: "object", properties: { host: { type: "string" } } } })));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new AirbyteProvider("w1", { clientId: "id", clientSecret: "secret" });
    await expect(provider.getConnectorSpecification("source", "definition-1")).resolves.toMatchObject({
      definitionId: "definition-1",
      connectorType: "source",
      connectionSpecification: { type: "object" },
    });
  });

  it("normalizes Airbyte's snake_case connection IDs when listing connections", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "token", expires_in: 180 })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ connection_id: "conn-snake", name: "Warehouse sync", sourceId: "src", destinationId: "dst", status: "active", schedule: { scheduleType: "manual" } }] })));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new AirbyteProvider("w1", { clientId: "id", clientSecret: "secret" });
    await expect(provider.listConnections()).resolves.toMatchObject([{ id: "conn-snake", name: "Warehouse sync", sourceId: "src", destinationId: "dst", status: "active" }]);
  });

});
