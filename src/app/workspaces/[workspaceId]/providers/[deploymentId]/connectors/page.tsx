import { ConnectorCatalog } from "@/components/connector-catalog";
type Props = { params: Promise<{ workspaceId: string; deploymentId: string }> };
export default async function ConnectorCatalogPage({ params }: Props) {
 const { workspaceId, deploymentId } = await params;
 return <main className="mx-auto min-h-screen max-w-5xl px-6 py-12 text-slate-100"><p className="text-xs font-semibold uppercase tracking-widest text-cyan-300">Workspace · Airbyte catalog</p><h1 className="mt-3 text-3xl font-semibold">Available connectors</h1><p className="mt-2 text-sm text-slate-400">Catalog entries are read directly from the selected Airbyte deployment.</p><div className="mt-8"><ConnectorCatalog workspaceId={workspaceId} deploymentId={deploymentId}/></div></main>;
}
