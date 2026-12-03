import { ProviderDeploymentSettings } from "@/components/provider-deployment-settings";

type Props = { params: Promise<{ workspaceId: string }> };
export default async function ProviderSettingsPage({ params }: Props) {
  const { workspaceId } = await params;
  return <main className="mx-auto min-h-screen max-w-4xl px-6 py-12 text-slate-100">
    <p className="text-xs font-semibold uppercase tracking-widest text-cyan-300">Workspace settings</p>
    <h1 className="mt-3 text-3xl font-semibold">Airbyte deployments</h1>
    <p className="mt-2 text-sm text-slate-400">Connect Snowbridge to a dedicated managed Airbyte Cloud workspace or your own Airbyte deployment.</p>
    <div className="mt-8"><ProviderDeploymentSettings workspaceId={workspaceId}/></div>
  </main>;
}
