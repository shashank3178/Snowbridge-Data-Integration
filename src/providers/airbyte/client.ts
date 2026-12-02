import type {
  DataIntegrationProvider,
  ProviderConnectorDefinition,
  ProviderWorkspace,
} from "@/providers/data-integration";

type AirbyteCredentials = { clientId: string; clientSecret: string };
type FetchLike = typeof fetch;

type TokenResponse = { access_token: string; expires_in?: number };
type DefinitionResponse = {
  data?: Array<{
    sourceDefinitionId?: string;
    destinationDefinitionId?: string;
    definitionId?: string;
    name?: string;
    documentationUrl?: string;
  }>;
};

export class AirbyteApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = "AirbyteApiError";
  }
}

/** Airbyte Cloud adapter. Credentials are supplied per workspace deployment. */
export class AirbyteProvider implements DataIntegrationProvider {
  readonly name = "airbyte";
  private token?: { value: string; expiresAt: number };

  constructor(
    private readonly workspaceId: string,
    private readonly credentials: AirbyteCredentials,
    private readonly baseUrl = "https://api.airbyte.com/v1",
    private readonly fetcher: FetchLike = fetch,
  ) {
    if (!workspaceId.trim()) throw new Error("AIRBYTE_WORKSPACE_ID_REQUIRED");
    if (!credentials.clientId || !credentials.clientSecret) {
      throw new Error("AIRBYTE_CREDENTIALS_NOT_CONFIGURED");
    }
  }

  private async accessToken(forceRefresh = false): Promise<string> {
    if (!forceRefresh && this.token && this.token.expiresAt > Date.now() + 30_000) {
      return this.token.value;
    }

    const response = await this.fetcher(`${this.baseUrl}/applications/token`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        client_id: this.credentials.clientId,
        client_secret: this.credentials.clientSecret,
        grant_type: "client_credentials",
      }),
      cache: "no-store",
    });

    if (!response.ok) throw new AirbyteApiError(response.status, "AIRBYTE_AUTH_FAILED");
    const data = (await response.json()) as TokenResponse;
    if (!data.access_token) throw new Error("AIRBYTE_TOKEN_MISSING");
    this.token = {
      value: data.access_token,
      expiresAt: Date.now() + (data.expires_in ?? 180) * 1000,
    };
    return this.token.value;
  }

  private async request<T>(path: string): Promise<T> {
    let token = await this.accessToken();
    let response = await this.fetcher(`${this.baseUrl}${path}`, {
      method: "GET",
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      cache: "no-store",
    });

    // Airbyte tokens are short-lived. Refresh once on 401, never loop.
    if (response.status === 401) {
      token = await this.accessToken(true);
      response = await this.fetcher(`${this.baseUrl}${path}`, {
        method: "GET",
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        cache: "no-store",
      });
    }

    if (!response.ok) throw new AirbyteApiError(response.status, "AIRBYTE_API_REQUEST_FAILED");
    return (await response.json()) as T;
  }

  async testConnection(): Promise<ProviderWorkspace> {
    const workspace = await this.request<{ workspaceId?: string; name?: string }>(
      `/workspaces/${encodeURIComponent(this.workspaceId)}`,
    );
    return {
      id: workspace.workspaceId ?? this.workspaceId,
      name: workspace.name ?? "Airbyte workspace",
    };
  }

  private async listDefinitions(kind: "sources" | "destinations"): Promise<ProviderConnectorDefinition[]> {
    const response = await this.request<DefinitionResponse>(
      `/workspaces/${encodeURIComponent(this.workspaceId)}/definitions/${kind}`,
    );
    return (response.data ?? []).flatMap((definition) => {
      const id =
        definition.definitionId ??
        definition.sourceDefinitionId ??
        definition.destinationDefinitionId;
      if (!id || !definition.name) return [];
      return [{
        id,
        name: definition.name,
        ...(definition.documentationUrl ? { documentationUrl: definition.documentationUrl } : {}),
      }];
    });
  }

  listSourceDefinitions(): Promise<ProviderConnectorDefinition[]> {
    return this.listDefinitions("sources");
  }

  listDestinationDefinitions(): Promise<ProviderConnectorDefinition[]> {
    return this.listDefinitions("destinations");
  }
}
