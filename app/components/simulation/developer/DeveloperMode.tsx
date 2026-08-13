"use client";

import { useState } from "react";
import type { DeveloperSnapshot } from "../../../../src/client/types";
import type { ScenarioPack } from "../../../../src/scenario/types";

export function DeveloperMode({ snapshot, pack, onExport, onImport }: { snapshot: DeveloperSnapshot; pack: ScenarioPack; onExport: () => void; onImport: () => void }) {
  const [tab, setTab] = useState("events");
  const failures = [
    ...snapshot.validationFailures.map((failure) => ({ source: "campaign", failure })),
    ...snapshot.scenarioValidationFailures.map((failure) => ({ source: "scenario-pack", failure })),
  ];

  return (
    <main className="developer-mode">
      <header className="page-lead"><div><span className="eyebrow">DEVELOPER MODE</span><h1>Engine diagnostics</h1><p>Authoritative state inspection, capability disclosure, and migration-safe portability. Hidden GM contents are not exposed here.</p></div><div className="page-actions"><button className="secondary" onClick={onImport}>Import</button><button className="primary-button" onClick={onExport}>Export JSON</button></div></header>
      <section className="version-grid"><VersionCard label="Engine schema" value={String(snapshot.engineSchemaVersion)} detail="Current" /><VersionCard label="Scenario Pack" value={pack.version} detail={pack.id} /><VersionCard label="State version" value={String(snapshot.stateVersion)} detail={`${snapshot.actionReceipts.length} receipts`} /><VersionCard label="Migrations" value={String(snapshot.migrations.length)} detail="Registry initialized" /></section>
      <section className="developer-boundary"><strong>Hidden GM boundary</strong><p>{String(snapshot.hiddenStateBoundary.storage ?? "Server-side boundary unavailable")}</p><span>{snapshot.hiddenStateBoundary.includedInPlayerAPI === false ? "Not included in player API or export" : "Boundary could not be verified"}</span></section>
      <nav className="dev-tabs">{["events", "scheduled", "dependencies", "receipts", "migrations", "validation", "capabilities"].map((item) => <button key={item} className={tab === item ? "active" : ""} onClick={() => setTab(item)}>{humanize(item)} <span>{devCount(item, snapshot)}</span></button>)}</nav>
      <section className="developer-table panel">
        {tab === "events" ? <JsonTable rows={snapshot.eventLog.map((event) => ({ id: shortId(event.id), ts: event.ts, type: event.type, actor: event.actor, source: event.source, state: `${event.stateVersionBefore}→${event.stateVersionAfter}`, cause: event.causationId ? shortId(event.causationId) : "origin" }))} /> : null}
        {tab === "scheduled" ? <JsonTable rows={snapshot.scheduledEvents.map((item) => ({ id: shortId(item.id), dueAt: item.dueAt, rule: item.ruleId, status: item.status, cause: shortId(item.causeEventId), fingerprint: item.fingerprint }))} empty="No scheduled events" /> : null}
        {tab === "dependencies" ? <JsonTable rows={snapshot.dependencies.map((item) => ({ id: shortId(item.id), type: item.type, title: item.title, actor: item.requestedFrom, status: item.status, dueAt: item.dueAt ?? "none" }))} empty="No asynchronous dependencies" /> : null}
        {tab === "receipts" ? <JsonTable rows={snapshot.actionReceipts.map((item) => ({ key: item.idempotencyKey, action: item.actionId, fingerprint: item.requestFingerprint, event: shortId(item.eventId), version: item.stateVersionAfter }))} empty="No consequential-action receipts" /> : null}
        {tab === "migrations" ? <JsonTable rows={snapshot.migrations.map((item) => ({ id: item.id, from: item.fromVersion, to: item.toVersion, appliedAt: item.appliedAt }))} empty="No migrations applied; registry is initialized at schema 1" /> : null}
        {tab === "validation" ? <JsonTable rows={failures} empty="No campaign or Scenario Pack validation failures" /> : null}
        {tab === "capabilities" ? <CapabilityGrid capabilities={snapshot.capabilities} /> : null}
      </section>
      <section className="architecture-map"><span className="eyebrow">LOGICAL ARCHITECTURE</span><div>{["UI shell", "Scenario registry", "Application service", "Kernel", "Domain services", "Rules", "AI orchestrator", "Adapters", "Schemas", "Migrations", "Tests"].map((item, index) => <span key={item}><small>{String(index + 1).padStart(2, "0")}</small>{item}</span>)}</div></section>
    </main>
  );
}

function CapabilityGrid({ capabilities }: { capabilities: DeveloperSnapshot["capabilities"] }) {
  return <div className="capability-grid">{Object.entries(capabilities).map(([key, value]) => <article key={key} data-level={value.level}><span className="status-dot" /><div><strong>{humanize(key)} · {humanize(value.level)}</strong><p>{value.adapter}</p><small>{value.status}</small>{value.limitation ? <small>{String(value.limitation)}</small> : null}</div></article>)}</div>;
}

function JsonTable({ rows, empty = "No records" }: { rows: Array<Record<string, unknown>>; empty?: string }) {
  if (!rows.length) return <div className="empty-state"><span>○</span><strong>{empty}</strong><p>This registry remains available and will populate when the causal workflow creates records.</p></div>;
  const columns = Object.keys(rows[0]);
  return <div className="json-table"><div className="table-head">{columns.map((column) => <span key={column}>{humanize(column)}</span>)}</div>{rows.map((row, index) => <div key={index}>{columns.map((column) => <span key={column}>{String(row[column] ?? "")}</span>)}</div>)}</div>;
}

function VersionCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <article><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function devCount(tab: string, snapshot: DeveloperSnapshot) {
  return ({ events: snapshot.eventLog.length, scheduled: snapshot.scheduledEvents.length, dependencies: snapshot.dependencies.length, receipts: snapshot.actionReceipts.length, migrations: snapshot.migrations.length, validation: snapshot.validationFailures.length + snapshot.scenarioValidationFailures.length, capabilities: Object.keys(snapshot.capabilities).length } as Record<string, number>)[tab] ?? 0;
}

function humanize(value: string) { return value.replaceAll("_", " ").replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function shortId(value: string) { return value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-5)}` : value; }
