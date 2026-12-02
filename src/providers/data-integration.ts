export type ProviderKind = "airbyte";
export type ProviderDeploymentMode = "CLOUD" | "SELF_MANAGED";
export type ConnectorType = "source" | "destination";

export type ProviderHealth = {
  healthy: boolean;
  provider: ProviderKind;
  workspaceId: string;
  workspaceName?: string;
  checkedAt: string;
  version?: string;
};

export type ProviderCapabilities = {
  connectorCatalog: boolean;
  connectorSpecifications: boolean;
  createSource: boolean;
  createDestination: boolean;
  createConnection: boolean;
  updateConnection: boolean;
  pauseConnection: boolean;
  deleteConnection: boolean;
  triggerSync: boolean;
  getJob: boolean;
};

export type ProviderConnectorDefinition = {
  id: string;
  name: string;
  connectorType: ConnectorType;
  documentationUrl?: string;
  dockerRepository?: string;
  dockerImageTag?: string;
};

export type ProviderConnectorSpec = {
  definitionId: string;
  connectorType: ConnectorType;
  documentationUrl?: string;
  connectionSpecification: Record<string, unknown>;
};

export type ProviderWorkspace = { id: string; name: string };
export type ProviderResource = {
  id: string;
  name: string;
  connectorDefinitionId?: string;
  connectorType: ConnectorType;
  status?: string;
  raw?: Record<string, unknown>;
};
export type ProviderConnection = {
  id: string;
  name: string;
  sourceId: string;
  destinationId: string;
  status: "active" | "inactive" | "deprecated" | "unknown";
  schedule?: Record<string, unknown>;
  raw?: Record<string, unknown>;
};
export type ProviderJob = {
  id: string;
  connectionId: string;
  status: "pending" | "running" | "succeeded" | "failed" | "cancelled" | "unknown";
  jobType?: string;
  startedAt?: string;
  finishedAt?: string;
  recordsRead?: number;
  recordsWritten?: number;
  error?: string;
  raw?: Record<string, unknown>;
};

export type CreateProviderResourceInput = {
  name: string;
  definitionId: string;
  configuration: Record<string, unknown>;
};
export type CreateProviderConnectionInput = {
  name: string;
  sourceId: string;
  destinationId: string;
  schedule?: Record<string, unknown>;
  configurations?: Record<string, unknown>;
};

export interface DataIntegrationProvider {
  readonly name: ProviderKind;
  readonly mode: ProviderDeploymentMode;
  testConnection(): Promise<ProviderHealth>;
  getCapabilities(): ProviderCapabilities;
  listSourceDefinitions(): Promise<ProviderConnectorDefinition[]>;
  listDestinationDefinitions(): Promise<ProviderConnectorDefinition[]>;
  getConnectorSpecification(type: ConnectorType, definitionId: string): Promise<ProviderConnectorSpec>;
  createSource(input: CreateProviderResourceInput): Promise<ProviderResource>;
  createDestination(input: CreateProviderResourceInput): Promise<ProviderResource>;
  testResource(type: ConnectorType, resourceId: string): Promise<{ ok: boolean; message?: string }>;
  deleteResource(type: ConnectorType, resourceId: string): Promise<void>;
  listConnections(): Promise<ProviderConnection[]>;
  createConnection(input: CreateProviderConnectionInput): Promise<ProviderConnection>;
  updateConnection(connectionId: string, input: Partial<CreateProviderConnectionInput> & { status?: "active" | "inactive" }): Promise<ProviderConnection>;
  deleteConnection(connectionId: string): Promise<void>;
  triggerSync(connectionId: string): Promise<ProviderJob>;
  getJob(jobId: string): Promise<ProviderJob>;
}
