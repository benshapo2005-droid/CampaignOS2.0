"use client";

import type { PlayerCampaignProjection, PreparedAction } from "../../../../src/client/types";

export function PreparationPanel({ prepared, campaign, saving, confirmOpen, onChange, onAssist, onDiscard, onConfirm, onBack, onCommit }: { prepared: PreparedAction; campaign: PlayerCampaignProjection | null; saving: boolean; confirmOpen: boolean; onChange: (patch: Record<string, string | boolean | string[]>) => void; onAssist: () => void; onDiscard: () => void; onConfirm: () => void; onBack: () => void; onCommit: () => void }) {
  const canCommit = prepared.actionId !== null;
  return (
    <div className="modal-backdrop" role="presentation">
      <section className="preparation-modal" role="dialog" aria-modal="true" aria-label={prepared.label}>
        <header><div><span className="eyebrow">{confirmOpen ? "EXPLICIT COMMITMENT" : "REVERSIBLE PREPARATION"}</span><h2>{prepared.label}</h2></div><button onClick={onDiscard} aria-label="Close preparation">×</button></header>
        <ActionArchitecture active={confirmOpen ? "commit" : "prepare"} />
        {confirmOpen ? (
          <div className="confirm-content"><div className="commit-warning"><strong>This action will enter the simulated world.</strong><p>It will create authoritative records, append one canonical event, advance state from v{campaign?.stateVersion ?? 0} to v{(campaign?.stateVersion ?? 0) + 1}, and enqueue causal consequences where required.</p></div><PreparedSummary prepared={prepared} /><div className="modal-actions"><button className="secondary" onClick={onBack}>Return to preparation</button><button className="commit-button" disabled={saving} onClick={onCommit}>{saving ? "Committing…" : "Commit to simulation"}</button></div></div>
        ) : (
          <>
            <div className="preparation-body">
              {prepared.kind === "message" ? <><label>To<input value={String(prepared.values.to ?? "")} onChange={(event) => onChange({ to: event.target.value })} /></label><label>Subject<input value={String(prepared.values.subject ?? "")} onChange={(event) => onChange({ subject: event.target.value })} /></label><label>Draft<textarea rows={9} value={String(prepared.values.body ?? "")} onChange={(event) => onChange({ body: event.target.value })} /></label></> : null}
              {prepared.kind === "document" ? <><label>Title<input value={String(prepared.values.title ?? "")} onChange={(event) => onChange({ title: event.target.value })} /></label><label>Reviewer<input value={String(prepared.values.reviewer ?? "")} onChange={(event) => onChange({ reviewer: event.target.value })} /></label><label>Working draft<textarea rows={11} value={String(prepared.values.body ?? "")} onChange={(event) => onChange({ body: event.target.value })} /></label></> : null}
              {prepared.kind === "task" ? <><label>Task title<input value={String(prepared.values.title ?? "")} onChange={(event) => onChange({ title: event.target.value })} /></label><label>Owner<input value={String(prepared.values.owner ?? campaign?.player.displayName ?? "")} onChange={(event) => onChange({ owner: event.target.value })} /></label><label>Due date<input type="datetime-local" value={String(prepared.values.dueAt ?? "")} onChange={(event) => onChange({ dueAt: event.target.value })} /></label><div className="scene-rule"><strong>Linked source</strong><p>{prepared.values.source ? `This work remains linked to ${shortId(String(prepared.values.source))}.` : "This self-created task will retain its action provenance."}</p></div></> : null}
              {prepared.kind === "calendar" ? <><label>Event title<input value={String(prepared.values.title ?? "")} onChange={(event) => onChange({ title: event.target.value })} /></label><label>Starts<input type="datetime-local" value={String(prepared.values.startAt ?? "")} onChange={(event) => onChange({ startAt: event.target.value })} /></label><label>Ends<input type="datetime-local" value={String(prepared.values.endAt ?? "")} onChange={(event) => onChange({ endAt: event.target.value })} /></label><label>Location<input value={String(prepared.values.location ?? "")} onChange={(event) => onChange({ location: event.target.value })} /></label><div className="scene-rule"><strong>Scheduling is not conducting</strong><p>This commit creates or changes the authoritative calendar record only. The event must be conducted through a separate committed action.</p></div></> : null}
              {prepared.kind === "dependency" ? <><label>Request type<select value={String(prepared.values.type ?? "information_request")} onChange={(event) => onChange({ type: event.target.value })}><option value="information_request">Information request</option><option value="delegated_work">Delegated work</option><option value="review">Review</option><option value="approval">Approval</option><option value="rsvp">RSVP</option><option value="callback">Callback</option><option value="external_decision">External decision</option></select></label><label>Request title<input value={String(prepared.values.title ?? "")} onChange={(event) => onChange({ title: event.target.value })} /></label><label>Requested from<input value={String(prepared.values.requestedFrom ?? "")} onChange={(event) => onChange({ requestedFrom: event.target.value })} /></label><label>Expected by<input type="datetime-local" value={String(prepared.values.dueAt ?? "")} onChange={(event) => onChange({ dueAt: event.target.value })} /></label><div className="scene-rule"><strong>External outcome boundary</strong><p>Committing creates a pending dependency. It does not approve, decide, or resolve the outside actor’s response.</p></div></> : null}
              {prepared.kind === "scene" ? <><label>Participant<input value={String(prepared.values.participant ?? "")} onChange={(event) => onChange({ participant: event.target.value })} /></label><label>Purpose<input value={String(prepared.values.purpose ?? "")} onChange={(event) => onChange({ purpose: event.target.value })} /></label><label>Location<input value={String(prepared.values.location ?? "")} onChange={(event) => onChange({ location: event.target.value })} /></label><div className="scene-rule"><strong>Live Scene boundary</strong><p>Starting the scene commits participants, purpose, place, and start time. No conversation outcome is pre-written.</p></div></> : null}
              {prepared.kind === "close_scene" ? <><label>Interaction summary<textarea rows={5} value={String(prepared.values.summary ?? "")} onChange={(event) => onChange({ summary: event.target.value })} placeholder="Optional; a structured summary will be generated if left blank" /></label><label>Follow-up task<input value={String(prepared.values.followUpTitle ?? "")} onChange={(event) => onChange({ followUpTitle: event.target.value })} /></label><label className="check-label"><input type="checkbox" checked={Boolean(prepared.values.createFollowUp)} onChange={(event) => onChange({ createFollowUp: event.target.checked })} />Create follow-up after closing</label></> : null}
              {prepared.kind === "open_action" ? <label>Player intent<textarea rows={8} value={String(prepared.values.intent ?? "")} onChange={(event) => onChange({ intent: event.target.value })} placeholder="Describe the action in your own words" /></label> : null}
              {!canCommit ? <div className="scene-rule"><strong>Preparation only</strong><p>This Scenario Pack does not declare a consequential commit action for this preparation. The engine will not guess or silently route it.</p></div> : null}
            </div>
            <footer className="preparation-footer"><div><button className="text-button" onClick={onAssist} disabled={saving || prepared.kind === "scene" || prepared.kind === "close_scene"}>Use Work Assistant</button><small>AI output remains a draft</small></div><div><button className="secondary" onClick={onDiscard}>{canCommit ? "Discard" : "Close draft"}</button><button className="primary-button" onClick={onConfirm} disabled={!canCommit || !preparedReady(prepared)}>Review commitment</button></div></footer>
          </>
        )}
      </section>
    </div>
  );
}

function ActionArchitecture({ active }: { active: "prepare" | "commit" }) {
  return <div className="action-architecture">{["Inspect", "Prepare", "Commit", "Propagate"].map((step, index) => <div key={step} className={(active === "prepare" && index <= 1) || (active === "commit" && index <= 2) ? "active" : ""}><span>{index + 1}</span><strong>{step}</strong>{index < 3 ? <i /> : null}</div>)}</div>;
}

function PreparedSummary({ prepared }: { prepared: PreparedAction }) {
  return <dl className="prepared-summary">{Object.entries(prepared.values).filter(([, value]) => value !== "" && value !== false).map(([key, value]) => <div key={key}><dt>{humanize(key)}</dt><dd>{Array.isArray(value) ? value.join(", ") : String(value)}</dd></div>)}</dl>;
}

function preparedReady(prepared: PreparedAction) {
  if (prepared.kind === "message") return Boolean(String(prepared.values.subject ?? "").trim() && String(prepared.values.body ?? "").trim());
  if (prepared.kind === "document") return Boolean(String(prepared.values.title ?? "").trim() && String(prepared.values.body ?? "").trim());
  if (prepared.kind === "task") return Boolean(String(prepared.values.title ?? "").trim() && String(prepared.values.owner ?? "").trim());
  if (prepared.kind === "calendar") return Boolean(String(prepared.values.title ?? "").trim() && String(prepared.values.startAt ?? "").trim() && String(prepared.values.endAt ?? "").trim());
  if (prepared.kind === "dependency") return Boolean(String(prepared.values.type ?? "").trim() && String(prepared.values.title ?? "").trim() && String(prepared.values.requestedFrom ?? "").trim());
  if (prepared.kind === "scene") return Boolean(String(prepared.values.participant ?? "").trim() && String(prepared.values.purpose ?? "").trim());
  if (prepared.kind === "open_action") return Boolean(String(prepared.values.intent ?? "").trim());
  return true;
}

function humanize(value: string) { return value.replaceAll("_", " ").replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function shortId(value: string) { return value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-5)}` : value; }
