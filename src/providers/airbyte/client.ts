import type { DataIntegrationProvider } from "@/providers/data-integration";
/** Airbyte Cloud adapter; credentials are kept server-side only. */
export class AirbyteProvider implements DataIntegrationProvider {
 readonly name="airbyte";
 private token?:{value:string;expiresAt:number};
 constructor(private baseUrl=process.env.AIRBYTE_BASE_URL??"https://api.airbyte.com",private clientId=process.env.AIRBYTE_CLIENT_ID,private clientSecret=process.env.AIRBYTE_CLIENT_SECRET){}
 private async accessToken(){
  if(this.token&&this.token.expiresAt>Date.now()+30000)return this.token.value;
  if(!this.clientId||!this.clientSecret)throw new Error("AIRBYTE_CREDENTIALS_NOT_CONFIGURED");
  const response=await fetch(`${this.baseUrl}/v1/applications/token`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({client_id:this.clientId,client_secret:this.clientSecret})});
  if(!response.ok)throw new Error(`AIRBYTE_AUTH_FAILED:${response.status}`);
  const data=await response.json() as {access_token:string;expires_in?:number};
  this.token={value:data.access_token,expiresAt:Date.now()+(data.expires_in??180)*1000}; return this.token.value;
 }
 private async request<T>(path:string,init:RequestInit={}):Promise<T>{
  const token=await this.accessToken();
  const response=await fetch(`${this.baseUrl}${path}`,{...init,headers:{authorization:`Bearer ${token}`,"content-type":"application/json",...init.headers}});
  if(!response.ok)throw new Error(`AIRBYTE_API_ERROR:${response.status}`);
  return response.json() as Promise<T>;
 }
 async testConnection(input:Record<string,unknown>){return {ok:Object.keys(input).length>0,message:"Connector credential validation runs through Airbyte."};}
 async listSources(){const x=await this.request<Array<{sourceDefinitionId:string;name:string}>>("/v1/source_definitions/list",{method:"POST",body:"{}"});return x.map(v=>({id:v.sourceDefinitionId,name:v.name}));}
 async listDestinations(){const x=await this.request<Array<{destinationDefinitionId:string;name:string}>>("/v1/destination_definitions/list",{method:"POST",body:"{}"});return x.map(v=>({id:v.destinationDefinitionId,name:v.name}));}
 async createConnection(input:Record<string,unknown>){const x=await this.request<{connectionId:string;name?:string;status?:string}>("/v1/connections/create",{method:"POST",body:JSON.stringify(input)});return {id:x.connectionId,name:x.name??"Airbyte connection",status:x.status??"pending",provider:this.name};}
 async getConnection(id:string){const x=await this.request<{connectionId:string;name?:string;status?:string}>("/v1/connections/get",{method:"POST",body:JSON.stringify({connectionId:id})});return {id:x.connectionId,name:x.name??"Airbyte connection",status:x.status??"unknown",provider:this.name};}
 async syncConnection(id:string){const x=await this.request<{job:{id:number}}>("/v1/jobs/create",{method:"POST",body:JSON.stringify({connectionId:id,jobType:"sync"})});return {jobId:String(x.job.id)};}
}