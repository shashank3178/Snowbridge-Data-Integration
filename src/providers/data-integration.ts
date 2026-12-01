export type ProviderConnection={id:string;name:string;status:string;provider:string};
export interface DataIntegrationProvider {
 readonly name:string;
 testConnection(input:Record<string,unknown>):Promise<{ok:boolean;message?:string}>;
 listSources():Promise<Array<{id:string;name:string}>>;
 listDestinations():Promise<Array<{id:string;name:string}>>;
 createConnection(input:Record<string,unknown>):Promise<ProviderConnection>;
 getConnection(id:string):Promise<ProviderConnection>;
 syncConnection(id:string):Promise<{jobId:string}>;
}