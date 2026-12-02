import { ConnectorSetupForm } from "@/components/connector-setup-form";

type Props = { params: Promise<{ workspaceId: string; deploymentId: string; connectorType: string; definitionId: string }> };
export default async function ConnectorSetupPage({ params }: Props) {
  const { workspaceId, deploymentId, connectorType, definitionId } = await params;
  const type = connectorType === "sources" ? "sources" : "destinations";
  return <main className="mx-auto min-h-screen max-w-3xl px-6 py-12 text-slate-100">
    <p className="text-xs font-semibold uppercase tracking-widest text-cyan-300">Snowbridge · Airbyte connector</p>
    <h1 className="mt-3 text-3xl font-semibold">Configure {type === "sources" ? "source" : "destination"}</h1>
    <p className="mt-2 text-sm text-slate-400">The form is generated from the connector specification supplied by your Airbyte deployment.</p>
    <div className="mt-8"><ConnectorSetupForm workspaceId={workspaceId} deploymentId={deploymentId} connectorType={type} definitionId={definitionId} connectorName={definitionId}/></div>
  </main>;
}
