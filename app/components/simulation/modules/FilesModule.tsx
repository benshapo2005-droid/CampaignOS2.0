"use client";

import { useEffect, useRef, useState } from "react";
import type { StoredFileMetadata } from "../../../../src/adapters/persistence-types";
import { campaignFileDownloadUrl, deleteCampaignFile, listCampaignFiles, uploadCampaignFile } from "../../../../src/client/files-api";
import type { PlayerCampaignProjection, PreparedAction } from "../../../../src/client/types";
import type { ScenarioAction, ScenarioPack } from "../../../../src/scenario/types";

export function FilesModule({ campaign, pack, onStartPrepared }: { campaign: PlayerCampaignProjection; pack: ScenarioPack; onStartPrepared: (action: ScenarioAction, overrides?: Partial<PreparedAction>) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<StoredFileMetadata[]>([]);
  const [selected, setSelected] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const documentAction = pack.actions.find((action) => action.handler === "submitDocument") ?? pack.actions.find((action) => action.handler === "draftDocument");

  useEffect(() => {
    let active = true;
    void listCampaignFiles(campaign.campaignId).then((result) => { if (active) setFiles(result.files); }).catch((cause: unknown) => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [campaign.campaignId]);

  async function upload() {
    if (!selected) return;
    setBusy(true); setError(null);
    try {
      const result = await uploadCampaignFile(campaign.campaignId, selected);
      setFiles((current) => [result.file, ...current]);
      setSelected(null);
      if (input.current) input.current.value = "";
    } catch (cause) { setError(message(cause)); } finally { setBusy(false); }
  }

  async function remove(file: StoredFileMetadata) {
    if (!window.confirm(`Delete ${file.filename}? This removes the stored binary from this campaign.`)) return;
    setBusy(true); setError(null);
    try {
      await deleteCampaignFile(campaign.campaignId, file.id);
      setFiles((current) => current.filter((candidate) => candidate.id !== file.id));
    } catch (cause) { setError(message(cause)); } finally { setBusy(false); }
  }

  return <>
    <header className="page-lead"><div><span className="eyebrow">FILES AND RECORDS</span><h1>Documents and stored files</h1><p>Structured document records retain provenance. Uploaded bytes use campaign-owned R2 storage and authorized retrieval.</p></div>{documentAction ? <div className="page-actions"><button className="primary-button" onClick={() => onStartPrepared(documentAction)}>Prepare document</button></div> : null}</header>
    <section className="panel file-upload-panel"><div><span className="eyebrow">BINARY FILE LIFECYCLE</span><h2>Upload to this campaign</h2><p>Maximum 25 MiB. Selection remains reversible until Upload file is pressed.</p></div><div className="file-upload-controls"><input ref={input} type="file" onChange={(event) => setSelected(event.target.files?.[0] ?? null)} disabled={busy} /><button className="primary-button" onClick={() => void upload()} disabled={busy || !selected}>{busy ? "Working…" : "Upload file"}</button></div>{selected ? <small>Selected: {selected.name} · {formatBytes(selected.size)}</small> : null}{error ? <p className="error-copy" role="alert">{error}</p> : null}</section>
    <section className="panel file-table"><div className="table-head"><span>Name</span><span>Type</span><span>Status</span><span>Size</span><span>Actions</span></div>{files.length ? files.map((file) => <div key={file.id}><span className="file-name"><span>BIN</span><strong>{file.filename}</strong></span><span>{file.contentType}</span><span className={`status status-${file.status}`}>{file.status}</span><span>{formatBytes(file.sizeBytes)}</span><span className="file-actions"><a href={campaignFileDownloadUrl(campaign.campaignId, file.id)}>Download</a><button className="text-button" onClick={() => void remove(file)} disabled={busy}>Delete</button></span></div>) : <div className="empty-state"><span>○</span><strong>No uploaded files</strong><p>Files appear here only after durable metadata and R2 storage both succeed.</p></div>}</section>
    <section className="panel file-table"><div className="table-head"><span>Name</span><span>Kind</span><span>Status</span><span>Version</span><span>Provenance</span></div>{campaign.records.documents.map((document) => <div key={document.id}><span className="file-name"><span>DOC</span><strong>{document.title}</strong></span><span>{humanize(document.kind)}</span><span className={`status status-${document.status}`}>{humanize(document.status)}</span><span>v{document.version}</span><span>{document.provenance}</span></div>)}</section>
  </>;
}

function formatBytes(value: number) { if (value < 1024) return `${value} B`; if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`; return `${(value / (1024 * 1024)).toFixed(1)} MiB`; }
function humanize(value: string) { return value.replaceAll("_", " ").replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function message(cause: unknown) { return cause instanceof Error ? cause.message : "The file operation failed"; }
