"use client";

import { useCallback, useEffect, useState } from "react";

type Deployment = { id: string; name: string; mode: string; status: string; externalWorkspaceId: string; lastVerifiedAt?: string | null };
type Mode = "MANAGED_CLOUD" | "CLOUD" | "SELF_MANAGED";

export function ProviderDeploymentSettings({ workspaceId }: { workspaceId: string }) {
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [mode, setMode] = useState<Mode>("MANAGED_CLOUD");
  const [name, setName] = useState("Primary Airbyte");
  const [externalWorkspaceId, setExternalWorkspaceId] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const response = await fetch(`/api/workspaces/${workspaceId}/provider-deployments`);
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? "PROVIDER_LIST_FAILED");
    setDeployments(body.deployments);
  }, [workspaceId]);
  useEffect(() => { refresh().catch(e => setError(e.message)); }, [refresh]);

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    const payload = mode === "MANAGED_CLOUD" ? { name, mode }
      : mode === "CLOUD" ? { name, mode, externalWorkspaceId, clientId, clientSecret }
      : { name, mode, externalWorkspaceId: externalWorkspaceId || "default", baseUrl, clientId, clientSecret };
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/provider-deployments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.code ?? body.error ?? "PROVIDER_CREATE_FAILED");
      setClientSecret(""); setClientId(""); setExternalWorkspaceId(""); setBaseUrl("");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "PROVIDER_CREATE_FAILED"); }
    finally { setBusy(false); }
  }

  async function test(id: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/provider-deployments/${id}/test`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.code ?? body.error ?? "PROVIDER_TEST_FAILED");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "PROVIDER_TEST_FAILED"); }
    finally { setBusy(false); }
  }

  const field = "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-400";
  return <div className="space-y-8">
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
      <h2 className="text-lg font-semibold">Add an Airbyte deployment</h2>
      <p className="mt-1 text-sm text-slate-400">Managed Cloud provisions a dedicated workspace for this Snowbridge tenant.</p>
      <form onSubmit={create} className="mt-6 space-y-4">
        <div><label className="mb-2 block text-sm text-slate-300">Deployment name</label><input required minLength={2} maxLength={80} value={name} onChange={e => setName(e.target.value)} className={field}/></div>
        <div><label className="mb-2 block text-sm text-slate-300">Deployment type</label><select value={mode} onChange={e => setMode(e.target.value as Mode)} className={field}><option value="MANAGED_CLOUD">Snowbridge-managed Airbyte Cloud</option><option value="CLOUD">Customer-managed Airbyte Cloud</option><option value="SELF_MANAGED">Customer self-hosted Airbyte</option></select></div>
        {mode === "CLOUD" || mode === "SELF_MANAGED" ? <div><label className="mb-2 block text-sm text-slate-300">Airbyte workspace ID</label><input required={mode === "CLOUD"} value={externalWorkspaceId} onChange={e => setExternalWorkspaceId(e.target.value)} placeholder="Workspace UUID" className={field}/></div> : null}
        {mode === "SELF_MANAGED" ? <div><label className="mb-2 block text-sm text-slate-300">Airbyte HTTPS origin</label><input required type="url" value={baseUrl} onChange={e => setBaseUrl(e.target.value)} placeholder="https://airbyte.example.com" className={field}/><p className="mt-1 text-xs text-slate-500">The hostname must be in the platform operator allowlist.</p></div> : null}
        {mode !== "MANAGED_CLOUD" ? <><div><label className="mb-2 block text-sm text-slate-300">Airbyte application client ID</label><input required value={clientId} onChange={e => setClientId(e.target.value)} className={field}/></div><div><label className="mb-2 block text-sm text-slate-300">Airbyte application client secret</label><input required type="password" autoComplete="new-password" value={clientSecret} onChange={e => setClientSecret(e.target.value)} className={field}/></div></> : null}
        {error ? <p role="alert" className="text-sm text-rose-300">{error}</p> : null}
        <button disabled={busy} className="rounded-lg bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-50">{busy ? "Working…" : "Add deployment"}</button>
      </form>
    </section>
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
      <h2 className="text-lg font-semibold">Configured deployments</h2>
      <div className="mt-4 space-y-3">{deployments.length ? deployments.map(d => <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 p-4"><div><div className="font-medium">{d.name}</div><div className="mt-1 text-xs text-slate-500">{d.mode} · {d.externalWorkspaceId} · {d.status}</div><a className="mt-2 inline-block text-xs text-cyan-300 underline" href={`/workspaces/${workspaceId}/providers/${d.id}/connectors`}>Browse connectors</a></div><button disabled={busy} onClick={() => test(d.id)} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 disabled:opacity-50">Test health</button></div>) : <p className="text-sm text-slate-500">No deployments configured yet.</p>}</div>
    </section>
  </div>;
}
