import type {
  ConnectorType, CreateProviderConnectionInput, CreateProviderResourceInput,
  DataIntegrationProvider, ProviderCapabilities, ProviderConnection,
  ProviderConnectorDefinition, ProviderConnectorSpec, ProviderHealth,
  ProviderJob, ProviderResource, ProviderWorkspace,
} from "@/providers/data-integration";

type AirbyteCredentials = { clientId?: string; clientSecret?: string; apiToken?: string };
type FetchLike = typeof fetch;
type Json = Record<string, unknown>;
type TokenResponse = { access_token?: string; expires_in?: number };
type ListResponse = { data?: Json[]; workspaceId?: string; name?: string };

export class AirbyteApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code); this.name = "AirbyteApiError";
  }
}
const capabilities: ProviderCapabilities = {
  connectorCatalog: true, connectorSpecifications: true, createSource: true,
  createDestination: true, createConnection: true, updateConnection: true,
  pauseConnection: true, deleteConnection: true, triggerSync: true, getJob: true,
};
const asString = (value: unknown, fallback = "") => typeof value === "string" ? value : fallback;
const statusOf = (value: unknown): ProviderJob["status"] => {
  const status = asString(value).toLowerCase();
  if (["pending", "running", "succeeded", "failed", "cancelled"].includes(status)) return status as ProviderJob["status"];
  if (status === "incomplete") return "failed";
  return "unknown";
};
const connectionStatus = (value: unknown): ProviderConnection["status"] => {
  const status = asString(value).toLowerCase();
  return ["active", "inactive", "deprecated"].includes(status) ? status as ProviderConnection["status"] : "unknown";
};

export class AirbyteProvider implements DataIntegrationProvider {
  readonly name = "airbyte" as const;
  readonly mode: "CLOUD" | "SELF_MANAGED";
  private token?: { value: string; expiresAt: number };

  constructor(
    private readonly workspaceId: string,
    private readonly credentials: AirbyteCredentials,
    private readonly baseUrl = "https://api.airbyte.com/v1",
    private readonly fetcher: FetchLike = fetch,
    mode: "CLOUD" | "SELF_MANAGED" = "CLOUD",
  ) {
    if (!workspaceId.trim()) throw new Error("AIRBYTE_WORKSPACE_ID_REQUIRED");
    this.mode = mode;
    if (mode === "CLOUD" && (!credentials.clientId || !credentials.clientSecret)) throw new Error("AIRBYTE_CREDENTIALS_NOT_CONFIGURED");
    if (mode === "SELF_MANAGED" && !credentials.apiToken && (!credentials.clientId || !credentials.clientSecret)) throw new Error("AIRBYTE_CREDENTIALS_NOT_CONFIGURED");
  }

  getCapabilities(): ProviderCapabilities { return { ...capabilities }; }

  private async accessToken(forceRefresh = false): Promise<string> {
    if (this.mode === "SELF_MANAGED" && this.credentials.apiToken) return this.credentials.apiToken;
    if (!this.credentials.clientId || !this.credentials.clientSecret) throw new Error("AIRBYTE_CREDENTIALS_NOT_CONFIGURED");
    if (!forceRefresh && this.token && this.token.expiresAt > Date.now() + 30_000) return this.token.value;
    const response = await this.fetcher(`${this.baseUrl}/applications/token`, {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ client_id: this.credentials.clientId, client_secret: this.credentials.clientSecret, "grant-type": "client_credentials" }),
      cache: "no-store",
    });
    if (!response.ok) throw new AirbyteApiError(response.status, "AIRBYTE_AUTH_FAILED");
    const data = await response.json() as TokenResponse;
    if (!data.access_token) throw new Error("AIRBYTE_TOKEN_MISSING");
    this.token = { value: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 180) * 1000 };
    return this.token.value;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const send = async (token: string) => this.fetcher(`${this.baseUrl}${path}`, {
      ...init, cache: "no-store",
      headers: { accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}), ...(init.headers ?? {}), authorization: `Bearer ${token}` },
    });
    let response = await send(await this.accessToken());
    if (response.status === 401 && !this.credentials.apiToken) response = await send(await this.accessToken(true));
    if (!response.ok) throw new AirbyteApiError(response.status, `AIRBYTE_HTTP_${response.status}`);
    if (response.status === 204) return undefined as T;
    return await response.json() as T;
  }

  async testConnection(): Promise<ProviderHealth> {
    if (this.mode === "SELF_MANAGED") {
      await this.request<ListResponse>("/sources?limit=1");
      return { healthy: true, provider: "airbyte", workspaceId: this.workspaceId, workspaceName: "Self-managed Airbyte", checkedAt: new Date().toISOString() };
    }
    const workspace = await this.request<ProviderWorkspace>(`/workspaces/${encodeURIComponent(this.workspaceId)}`);
    return { healthy: true, provider: "airbyte", workspaceId: workspace.id ?? this.workspaceId, workspaceName: workspace.name, checkedAt: new Date().toISOString() };
  }

  private async definitions(type: ConnectorType): Promise<ProviderConnectorDefinition[]> {
    const plural = type === "source" ? "sources" : "destinations";
    const all: ProviderConnectorDefinition[] = [];
    for (let offset = 0; offset < 5_000; offset += 100) {
      const result = await this.request<ListResponse>(`/workspaces/${encodeURIComponent(this.workspaceId)}/definitions/${plural}?limit=100&offset=${offset}`);
      const page = (result.data ?? []).flatMap(item => {
        const id = asString(item.id ?? item.definitionId ?? item.sourceDefinitionId ?? item.destinationDefinitionId);
        const name = asString(item.name);
        return id && name ? [{ id, name, connectorType: type, documentationUrl: asString(item.documentationUrl) || undefined, dockerRepository: asString(item.dockerRepository) || undefined, dockerImageTag: asString(item.dockerImageTag) || undefined }] : [];
      });
      all.push(...page);
      if ((result.data ?? []).length < 100) break;
    }
    return all;
  }
  listSourceDefinitions() { return this.definitions("source"); }
  listDestinationDefinitions() { return this.definitions("destination"); }

  async getConnectorSpecification(type: ConnectorType, definitionId: string): Promise<ProviderConnectorSpec> {
    const data = await this.request<Json>("/connector_specs", { method: "POST", body: JSON.stringify({ workspaceId: this.workspaceId, definitionId, configuration: {} }) });
    const spec = (data.connectionSpecification ?? data.spec) as Record<string, unknown> | undefined;
    if (!spec) throw new Error("AIRBYTE_CONNECTOR_SPEC_UNAVAILABLE");
    return { definitionId, connectorType: type, connectionSpecification: spec, documentationUrl: asString(data.documentationUrl) || undefined };
  }

  private async createResource(type: ConnectorType, input: CreateProviderResourceInput): Promise<ProviderResource> {
    const plural = type === "source" ? "sources" : "destinations";
    const result = await this.request<Json>(`/${plural}`, { method: "POST", body: JSON.stringify({ name: input.name, workspaceId: this.workspaceId, definitionId: input.definitionId, configuration: input.configuration }) });
    const id = asString(result[type === "source" ? "sourceId" : "destinationId"]);
    if (!id) throw new Error("AIRBYTE_RESOURCE_ID_MISSING");
    return { id, name: input.name, connectorDefinitionId: input.definitionId, connectorType: type, raw: result };
  }
  createSource(input: CreateProviderResourceInput) { return this.createResource("source", input); }
  createDestination(input: CreateProviderResourceInput) { return this.createResource("destination", input); }

  async deleteResource(type: ConnectorType, resourceId: string): Promise<void> {
    const path = type === "source" ? "sources" : "destinations";
    await this.request<void>(`/${path}/${encodeURIComponent(resourceId)}`, { method: "DELETE" });
  }

  async testResource(type: ConnectorType, resourceId: string): Promise<{ ok: boolean; message?: string }> {
    const path = type === "source" ? "sources" : "destinations";
    const result = await this.request<Json>(`/${path}/check_connection`, { method: "POST", body: JSON.stringify({ [type === "source" ? "sourceId" : "destinationId"]: resourceId }) });
    const status = asString(result.status).toLowerCase();
    return { ok: status === "succeeded" || status === "success", message: asString(result.message) || undefined };
  }

  async listConnections(): Promise<ProviderConnection[]> {
    const all: ProviderConnection[] = [];
    for (let offset = 0; offset < 5_000; offset += 100) {
      const result = await this.request<ListResponse>(`/connections?workspaceIds=${encodeURIComponent(this.workspaceId)}&limit=100&offset=${offset}`);
      const page = (result.data ?? []).map(item => ({
        id: asString(item.connectionId ?? item.connection_id),
        name: asString(item.name),
        sourceId: asString(item.sourceId),
        destinationId: asString(item.destinationId),
        status: connectionStatus(item.status),
        schedule: item.schedule as Json | undefined,
        raw: item,
      })).filter(item => item.id);
      all.push(...page);
      if ((result.data ?? []).length < 100) break;
    }
    return all;
  }

  async createConnection(input: CreateProviderConnectionInput): Promise<ProviderConnection> {
    const result = await this.request<Json>("/connections", { method: "POST", body: JSON.stringify({ name: input.name, sourceId: input.sourceId, destinationId: input.destinationId, ...(input.schedule ? { schedule: input.schedule } : {}), ...(input.configurations ? { configurations: input.configurations } : {}), status: "active" }) });
    const id = asString(result.connectionId);
    if (!id) throw new Error("AIRBYTE_CONNECTION_ID_MISSING");
    return { id, name: input.name, sourceId: input.sourceId, destinationId: input.destinationId, status: connectionStatus(result.status), raw: result };
  }

  async updateConnection(connectionId: string, input: Partial<CreateProviderConnectionInput> & { status?: "active" | "inactive" }): Promise<ProviderConnection> {
    const result = await this.request<Json>(`/connections/${encodeURIComponent(connectionId)}`, { method: "PATCH", body: JSON.stringify(input) });
    return { id: asString(result.connectionId, connectionId), name: asString(result.name), sourceId: asString(result.sourceId), destinationId: asString(result.destinationId), status: connectionStatus(result.status), schedule: result.schedule as Json | undefined, raw: result };
  }
  async deleteConnection(connectionId: string) { await this.request<void>(`/connections/${encodeURIComponent(connectionId)}`, { method: "DELETE" }); }

  async triggerSync(connectionId: string): Promise<ProviderJob> {
    const result = await this.request<Json>("/jobs", { method: "POST", body: JSON.stringify({ connectionId, jobType: "sync" }) });
    const job = result.job as Json | undefined;
    const id = asString(job?.id ?? result.jobId);
    if (!id) throw new Error("AIRBYTE_JOB_ID_MISSING");
    return { id, connectionId, status: statusOf(job?.status ?? result.status), jobType: "sync", raw: result };
  }
  async getJob(jobId: string): Promise<ProviderJob> {
    const result = await this.request<Json>(`/jobs/${encodeURIComponent(jobId)}`);
    const job = (result.job ?? result) as Json;
    return { id: asString(job.jobId ?? job.id, jobId), connectionId: asString(job.connectionId), status: statusOf(job.status), jobType: asString(job.jobType) || undefined, startedAt: typeof job.startedAt === "number" ? new Date(job.startedAt * 1000).toISOString() : undefined, finishedAt: typeof job.updatedAt === "number" ? new Date(job.updatedAt * 1000).toISOString() : undefined, error: asString(job.failureReason) || undefined, raw: job };
  }
}

/** Self-managed Airbyte public API adapter. Use an API token and a trusted HTTPS URL. */
export class SelfHostedAirbyteProvider extends AirbyteProvider {
  constructor(workspaceId: string, credentials: { clientId: string; clientSecret: string }, baseUrl: string, fetcher: FetchLike = fetch) {
    const normalized = baseUrl.replace(/\/+$/, "");
    if (!/^https:\/\//i.test(normalized) && !/^http:\/\/localhost(?::\d+)?$/i.test(normalized)) throw new Error("SELF_HOSTED_AIRBYTE_REQUIRES_HTTPS");
    super(workspaceId, credentials, `${normalized}/api/public/v1`, fetcher, "SELF_MANAGED");
  }
}
