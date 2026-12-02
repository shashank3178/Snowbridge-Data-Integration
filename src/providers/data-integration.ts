export type ProviderConnectorDefinition = {
  id: string;
  name: string;
  documentationUrl?: string;
};

export type ProviderWorkspace = {
  id: string;
  name: string;
};

export interface DataIntegrationProvider {
  readonly name: string;
  testConnection(): Promise<ProviderWorkspace>;
  listSourceDefinitions(): Promise<ProviderConnectorDefinition[]>;
  listDestinationDefinitions(): Promise<ProviderConnectorDefinition[]>;
}
