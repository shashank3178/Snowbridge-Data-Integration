"use client";

import { useEffect, useMemo, useState } from "react";
import type { ProviderConnectorSpec } from "@/providers/data-integration";

type Property = {
  title?: string;
  description?: string;
  type?: string | string[];
  enum?: unknown[];
  default?: unknown;
  airbyte_secret?: boolean;
  format?: string;
  items?: unknown;
};
type Spec = ProviderConnectorSpec & { connectionSpecification: { properties?: Record<string, Property>; required?: string[] } };

export function ConnectorSetupForm(props: {
  workspaceId: string;
  deploymentId: string;
  connectorType: "sources" | "destinations";
  definitionId: string;
  connectorName: string;
}) {
  const [spec, setSpec] = useState<Spec | null>(null);
  const [name, setName] = useState(props.connectorName);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [createdId, setCreatedId] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/workspaces/${props.workspaceId}/provider-deployments/${props.deploymentId}/connectors/${props.connectorType}/${props.definitionId}/spec`)
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "CONNECTOR_SPEC_UNAVAILABLE");
        return body.specification as Spec;
      })
      .then(result => {
        if (cancelled) return;
        setSpec(result);
        const defaults: Record<string, unknown> = {};
        for (const [key, property] of Object.entries(result.connectionSpecification.properties ?? {})) {
          if (property.default !== undefined) defaults[key] = property.default;
        }
        setValues(defaults);
      })
      .catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : "CONNECTOR_SPEC_UNAVAILABLE"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [props.workspaceId, props.deploymentId, props.connectorType, props.definitionId]);

  const properties = useMemo(() => Object.entries(spec?.connectionSpecification.properties ?? {}), [spec]);
  const required = spec?.connectionSpecification.required ?? [];
  const setValue = (key: string, value: unknown) => setValues(current => ({ ...current, [key]: value }));

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const configuration: Record<string, unknown> = { ...values };
      for (const [key, property] of Object.entries(spec?.connectionSpecification.properties ?? {})) {
        const type = Array.isArray(property.type) ? property.type[0] : property.type;
        if ((type === "object" || type === "array") && typeof configuration[key] === "string") {
          try { configuration[key] = JSON.parse(configuration[key] as string); }
          catch { throw new Error(`INVALID_JSON_CONFIGURATION:${key}`); }
        }
      }
      const response = await fetch(`/api/workspaces/${props.workspaceId}/connections`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name,
          providerDeploymentId: props.deploymentId,
          connectorType: props.connectorType === "sources" ? "SOURCE" : "DESTINATION",
          connectorDefinitionId: props.definitionId,
          configuration,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.code ?? body.error ?? "CONNECTION_CREATE_FAILED");
      setCreatedId(body.connection.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "CONNECTION_CREATE_FAILED");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="rounded-xl border border-slate-800 p-6 text-sm text-slate-400">Loading connector specification…</div>;
  if (!spec) return <div className="rounded-xl border border-rose-900 bg-rose-950/20 p-5 text-sm text-rose-300">Could not load this connector&apos;s configuration schema. {error}</div>;
  if (createdId) return <div className="rounded-xl border border-emerald-900 bg-emerald-950/20 p-6"><h2 className="font-semibold text-emerald-300">Connection created</h2><p className="mt-2 text-sm text-slate-300">Snowbridge saved the tenant-scoped resource reference.</p><p className="mt-3 break-all font-mono text-xs text-slate-400">{createdId}</p></div>;

  return <form onSubmit={submit} className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
    <div><label className="mb-2 block text-sm text-slate-300">Connection name</label><input required value={name} onChange={e => setName(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-cyan-400"/></div>
    {properties.map(([key, property]) => {
      const value = values[key];
      const label = property.title ?? key.replaceAll("_", " ");
      const isRequired = required.includes(key);
      const common = "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-cyan-400";
      if (property.enum?.length) return <div key={key}><label className="mb-2 block text-sm text-slate-300">{label}{isRequired ? " *" : ""}</label><select required={isRequired} value={String(value ?? "")} onChange={e => setValue(key, e.target.value)} className={common}><option value="">Select…</option>{property.enum.map(option => <option key={String(option)} value={String(option)}>{String(option)}</option>)}</select></div>;
      const type = Array.isArray(property.type) ? property.type[0] : property.type;
      if (type === "boolean") return <label key={key} className="flex items-center gap-3 text-sm text-slate-300"><input type="checkbox" checked={Boolean(value)} onChange={e => setValue(key, e.target.checked)} />{label}</label>;
      if (type === "object" || type === "array") return <div key={key}><label className="mb-2 block text-sm text-slate-300">{label}{isRequired ? " *" : ""} (JSON)</label><textarea required={isRequired} rows={4} value={typeof value === "string" ? value : JSON.stringify(value ?? (type === "array" ? [] : {}), null, 2)} onChange={e => setValue(key, e.target.value)} className={common}/></div>;
      return <div key={key}><label className="mb-2 block text-sm capitalize text-slate-300">{label}{isRequired ? " *" : ""}</label><input required={isRequired} type={property.airbyte_secret ? "password" : type === "integer" || type === "number" ? "number" : "text"} value={value === undefined ? "" : String(value)} onChange={e => setValue(key, e.target.value === "" ? undefined : type === "integer" ? Number.parseInt(e.target.value, 10) : type === "number" ? Number(e.target.value) : e.target.value)} className={common}/>{property.description ? <p className="mt-1 text-xs text-slate-500">{property.description}</p> : null}</div>;
    })}
    {error ? <p role="alert" className="text-sm text-rose-300">{error}</p> : null}
    <button disabled={saving} className="rounded-lg bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-50">{saving ? "Creating…" : "Create connection"}</button>
  </form>;
}
