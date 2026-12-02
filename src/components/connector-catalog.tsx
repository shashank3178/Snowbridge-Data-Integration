"use client";
import { useEffect, useState } from "react";
type Definition = { id: string; name: string; documentationUrl?: string };
export function ConnectorCatalog({ workspaceId, deploymentId }: { workspaceId: string; deploymentId: string }) {
 const [sources,setSources]=useState<Definition[]>([]);const [destinations,setDestinations]=useState<Definition[]>([]);const [error,setError]=useState("");const [loading,setLoading]=useState(true);
 useEffect(()=>{let cancelled=false;fetch(`/api/workspaces/${workspaceId}/provider-deployments/${deploymentId}/connectors`).then(async r=>{const b=await r.json();if(!r.ok)throw new Error(b.error??"CATALOG_UNAVAILABLE");return b;}).then(b=>{if(!cancelled){setSources(b.sources??[]);setDestinations(b.destinations??[]);}}).catch(e=>{if(!cancelled)setError(e instanceof Error?e.message:"CATALOG_UNAVAILABLE");}).finally(()=>{if(!cancelled)setLoading(false);});return()=>{cancelled=true;};},[workspaceId,deploymentId]);
 const section=(title:string,items:Definition[],type:string)=><section className="mt-8"><h2 className="text-xl font-semibold">{title}</h2><div className="mt-4 grid gap-3 sm:grid-cols-2">{items.map(item=><div key={item.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4"><div className="font-medium">{item.name}</div>{item.documentationUrl?<a className="mt-1 block text-xs text-cyan-300 underline" href={item.documentationUrl} target="_blank" rel="noreferrer">Connector documentation</a>:null}<a className="mt-4 inline-block rounded-lg bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950" href={`/workspaces/${workspaceId}/providers/${deploymentId}/connectors/${type}/${item.id}`}>Configure</a></div>)}</div>{items.length===0?<p className="mt-3 text-sm text-slate-500">No connectors returned.</p>:null}</section>;
 if(loading)return <p className="text-sm text-slate-400">Loading Airbyte connector catalog…</p>;
 if(error)return <p role="alert" className="text-sm text-rose-300">{error}</p>;
 return <>{section("Sources",sources,"sources")}{section("Destinations",destinations,"destinations")}</>;
}
