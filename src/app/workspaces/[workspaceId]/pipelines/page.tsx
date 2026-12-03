import { PipelineWorkspace } from "@/components/pipeline-workspace";
type Props = { params: Promise<{ workspaceId: string }> };
export default async function PipelinesPage({ params }: Props) {
 const { workspaceId } = await params;
 return <main className="mx-auto min-h-screen max-w-5xl px-6 py-12 text-slate-100"><p className="text-xs font-semibold uppercase tracking-widest text-cyan-300">Workspace · Orchestration</p><h1 className="mt-3 text-3xl font-semibold">Pipelines</h1><p className="mt-2 text-sm text-slate-400">Create Airbyte connections, trigger syncs, and inspect run history.</p><div className="mt-8"><PipelineWorkspace workspaceId={workspaceId}/></div></main>;
}
