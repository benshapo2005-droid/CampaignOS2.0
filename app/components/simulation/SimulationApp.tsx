"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AIProposal, AIRole } from "../../../src/ai/types";
import type { CampaignSummary, Capabilities, DeveloperSnapshot, PlayerCampaignProjection, PreparedAction } from "../../../src/client/types";
import { useSimulationController } from "../../../src/client/useSimulationController";
import {
  creationScenarioPacks,
  findScenarioPack,
  scenarioPackKey,
  type ClientScenarioPack,
} from "../../../src/client/scenario-catalog";
import { ENGINE_SCHEMA_VERSION } from "../../../src/kernel/types";
import { isRegisteredModuleRenderer, type ModuleRendererId } from "../../../src/registries/modules";
import { getPreparationDescriptor } from "../../../src/registries/preparation";
import { getActionDeclaration } from "../../../src/registries/actions";
import type { ScenarioAction, ScenarioModule, ScenarioPack } from "../../../src/scenario/types";
import { DeveloperMode } from "./developer/DeveloperMode";
import { LiveScene } from "./scenes/LiveScene";
import { PreparationPanel } from "./preparation/PreparationPanel";
import { FilesModule } from "./modules/FilesModule";

type Screen = "start" | "wizard" | "library" | "settings" | "developer" | "campaign";

type WizardState = {
  packId: string;
  roleId: string;
  displayName: string;
  pronouns: string;
  startAt: string;
  realism: "strict" | "balanced" | "cinematic";
  directorMode: "quiet" | "active" | "intense";
  worldAutonomy: "reactive" | "contextual" | "active";
  timeGranularity: "scene" | "workday" | "week" | "transition";
  location: string;
  briefing: string;
};

function defaultWizard(scenarioPacks: ClientScenarioPack[]): WizardState {
  return {
    packId: scenarioPacks[0]?.id ?? "",
    roleId: scenarioPacks[0]?.roles[0]?.id ?? "",
    displayName: "",
    pronouns: "",
    startAt: "",
    realism: "strict",
    directorMode: "active",
    worldAutonomy: "contextual",
    timeGranularity: "workday",
    location: "",
    briefing: "",
  };
}

const WIZARD_STEPS = ["Scenario", "Role", "Identity", "World settings", "Initial conditions", "Review"];

export function SimulationApp({
  initialDisplayName,
  scenarioPacks,
}: {
  initialDisplayName: string;
  scenarioPacks: ClientScenarioPack[];
}) {
  const controller = useSimulationController();
  const { campaigns, campaign, capabilities, developerSnapshot, loading, saving, notice, status, refreshIndex, clearNotice } = controller;
  const creationPacks = useMemo(() => creationScenarioPacks(scenarioPacks), [scenarioPacks]);
  const [screen, setScreen] = useState<Screen>("start");
  const [activeModuleId, setActiveModuleId] = useState("home");
  const [wizardStep, setWizardStep] = useState(0);
  const [wizard, setWizard] = useState<WizardState>(() => ({
    ...defaultWizard(creationPacks),
    displayName: initialDisplayName,
  }));
  const [prepared, setPrepared] = useState<PreparedAction | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [openActionText, setOpenActionText] = useState("");
  const [openActionProposal, setOpenActionProposal] = useState<AIProposal | null>(null);
  const [directorProposal, setDirectorProposal] = useState<AIProposal | null>(null);
  const [directorTask, setDirectorTask] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileDirectorOpen, setMobileDirectorOpen] = useState(false);
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const importInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshIndex();
      const storedDensity = window.localStorage.getItem("simulation-os-density");
      if (storedDensity === "compact" || storedDensity === "comfortable") setDensity(storedDensity);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [refreshIndex]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => clearNotice(), 3500);
    return () => window.clearTimeout(timeout);
  }, [notice, clearNotice]);

  const activePack = useMemo(
    () => campaign
      ? findScenarioPack(scenarioPacks, campaign.scenarioPackId, campaign.scenarioPackVersion)
      : findScenarioPack(scenarioPacks, wizard.packId),
    [campaign, scenarioPacks, wizard.packId],
  );
  const activeModule = campaign?.navigation.find((module) => module.id === activeModuleId) ?? campaign?.navigation[0];

  async function loadCampaign(campaignId: string) {
    const opened = await controller.openCampaign(campaignId);
    if (!opened) return;
    setActiveModuleId(opened.navigation[0]?.id ?? "home");
    setScreen("campaign");
  }

  async function createFromWizard() {
    const created = await controller.createSimulation({
      ...wizard,
      startAt: wizard.startAt ? new Date(wizard.startAt).toISOString() : undefined,
      settings: {
        realism: wizard.realism,
        directorMode: wizard.directorMode,
        worldAutonomy: wizard.worldAutonomy,
        timeGranularity: wizard.timeGranularity,
      },
    });
    if (!created) return;
    setActiveModuleId(created.navigation[0]?.id ?? "home");
    setScreen("campaign");
  }

  function beginWizard(packId?: string) {
    const pack = findScenarioPack(creationPacks, packId ?? creationPacks[0]!.id);
    setWizard({
      ...defaultWizard(creationPacks),
      packId: pack.id,
      roleId: pack.roles[0]?.id ?? "",
      displayName: initialDisplayName,
      startAt: toLocalDateTime(pack.seed.clock?.ts),
    });
    setWizardStep(packId ? 1 : 0);
    setScreen("wizard");
  }

  function updateWizard(patch: Partial<WizardState>) {
    setWizard((current) => ({ ...current, ...patch }));
  }

  function choosePack(packId: string) {
    const pack = findScenarioPack(creationPacks, packId);
    updateWizard({
      packId,
      roleId: pack.roles[0]?.id ?? "",
      startAt: toLocalDateTime(pack.seed.clock?.ts),
    });
  }

  function startPrepared(action: ScenarioAction, overrides: Partial<PreparedAction> = {}) {
    const resolved = getPreparationDescriptor(activePack, action.id);
    setPrepared({
      sourceActionId: action.id,
      actionId: resolved.commitActionId,
      label: resolved.label,
      kind: preparationKindForPanel(resolved.kind),
      idempotencyKey: `act-${crypto.randomUUID()}`,
      values: defaultPreparedValues(preparationKindForPanel(resolved.kind), campaign),
      ...overrides,
    });
    setConfirmOpen(false);
  }

  async function commitPrepared() {
    if (!campaign || !prepared || !prepared.actionId) return;
    const result = await controller.commit({
      campaignId: campaign.campaignId,
      actionId: prepared.actionId,
      expectedVersion: campaign.stateVersion,
      idempotencyKey: prepared.idempotencyKey,
      confirmed: true,
      payload: normalizedPreparedPayload(prepared),
    });
    if (result) {
      setPrepared(null);
      setConfirmOpen(false);
    }
  }

  async function commitSceneTurn(playerText: string) {
    if (!campaign || !playerText.trim()) return;
    await controller.commit({
      campaignId: campaign.campaignId,
      actionId: "core.scene_turn",
      expectedVersion: campaign.stateVersion,
      idempotencyKey: `scene-turn-${crypto.randomUUID()}`,
      payload: { playerText },
    });
  }

  function prepareSceneClose() {
    if (!campaign?.activeScene) return;
    setPrepared({
      sourceActionId: "core.close_scene",
      actionId: "core.close_scene",
      label: "Close live scene",
      kind: "close_scene",
      idempotencyKey: `scene-close-${crypto.randomUUID()}`,
      values: {
        summary: "",
        followUpTitle: `Follow up after ${campaign.activeScene.purpose}`,
        createFollowUp: true,
      },
    });
  }

  async function advanceTime(minutes: number) {
    await controller.advanceTime(minutes);
  }

  async function askAI(role: AIRole, task: string, context: Record<string, unknown> = {}) {
    return controller.requestAI(role, task, context);
  }

  async function interpretOpenAction() {
    if (!openActionText.trim()) return;
    const proposal = await askAI("openActionInterpreter", openActionText);
    if (proposal) setOpenActionProposal(proposal);
  }

  async function askDirector() {
    const task = directorTask.trim() || "Review recent committed activity and unresolved dependencies.";
    const proposal = await askAI("director", task);
    if (proposal) {
      setDirectorProposal(proposal);
      setDirectorTask("");
    }
  }

  async function assistPreparedDraft() {
    if (!prepared) return;
    const task = String(prepared.values.body || prepared.values.title || prepared.values.intent || prepared.label);
    const proposal = await askAI("workAssistant", task);
    if (proposal) {
      setPrepared((current) =>
        current
          ? {
              ...current,
              values: {
                ...current.values,
                title: String(proposal.output.title ?? current.values.title ?? ""),
                body: String(proposal.output.body ?? current.values.body ?? ""),
                intent: String(proposal.output.interpretation ?? current.values.intent ?? ""),
              },
            }
          : current,
      );
    }
  }

  async function exportActiveCampaign() {
    if (!campaign) return;
    const serialized = await controller.exportSerialized();
    if (serialized) {
      const blob = new Blob([serialized], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${slugify(campaign.title)}.simulation-os.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      controller.announce("Campaign export downloaded without hidden GM state");
    }
  }

  async function importCampaignFile(file: File) {
    try {
      const imported = await controller.importSerialized(await file.text());
      if (!imported) return;
      setActiveModuleId(imported.navigation[0]?.id ?? "home");
      setScreen("campaign");
    } finally {
      if (importInput.current) importInput.current.value = "";
    }
  }

  function returnToStart() {
    controller.closeCampaign();
    setPrepared(null);
    setScreen("start");
    void controller.refreshIndex();
  }

  async function openDeveloperMode(campaignId: string) {
    const opened = await controller.openDeveloperMode(campaignId);
    if (!opened) return;
    setActiveModuleId(opened.campaign.navigation[0]?.id ?? "home");
    setScreen("developer");
  }

  return (
    <div className={`app-root density-${density}`}>
      {status.kind === "recoverable_error" || status.kind === "conflict" ? (
        <div className="global-alert" role="alert">
          <span><strong>{status.kind === "conflict" ? "Preparation preserved" : humanize(status.code)}</strong> · {status.message}</span>
          {status.kind === "recoverable_error" && status.retry === "bootstrap" ? <button onClick={() => void controller.refreshIndex()}>Retry opening Simulation OS</button> : null}
          {status.kind === "recoverable_error" && status.retry === "campaign" && campaign ? <button onClick={() => void loadCampaign(campaign.campaignId)}>Retry campaign</button> : null}
          {status.kind === "recoverable_error" && !["bootstrap", "campaign"].includes(status.retry) ? <button onClick={controller.clearStatus}>Dismiss</button> : null}
          {status.kind === "conflict" ? <button onClick={controller.clearStatus}>Review draft</button> : null}
        </div>
      ) : null}
      {notice ? <div className="toast" role="status">{notice}</div> : null}
      {loading && !campaign ? <LoadingScreen message={status.kind === "loading" ? status.message : undefined} /> : null}

      {!loading && screen === "start" ? (
        <StartScreen
          campaigns={campaigns}
          scenarioPacks={scenarioPacks}
          creationPackCount={creationPacks.length}
          onContinue={(id) => void loadCampaign(id)}
          onNew={() => beginWizard()}
          onLibrary={() => setScreen("library")}
          onSettings={() => setScreen("settings")}
          onDeveloper={() => setScreen("developer")}
          onImport={() => importInput.current?.click()}
        />
      ) : null}

      {!loading && screen === "wizard" ? (
        <Wizard
          step={wizardStep}
          value={wizard}
          scenarioPacks={creationPacks}
          onChange={updateWizard}
          onChoosePack={choosePack}
          onStep={setWizardStep}
          onBack={() => (wizardStep ? setWizardStep(wizardStep - 1) : setScreen("start"))}
          onNext={() => (wizardStep < WIZARD_STEPS.length - 1 ? setWizardStep(wizardStep + 1) : void createFromWizard())}
          saving={saving}
        />
      ) : null}

      {!loading && screen === "library" ? (
        <ScenarioLibrary scenarioPacks={creationPacks} onBack={() => setScreen("start")} onChoose={beginWizard} />
      ) : null}

      {!loading && screen === "settings" ? (
        <SettingsScreen
          density={density}
          onDensity={(value) => {
            setDensity(value);
            window.localStorage.setItem("simulation-os-density", value);
          }}
          onBack={() => setScreen("start")}
        />
      ) : null}

      {!loading && screen === "developer" && !campaign ? (
        <DeveloperWelcome
          campaigns={campaigns}
          capabilities={capabilities}
          scenarioPackCount={scenarioPacks.length}
          onBack={() => setScreen("start")}
          onOpen={(id) => void openDeveloperMode(id)}
          onImport={() => importInput.current?.click()}
        />
      ) : null}

      {campaign && (screen === "campaign" || screen === "developer") ? (
        <SimulationShell
          campaign={campaign}
          pack={activePack}
          activeModule={activeModule}
          screen={screen}
          developerSnapshot={developerSnapshot}
          mobileNavOpen={mobileNavOpen}
          mobileDirectorOpen={mobileDirectorOpen}
          directorProposal={directorProposal}
          directorTask={directorTask}
          openActionText={openActionText}
          openActionProposal={openActionProposal}
          saving={saving}
          prepared={prepared}
          onModule={(id) => {
            setActiveModuleId(id);
            setScreen("campaign");
            setMobileNavOpen(false);
          }}
          onStart={returnToStart}
          onDeveloper={() => {
            if (screen === "developer") setScreen("campaign");
            else void openDeveloperMode(campaign.campaignId);
          }}
          onMobileNav={() => setMobileNavOpen((value) => !value)}
          onMobileDirector={() => setMobileDirectorOpen((value) => !value)}
          onCloseMobileDirector={() => setMobileDirectorOpen(false)}
          onDirectorTask={setDirectorTask}
          onAskDirector={() => void askDirector()}
          onOpenActionText={setOpenActionText}
          onInterpretOpenAction={() => void interpretOpenAction()}
          onUseOpenAction={(actionId) => {
            const action = activePack.actions.find((candidate) => candidate.id === actionId);
            if (action) startPrepared(action);
          }}
          onStartPrepared={startPrepared}
          onAdvance={(minutes) => void advanceTime(minutes)}
          onExport={() => void exportActiveCampaign()}
          onImport={() => importInput.current?.click()}
          onSceneTurn={(text) => void commitSceneTurn(text)}
          onPrepareSceneClose={prepareSceneClose}
        />
      ) : null}

      {prepared ? (
        <PreparationPanel
          prepared={prepared}
          campaign={campaign}
          saving={saving}
          confirmOpen={confirmOpen}
          onChange={(values) => setPrepared((current) => (current ? { ...current, values: { ...current.values, ...values } } : null))}
          onAssist={() => void assistPreparedDraft()}
          onDiscard={() => {
            setPrepared(null);
            setConfirmOpen(false);
          }}
          onConfirm={() => setConfirmOpen(true)}
          onBack={() => setConfirmOpen(false)}
          onCommit={() => void commitPrepared()}
        />
      ) : null}

      <input
        ref={importInput}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importCampaignFile(file);
        }}
      />
    </div>
  );
}

function LoadingScreen({ message = "Opening the operating environment" }: { message?: string }) {
  return (
    <main className="loading-screen">
      <BrandMark />
      <div className="loading-line" />
      <p>{message}…</p>
    </main>
  );
}

function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand ${compact ? "brand-compact" : ""}`}>
      <div className="brand-glyph" aria-hidden="true"><span /><span /><span /></div>
      <div><strong>Simulation OS</strong>{compact ? null : <small>Persistent worlds, serious agency</small>}</div>
    </div>
  );
}

function StartScreen({
  campaigns,
  scenarioPacks,
  creationPackCount,
  onContinue,
  onNew,
  onLibrary,
  onSettings,
  onDeveloper,
  onImport,
}: {
  campaigns: CampaignSummary[];
  scenarioPacks: ClientScenarioPack[];
  creationPackCount: number;
  onContinue: (id: string) => void;
  onNew: () => void;
  onLibrary: () => void;
  onSettings: () => void;
  onDeveloper: () => void;
  onImport: () => void;
}) {
  const latest = campaigns[0];
  return (
    <main className="start-screen">
      <section className="start-hero">
        <BrandMark />
        <div className="eyebrow">OPERATING ENVIRONMENT</div>
        <h1>Enter a world that keeps moving.</h1>
        <p>
          Build a role, work through real procedures, and live with consequences that persist beyond a single scene.
        </p>
      </section>
      <section className="start-actions" aria-label="Simulation actions">
        <button className="start-card primary" disabled={!latest} onClick={() => latest && onContinue(latest.id)}>
          <span className="card-kicker">RESUME</span>
          <strong>Continue Simulation</strong>
          <small>{latest ? `${latest.title} · state ${latest.stateVersion}` : "No saved simulations yet"}</small>
        </button>
        <button className="start-card" onClick={onNew}>
          <span className="card-kicker">CREATE</span><strong>New Simulation</strong><small>Choose a world, role, and starting conditions</small>
        </button>
        <button className="start-card" onClick={onLibrary}>
          <span className="card-kicker">EXPLORE</span><strong>Scenario Library</strong><small>{creationPackCount} installed Scenario Packs</small>
        </button>
        <button className="start-card" onClick={onSettings}>
          <span className="card-kicker">PREFERENCES</span><strong>Settings</strong><small>Display density and interface behavior</small>
        </button>
      </section>
      {campaigns.length ? (
        <section className="recent-campaigns">
          <div className="section-heading"><div><span className="eyebrow">SAVED CAMPAIGNS</span><h2>Continue another world</h2></div><button className="text-button" onClick={onImport}>Import JSON</button></div>
          <div className="campaign-list">
            {campaigns.slice(0, 4).map((item) => (
              <button key={item.id} onClick={() => onContinue(item.id)}>
                <span><strong>{item.title}</strong><small>{findScenarioPack(scenarioPacks, item.scenarioPackId, item.scenarioPackVersion).name}</small></span>
                <span className="campaign-version">v{item.stateVersion}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
      <section className="developer-entry">
        <div><span className="status-dot" /><span><strong>Developer Mode</strong><small>Engine state, event history, queues, receipts, migrations, and capability limits</small></span></div>
        <button onClick={onDeveloper}>Open diagnostics</button>
      </section>
    </main>
  );
}

function Wizard({
  step,
  value,
  scenarioPacks,
  onChange,
  onChoosePack,
  onStep,
  onBack,
  onNext,
  saving,
}: {
  step: number;
  value: WizardState;
  scenarioPacks: ClientScenarioPack[];
  onChange: (patch: Partial<WizardState>) => void;
  onChoosePack: (id: string) => void;
  onStep: (step: number) => void;
  onBack: () => void;
  onNext: () => void;
  saving: boolean;
}) {
  const pack = findScenarioPack(scenarioPacks, value.packId);
  const role = pack.roles.find((candidate) => candidate.id === value.roleId) ?? pack.roles[0];
  const canContinue =
    step === 0 ? Boolean(value.packId) : step === 1 ? Boolean(value.roleId) : step === 2 ? Boolean(value.displayName.trim()) : true;
  return (
    <main className="wizard-screen">
      <header className="simple-header"><BrandMark compact /><button onClick={() => onStep(0)}>New Simulation</button></header>
      <div className="wizard-layout">
        <aside className="wizard-progress">
          <span className="eyebrow">CONFIGURATION</span>
          <h1>Build the starting world</h1>
          <ol>{WIZARD_STEPS.map((label, index) => <li key={label} className={index === step ? "active" : index < step ? "done" : ""}><span>{index < step ? "✓" : index + 1}</span>{label}</li>)}</ol>
        </aside>
        <section className="wizard-card">
          <div className="wizard-card-header"><span>Step {step + 1} of {WIZARD_STEPS.length}</span><strong>{WIZARD_STEPS[step]}</strong></div>
          {step === 0 ? (
            <div className="pack-grid">
              {scenarioPacks.map((candidate) => (
                <button key={scenarioPackKey(candidate)} className={candidate.id === value.packId ? "selected" : ""} onClick={() => onChoosePack(candidate.id)}>
                  <ScenarioMonogram pack={candidate} /><span><strong>{candidate.name}</strong><small>{familyLabel(candidate.family)}</small><p>{packDescription(candidate)}</p></span>
                </button>
              ))}
            </div>
          ) : null}
          {step === 1 ? (
            <div className="form-section"><label>Role<select value={value.roleId} onChange={(event) => onChange({ roleId: event.target.value })}>{pack.roles.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.title}</option>)}</select></label><div className="context-box"><span className="eyebrow">AUTHORITY TAGS</span><div className="tag-row">{(role.authorityTags ?? ["Scenario-defined authority"]).map((tag) => <span key={tag}>{humanize(tag)}</span>)}</div><p>Authority remains pack-defined and is validated before consequential actions.</p></div></div>
          ) : null}
          {step === 2 ? (
            <div className="form-section two-column"><label>Player name<input value={value.displayName} onChange={(event) => onChange({ displayName: event.target.value })} autoFocus /></label><label>Pronouns, optional<input value={value.pronouns} onChange={(event) => onChange({ pronouns: event.target.value })} placeholder="e.g. they/them" /></label><div className="context-box full"><span className="eyebrow">ROLE IDENTITY</span><p>You control this person’s words, actions, and decisions. The AI never writes player dialogue or chooses consequential actions.</p></div></div>
          ) : null}
          {step === 3 ? (
            <div className="form-section three-column"><Choice label="Realism" value={value.realism} options={["strict", "balanced", "cinematic"]} onChange={(realism) => onChange({ realism: realism as WizardState["realism"] })} /><Choice label="AI Director" value={value.directorMode} options={["quiet", "active", "intense"]} onChange={(directorMode) => onChange({ directorMode: directorMode as WizardState["directorMode"] })} /><Choice label="World autonomy" value={value.worldAutonomy} options={["reactive", "contextual", "active"]} onChange={(worldAutonomy) => onChange({ worldAutonomy: worldAutonomy as WizardState["worldAutonomy"] })} /><Choice label="Time scale" value={value.timeGranularity} options={["scene", "workday", "week", "transition"]} onChange={(timeGranularity) => onChange({ timeGranularity: timeGranularity as WizardState["timeGranularity"] })} /></div>
          ) : null}
          {step === 4 ? (
            <div className="form-section"><label>Start period<input type="datetime-local" value={value.startAt} onChange={(event) => onChange({ startAt: event.target.value })} /></label><label>Starting location<input value={value.location} onChange={(event) => onChange({ location: event.target.value })} placeholder="Use Scenario Pack default" /></label><label>Additional initial condition<textarea value={value.briefing} onChange={(event) => onChange({ briefing: event.target.value })} placeholder="Optional player-visible starting brief" rows={5} /></label></div>
          ) : null}
          {step === 5 ? (
            <div className="review-grid"><ReviewRow label="Scenario" value={pack.name} /><ReviewRow label="Role" value={role.title} /><ReviewRow label="Identity" value={value.displayName} /><ReviewRow label="Start" value={value.startAt ? formatDate(new Date(value.startAt).toISOString()) : "Pack default"} /><ReviewRow label="World" value={`${humanize(value.realism)} realism, ${humanize(value.worldAutonomy)} autonomy`} /><ReviewRow label="Director" value={humanize(value.directorMode)} /><div className="authority-note"><strong>Creation commitment</strong><p>This creates versioned authoritative state in durable storage. You can export the campaign at any time.</p></div></div>
          ) : null}
          <footer className="wizard-footer"><button className="secondary" onClick={onBack}>Back</button><button className="primary-button" onClick={onNext} disabled={!canContinue || saving}>{step === WIZARD_STEPS.length - 1 ? (saving ? "Creating…" : "Create Simulation") : "Continue"}</button></footer>
        </section>
      </div>
    </main>
  );
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return <fieldset className="choice-group"><legend>{label}</legend>{options.map((option) => <label key={option} className={value === option ? "selected" : ""}><input type="radio" name={label} checked={value === option} onChange={() => onChange(option)} /><strong>{humanize(option)}</strong><small>{choiceHelp(label, option)}</small></label>)}</fieldset>;
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}

function ScenarioLibrary({ scenarioPacks, onBack, onChoose }: { scenarioPacks: ClientScenarioPack[]; onBack: () => void; onChoose: (id: string) => void }) {
  return (
    <main className="library-screen"><header className="simple-header"><BrandMark compact /><button onClick={onBack}>Back to start</button></header><section className="library-intro"><span className="eyebrow">SCENARIO LIBRARY</span><h1>One engine, different worlds.</h1><p>Each pack supplies terminology, roles, modules, actions, authority, and seed conditions. The kernel remains unchanged.</p></section><section className="library-grid">{scenarioPacks.map((pack) => <article key={scenarioPackKey(pack)}><ScenarioMonogram pack={pack} /><span className="pack-version">PACK {pack.version}</span><h2>{pack.name}</h2><p>{packDescription(pack)}</p><dl><div><dt>Family</dt><dd>{familyLabel(pack.family)}</dd></div><div><dt>Role</dt><dd>{pack.roles[0]?.title}</dd></div><div><dt>Modules</dt><dd>{pack.modules.length}</dd></div></dl><div className="module-preview">{pack.modules.slice(0, 6).map((module) => <span key={module.id}>{module.label}</span>)}</div><button className="primary-button" onClick={() => onChoose(pack.id)}>Start this scenario</button></article>)}</section></main>
  );
}

function SettingsScreen({ density, onDensity, onBack }: { density: "comfortable" | "compact"; onDensity: (value: "comfortable" | "compact") => void; onBack: () => void }) {
  return <main className="settings-screen"><header className="simple-header"><BrandMark compact /><button onClick={onBack}>Back to start</button></header><section className="settings-card"><span className="eyebrow">SETTINGS</span><h1>Interface preferences</h1><p>These preferences are device-local UI state. Campaign truth remains in durable server storage.</p><fieldset className="choice-group"><legend>Information density</legend>{(["comfortable", "compact"] as const).map((value) => <label key={value} className={density === value ? "selected" : ""}><input type="radio" checked={density === value} onChange={() => onDensity(value)} /><strong>{humanize(value)}</strong><small>{value === "compact" ? "More records on screen" : "More space between records"}</small></label>)}</fieldset><div className="settings-facts"><div><strong>Time</strong><span>Scenario-local authoritative clock</span></div><div><strong>Drafts</strong><span>Remain reversible until explicit commitment</span></div><div><strong>AI</strong><span>Proposal-only authority boundary</span></div></div></section></main>;
}

function SimulationShell(props: {
  campaign: PlayerCampaignProjection;
  pack: ScenarioPack;
  activeModule?: ScenarioModule;
  screen: Screen;
  developerSnapshot: DeveloperSnapshot | null;
  mobileNavOpen: boolean;
  mobileDirectorOpen: boolean;
  directorProposal: AIProposal | null;
  directorTask: string;
  openActionText: string;
  openActionProposal: AIProposal | null;
  saving: boolean;
  prepared: PreparedAction | null;
  onModule: (id: string) => void;
  onStart: () => void;
  onDeveloper: () => void;
  onMobileNav: () => void;
  onMobileDirector: () => void;
  onCloseMobileDirector: () => void;
  onDirectorTask: (value: string) => void;
  onAskDirector: () => void;
  onOpenActionText: (value: string) => void;
  onInterpretOpenAction: () => void;
  onUseOpenAction: (id: string) => void;
  onStartPrepared: (action: ScenarioAction, overrides?: Partial<PreparedAction>) => void;
  onAdvance: (minutes: number) => void;
  onExport: () => void;
  onImport: () => void;
  onSceneTurn: (text: string) => void;
  onPrepareSceneClose: () => void;
}) {
  const { campaign, pack } = props;
  return (
    <div className="simulation-shell">
      <aside className={`app-sidebar ${props.mobileNavOpen ? "mobile-open" : ""}`}>
        <div className="sidebar-top"><BrandMark compact /><button className="mobile-close" onClick={props.onMobileNav}>Close</button></div>
        <div className="role-card"><span>{initials(campaign.player.displayName)}</span><div><strong>{campaign.player.displayName}</strong><small>{campaign.player.roleTitle}</small><em>{campaign.player.organization}</em></div></div>
        <nav aria-label="Scenario navigation">{campaign.navigation.map((module) => <button key={module.id} className={props.screen === "campaign" && props.activeModule?.id === module.id ? "active" : ""} onClick={() => props.onModule(module.id)}><span className="nav-index">{String(campaign.navigation.indexOf(module) + 1).padStart(2, "0")}</span>{module.label}</button>)}</nav>
        <div className="sidebar-footer"><button className={props.screen === "developer" ? "active" : ""} onClick={props.onDeveloper}>Developer Mode</button><button onClick={props.onStart}>Campaigns</button></div>
      </aside>
      <div className="workspace">
        <header className="workspace-header"><button className="mobile-menu" onClick={props.onMobileNav} aria-label="Open navigation">Menu</button><div className="workspace-context"><span>{pack.name}</span><strong>{props.screen === "developer" ? "Developer Mode" : props.activeModule?.label ?? "Home"}</strong></div><div className="clock-block"><span>{formatDate(campaign.clock.ts)}</span><strong>{formatTime(campaign.clock.ts)}</strong><small>{campaign.clock.location}</small></div><div className="save-state"><span className={props.saving ? "saving" : ""} />{props.saving ? "Saving" : `Saved · v${campaign.stateVersion}`}</div><button className="mobile-director" onClick={props.onMobileDirector}>AI Director</button></header>
        {campaign.activeScene ? <SceneBanner campaign={campaign} onOpen={() => props.onModule(props.activeModule?.id ?? "home")} /> : null}
        {props.screen === "developer" ? (
          props.developerSnapshot
            ? <DeveloperMode snapshot={props.developerSnapshot} pack={pack} onExport={props.onExport} onImport={props.onImport} />
            : <main className="module-canvas"><LoadingScreen /></main>
        ) : (
          <main className="module-canvas">
            <OpenActionBar text={props.openActionText} proposal={props.openActionProposal} saving={props.saving} onText={props.onOpenActionText} onInterpret={props.onInterpretOpenAction} onUse={props.onUseOpenAction} />
            <ModuleRenderer module={props.activeModule} campaign={campaign} pack={pack} saving={props.saving} onStartPrepared={props.onStartPrepared} onAdvance={props.onAdvance} onSceneTurn={props.onSceneTurn} onPrepareSceneClose={props.onPrepareSceneClose} onAskDirector={props.onAskDirector} directorProposal={props.directorProposal} />
          </main>
        )}
      </div>
      <DirectorRail className={props.mobileDirectorOpen ? "mobile-open" : ""} campaign={campaign} proposal={props.directorProposal} task={props.directorTask} saving={props.saving} onTask={props.onDirectorTask} onAsk={props.onAskDirector} onClose={props.onCloseMobileDirector} />
    </div>
  );
}

function OpenActionBar({ text, proposal, saving, onText, onInterpret, onUse }: { text: string; proposal: AIProposal | null; saving: boolean; onText: (value: string) => void; onInterpret: () => void; onUse: (id: string) => void }) {
  const actionId = typeof proposal?.output.closestActionId === "string" ? proposal.output.closestActionId : null;
  return <section className="open-action"><div className="open-action-input"><span className="open-action-mark">⌘</span><input value={text} onChange={(event) => onText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") onInterpret(); }} placeholder="Open Action: describe what you want to inspect, prepare, commit, or do live…" /><button onClick={onInterpret} disabled={saving || !text.trim()}>Interpret</button></div>{proposal ? <div className="interpretation"><span className="proposal-badge">PROPOSAL ONLY</span><strong>{humanize(String(proposal.output.actionClass ?? "needs detail"))}</strong><p>{String(proposal.output.interpretation ?? "")}</p>{actionId ? <button onClick={() => onUse(actionId)}>Prepare closest action</button> : null}</div> : null}</section>;
}

function ModuleRenderer({ module, campaign, pack, saving, onStartPrepared, onAdvance, onSceneTurn, onPrepareSceneClose, onAskDirector, directorProposal }: { module?: ScenarioModule; campaign: PlayerCampaignProjection; pack: ScenarioPack; saving: boolean; onStartPrepared: (action: ScenarioAction, overrides?: Partial<PreparedAction>) => void; onAdvance: (minutes: number) => void; onSceneTurn: (text: string) => void; onPrepareSceneClose: () => void; onAskDirector: () => void; directorProposal: AIProposal | null }) {
  if (campaign.activeScene) return <LiveScene campaign={campaign} saving={saving} onTurn={onSceneTurn} onClose={onPrepareSceneClose} />;
  const rendererId: ModuleRendererId = module && isRegisteredModuleRenderer(module.renderer)
    ? module.renderer
    : "generic";
  return MODULE_COMPONENTS[rendererId]({
    module,
    campaign,
    pack,
    saving,
    onStartPrepared,
    onAdvance,
    onAskDirector,
    directorProposal,
  });
}

type ModuleComponentProps = {
  module?: ScenarioModule;
  campaign: PlayerCampaignProjection;
  pack: ScenarioPack;
  saving: boolean;
  onStartPrepared: (action: ScenarioAction, overrides?: Partial<PreparedAction>) => void;
  onAdvance: (minutes: number) => void;
  onAskDirector: () => void;
  directorProposal: AIProposal | null;
};

const MODULE_COMPONENTS: Record<ModuleRendererId, (props: ModuleComponentProps) => React.ReactNode> = {
  home: (props) => <HomeModule campaign={props.campaign} pack={props.pack} onStartPrepared={props.onStartPrepared} />,
  inbox: (props) => <InboxModule campaign={props.campaign} pack={props.pack} onStartPrepared={props.onStartPrepared} />,
  task_queue: (props) => <WorkModule campaign={props.campaign} pack={props.pack} onStartPrepared={props.onStartPrepared} />,
  matter_workspace: (props) => <MattersModule campaign={props.campaign} />,
  people: (props) => <PeopleModule campaign={props.campaign} pack={props.pack} onStartPrepared={props.onStartPrepared} />,
  calendar: (props) => <CalendarModule campaign={props.campaign} pack={props.pack} saving={props.saving} onAdvance={props.onAdvance} onStartPrepared={props.onStartPrepared} />,
  files: (props) => <FilesModule campaign={props.campaign} pack={props.pack} onStartPrepared={props.onStartPrepared} />,
  timeline: (props) => <TimelineModule campaign={props.campaign} />,
  director: (props) => <DirectorModule campaign={props.campaign} proposal={props.directorProposal} onAsk={props.onAskDirector} />,
  knowledge: (props) => <KnowledgeModule campaign={props.campaign} />,
  world: (props) => <WorldModule campaign={props.campaign} />,
  generic: (props) => <GenericModule campaign={props.campaign} module={props.module} />,
};

function PageLead({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description: string; actions?: React.ReactNode }) {
  return <header className="page-lead"><div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>{actions ? <div className="page-actions">{actions}</div> : null}</header>;
}

function HomeModule({ campaign, pack, onStartPrepared }: { campaign: PlayerCampaignProjection; pack: ScenarioPack; onStartPrepared: (action: ScenarioAction) => void }) {
  const next = campaign.records.calendar.filter((event) => event.status === "scheduled").sort((a, b) => a.startAt.localeCompare(b.startAt))[0];
  const pending = campaign.dependencySummaries.filter((item) => item.status === "pending");
  const requestDependency = getActionDeclaration(pack, "core.request_dependency");
  return <><PageLead eyebrow="CURRENT SITUATION" title={`Good ${dayPart(campaign.clock.ts)}, ${firstName(campaign.player.displayName)}.`} description="Your world is presented through records, commitments, and known changes, not omniscient status meters." actions={<>{pack.actions.slice(0, 2).map((action) => <button key={action.id} className="secondary" onClick={() => onStartPrepared(action)}>{action.label}</button>)}<button className="secondary" onClick={() => onStartPrepared(requestDependency)}>Request external work</button></>} /><section className="metric-strip"><div><span>Open work</span><strong>{campaign.records.tasks.filter((task) => task.status !== "completed").length}</strong><small>Assigned and self-created</small></div><div><span>Pending dependencies</span><strong>{pending.length}</strong><small>External resolution required</small></div><div><span>Next scheduled</span><strong>{next ? formatTime(next.startAt) : "None"}</strong><small>{next?.title ?? "No required daily event"}</small></div><div><span>State version</span><strong>{campaign.stateVersion}</strong><small>Last committed mutation</small></div></section><div className="content-grid"><section className="panel"><PanelHeader label="IMMEDIATE PRIORITIES" title="Work requiring attention" /><div className="record-list">{campaign.records.tasks.slice(0, 4).map((task) => <RecordRow key={task.id} eyebrow={task.status} title={task.title} meta={task.dueAt ? `Due ${formatRelative(task.dueAt, campaign.clock.ts)}` : "No deadline"} />)}</div></section><section className="panel"><PanelHeader label="SCHEDULE" title="Next on the calendar" />{next ? <div className="next-event"><time>{formatTime(next.startAt)}</time><div><strong>{next.title}</strong><span>{next.location}</span><small>Scheduled is not completed. Conduct the event separately.</small></div></div> : <EmptyState title="No upcoming event" body="Routine periods are valid. The engine does not manufacture a meeting quota." />}</section><section className="panel wide"><PanelHeader label="DEPENDENCIES" title="Waiting on other actors" /><div className="dependency-table"><div className="table-head"><span>Item</span><span>Requested from</span><span>Status</span><span>Due</span></div>{pending.length ? pending.map((item) => <div key={item.id}><strong>{item.title}</strong><span>{item.requestedFrom}</span><Status value={item.status} /><span>{item.dueAt ? formatRelative(item.dueAt, campaign.clock.ts) : "Unscheduled"}</span></div>) : <EmptyState title="Nothing is waiting" body="Requests, approvals, and callbacks appear here after a consequential action creates them." />}</div></section><section className="panel"><PanelHeader label="RECENT CHANGE" title="Canonical activity" /><div className="record-list">{campaign.timeline.slice(-3).reverse().map((event) => <RecordRow key={event.id} eyebrow={humanize(event.type)} title={eventSummary(event)} meta={`${formatDate(event.ts)} · state ${event.stateVersionAfter}`} />)}</div></section></div></>;
}

function InboxModule({ campaign, pack, onStartPrepared }: { campaign: PlayerCampaignProjection; pack: ScenarioPack; onStartPrepared: (action: ScenarioAction, overrides?: Partial<PreparedAction>) => void }) {
  const [selectedId, setSelectedId] = useState(campaign.records.messages[0]?.id ?? "");
  const selected = campaign.records.messages.find((message) => message.id === selectedId) ?? campaign.records.messages[0];
  const messageAction = actionForHandler(pack, "sendMessage");
  const taskAction = getActionDeclaration(pack, "core.create_task");
  return <><PageLead eyebrow="CORRESPONDENCE" title="Inbox" description="Received records remain immutable. Drafting and sending are separate actions." /><div className="split-workspace"><section className="panel record-column"><div className="list-toolbar"><strong>{campaign.records.messages.length} records</strong><span>{campaign.records.messages.filter((message) => message.direction === "received").length} received</span></div>{campaign.records.messages.slice().reverse().map((message) => <button key={message.id} className={`message-row ${message.id === selected?.id ? "selected" : ""}`} onClick={() => setSelectedId(message.id)}><span className={`direction ${message.direction}`} /> <span><strong>{message.subject}</strong><small>{message.direction === "received" ? message.from : `To ${message.to}`}</small><p>{message.body}</p></span><time>{formatTime(message.ts)}</time></button>)}</section><section className="panel detail-column">{selected ? <><div className="message-header"><span className="eyebrow">{selected.direction === "received" ? "IMMUTABLE RECEIVED RECORD" : "COMMITTED SENT RECORD"}</span><h2>{selected.subject}</h2><dl><div><dt>From</dt><dd>{selected.from}</dd></div><div><dt>To</dt><dd>{selected.to}</dd></div><div><dt>Time</dt><dd>{formatDate(selected.ts)} at {formatTime(selected.ts)}</dd></div></dl></div><div className="message-body">{selected.body}</div><div className="detail-actions">{messageAction ? <button className="primary-button" onClick={() => onStartPrepared(messageAction, { values: { to: selected.from, subject: `Re: ${selected.subject}`, body: "" } })}>Prepare reply</button> : null}<button className="secondary" onClick={() => onStartPrepared(taskAction, { values: { title: `Follow up: ${selected.subject}`, owner: campaign.player.displayName, source: selected.id, dueAt: "" } })}>Link to work</button></div></> : <EmptyState title="No correspondence" body="Messages appear as immutable received or committed sent records." />}</section></div></>;
}

function WorkModule({ campaign, pack, onStartPrepared }: { campaign: PlayerCampaignProjection; pack: ScenarioPack; onStartPrepared: (action: ScenarioAction, overrides?: Partial<PreparedAction>) => void }) {
  const taskAction = getActionDeclaration(pack, "core.create_task");
  return <><PageLead eyebrow="WORK QUEUE" title="Assigned and self-created work" description="Tasks preserve their source, owner, deadline, blocker, and linked records." actions={<button className="primary-button" onClick={() => onStartPrepared(taskAction)}>Create task</button>} /><section className="panel"><div className="task-board">{["open", "blocked", "completed"].map((status) => <div key={status}><PanelHeader label={humanize(status).toUpperCase()} title={`${campaign.records.tasks.filter((task) => task.status === status).length} items`} />{campaign.records.tasks.filter((task) => task.status === status).map((task) => <article key={task.id}><Status value={task.status} /><h3>{task.title}</h3><dl><div><dt>Owner</dt><dd>{task.owner}</dd></div><div><dt>Due</dt><dd>{task.dueAt ? formatRelative(task.dueAt, campaign.clock.ts) : "None"}</dd></div><div><dt>Source</dt><dd>{shortId(task.source)}</dd></div></dl>{task.blocker ? <p>{task.blocker}</p> : null}</article>)}</div>)}</div></section></>;
}

function MattersModule({ campaign }: { campaign: PlayerCampaignProjection }) {
  const [selected, setSelected] = useState(campaign.records.matters[0]?.id ?? "");
  const [tab, setTab] = useState<"overview" | "tasks" | "communications" | "documents" | "activity">("overview");
  const matter = campaign.records.matters.find((item) => item.id === selected) ?? campaign.records.matters[0];
  const linked = new Set(matter?.linkedIds ?? []);
  const rows = matter ? matterTabRows(campaign, matter.id, linked, tab) : [];
  return <><PageLead eyebrow="MATTERS / PROJECTS" title="Context-sensitive workspaces" description="Stable tools organize different kinds of work without imposing one domain’s procedure on every Scenario Pack." /><div className="matter-layout"><section className="matter-list">{campaign.records.matters.map((item) => <button key={item.id} className={item.id === matter?.id ? "selected" : ""} onClick={() => setSelected(item.id)}><Status value={item.status} /><strong>{item.title}</strong><small>{humanize(item.type)}</small></button>)}</section><section className="panel matter-detail">{matter ? <><span className="eyebrow">{humanize(matter.type).toUpperCase()}</span><h2>{matter.title}</h2><p>{matter.summary}</p><div className="matter-tabs" role="tablist">{(["overview", "tasks", "communications", "documents", "activity"] as const).map((item) => <button key={item} role="tab" aria-selected={tab === item} className={tab === item ? "active" : ""} onClick={() => setTab(item)}>{humanize(item)}</button>)}</div><div className="linked-records" role="tabpanel"><PanelHeader label={tab === "overview" ? "LINKED RECORDS" : humanize(tab).toUpperCase()} title={tab === "overview" ? "Evidence and work in context" : `${rows.length} relevant records`} />{rows.length ? rows.map((row) => <div key={row.id}><span>{row.type}</span><strong>{row.title}</strong><small>{row.meta}</small></div>) : <EmptyState title={`No linked ${tab}`} body="This view projects only records connected to the selected matter." />}</div></> : <EmptyState title="No active matter" body="Scenario Packs may create matters or projects through their seed state and action rules." />}</section></div></>;
}

function PeopleModule({ campaign, pack, onStartPrepared }: { campaign: PlayerCampaignProjection; pack: ScenarioPack; onStartPrepared: (action: ScenarioAction, overrides?: Partial<PreparedAction>) => void }) {
  const sceneAction = actionForHandler(pack, "startScene");
  return <><PageLead eyebrow="PEOPLE AND ORGANIZATIONS" title="Known actors" description="Dossiers show known records and interaction evidence. Hidden motives and relationship dimensions remain protected." /><section className="people-grid">{campaign.records.people.map((person) => <article key={person.id} className="panel person-card"><div className="avatar">{initials(person.name)}</div><Status value={person.lastInteractionAt ? "contacted" : "known"} /><h2>{person.name}</h2><p>{person.role}</p><small>{person.organization}</small><div className="evidence-block"><span className="eyebrow">RELATIONSHIP EVIDENCE</span>{person.relationshipEvidence.slice(-2).map((item) => <p key={item}>{item}</p>)}</div>{sceneAction ? <button className="primary-button" onClick={() => onStartPrepared(sceneAction, { values: { participant: person.name, purpose: "Direct conversation", location: campaign.clock.location } })}>Start live scene</button> : null}</article>)}</section></>;
}

function CalendarModule({ campaign, pack, saving, onAdvance, onStartPrepared }: { campaign: PlayerCampaignProjection; pack: ScenarioPack; saving: boolean; onAdvance: (minutes: number) => void; onStartPrepared: (action: ScenarioAction, overrides?: Partial<PreparedAction>) => void }) {
  const scheduleAction = getActionDeclaration(pack, "core.schedule_event");
  const conductAction = getActionDeclaration(pack, "core.conduct_event");
  return <><PageLead eyebrow="AUTHORITATIVE TIME" title="Calendar" description="Scheduling is distinct from conducting. Time advances explicitly, then the durable queue evaluates due consequences." actions={<><button className="secondary" disabled={saving} onClick={() => onAdvance(60)}>Advance 1 hour</button><button className="secondary" disabled={saving} onClick={() => onAdvance(480)}>Advance workday</button><button className="primary-button" disabled={saving} onClick={() => onStartPrepared(scheduleAction)}>Schedule event</button></>} /><section className="calendar-layout"><aside className="panel date-card"><span className="eyebrow">SIMULATED DATE</span><strong>{new Intl.DateTimeFormat("en-US", { day: "2-digit" }).format(new Date(campaign.clock.ts))}</strong><h2>{new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date(campaign.clock.ts))}</h2><p>{formatTime(campaign.clock.ts)} · {campaign.clock.timezone}</p><small>Mode: {campaign.clock.mode}</small></aside><section className="panel agenda"><PanelHeader label="AGENDA" title="Committed schedule" />{campaign.records.calendar.map((event) => <article key={event.id}><time>{formatTime(event.startAt)}<small>{formatTime(event.endAt)}</small></time><span className="agenda-line" /><div><Status value={event.status} /><h3>{event.title}</h3><p>{event.location}</p>{event.status === "scheduled" ? <button className="secondary" disabled={saving || new Date(campaign.clock.ts) < new Date(event.startAt)} onClick={() => onStartPrepared(conductAction, { values: { calendarId: event.id } })}>Conduct event</button> : null}<small>Conducting is a separate consequential action and does not happen when the event is scheduled.</small></div></article>)}</section></section></>;
}

function TimelineModule({ campaign }: { campaign: PlayerCampaignProjection }) {
  return <><PageLead eyebrow="CANONICAL HISTORY" title="Timeline" description="This is a projection of the single event log. It is not a separate activity history." /><section className="timeline">{campaign.timeline.slice().reverse().map((event, index) => <article key={event.id}><div className="timeline-marker"><span>{campaign.timeline.length - index}</span></div><div className="panel"><div className="event-top"><span className="eyebrow">{humanize(event.type).toUpperCase()}</span><time>{formatDate(event.ts)} · {formatTime(event.ts)}</time></div><h2>{eventSummary(event)}</h2><dl><div><dt>Actor</dt><dd>{event.actor}</dd></div><div><dt>Source</dt><dd>{event.source}</dd></div><div><dt>State</dt><dd>{event.stateVersionBefore} → {event.stateVersionAfter}</dd></div><div><dt>Causation</dt><dd>{event.causationId ? shortId(event.causationId) : "Origin event"}</dd></div></dl></div></article>)}</section></>;
}

function DirectorModule({ campaign, proposal, onAsk }: { campaign: PlayerCampaignProjection; proposal: AIProposal | null; onAsk: () => void }) {
  return <><PageLead eyebrow="AI ORCHESTRATION" title="AI Director" description="The Director reviews meaningful activity and proposes attention. It cannot commit, resolve dependencies, or choose player decisions." actions={<button className="primary-button" onClick={onAsk}>Review current state</button>} /><section className="director-full panel"><div className="director-status"><span className="status-dot" /><div><strong>{humanize(campaign.settings.directorMode)} intervention mode</strong><small>Contextual review, no content quota</small></div><span className="proposal-badge">PROPOSAL ONLY</span></div>{proposal ? <ProposalCard proposal={proposal} /> : <EmptyState title="No intervention yet" body="Routine navigation does not call the Director. Request a review or commit a meaningful action." />}<div className="authority-grid"><div><strong>May do</strong><p>Interpret consequences, flag deadlines, surface conflicts, and propose follow-through.</p></div><div><strong>May not do</strong><p>Send, submit, approve, schedule, resolve an external outcome, or overwrite state.</p></div><div><strong>Context shared</strong><p>Purpose-specific role, selected records, recent events, authority, and relevant known information.</p></div></div></section></>;
}

function KnowledgeModule({ campaign }: { campaign: PlayerCampaignProjection }) {
  return <><PageLead eyebrow="PROVENANCE-AWARE LEDGER" title="Known information" description="Reports, inferences, and facts remain distinct. AI language does not become fact automatically." /><section className="knowledge-list">{campaign.knowledge.map((item) => <article className="panel" key={item.id}><Status value={item.classification} /><h2>{item.statement}</h2><p>Provenance: {shortId(item.provenance)}</p></article>)}</section></>;
}

function WorldModule({ campaign }: { campaign: PlayerCampaignProjection }) {
  const external = campaign.timeline.filter((event) => event.actor !== campaign.player.displayName);
  return <><PageLead eyebrow="PLAYER-KNOWN WORLD" title="External developments" description="Only developments the player has learned appear here. The world may hold more than the player can see." /><section className="panel"><div className="record-list">{external.length ? external.slice(-8).reverse().map((event) => <RecordRow key={event.id} eyebrow={humanize(event.type)} title={eventSummary(event)} meta={`${event.actor} · ${formatDate(event.ts)}`} />) : <EmptyState title="No known external development" body="The engine allows routine time and does not create drama merely to fill this view." />}</div></section></>;
}

function GenericModule({ campaign, module }: { campaign: PlayerCampaignProjection; module?: ScenarioModule }) {
  return <><PageLead eyebrow="SCENARIO MODULE" title={module?.label ?? "Workspace"} description="This module is declared by the active Scenario Pack and rendered through the generic module registry." /><section className="panel"><EmptyState title="Stable tool, context-sensitive work" body={`The ${module?.renderer ?? "generic"} renderer is available to this pack without changing campaign state or the core kernel.`} /><div className="context-box"><strong>Current role</strong><p>{campaign.player.roleTitle} at {campaign.player.organization}</p></div></section></>;
}

function DirectorRail({ className, campaign, proposal, task, saving, onTask, onAsk, onClose }: { className?: string; campaign: PlayerCampaignProjection; proposal: AIProposal | null; task: string; saving: boolean; onTask: (value: string) => void; onAsk: () => void; onClose: () => void }) {
  return <aside className={`director-rail ${className ?? ""}`}><header><div><span className="ai-mark">AI</span><span><strong>Director</strong><small>{humanize(campaign.settings.directorMode)} mode</small></span></div><button className="mobile-close" onClick={onClose}>Close</button></header><div className="authority-banner"><span className="status-dot" /><div><strong>Proposal boundary active</strong><small>No silent world actions</small></div></div><section><span className="eyebrow">CURRENT ATTENTION</span>{proposal ? <ProposalCard proposal={proposal} /> : <div className="quiet-state"><strong>Observing quietly</strong><p>The Director does not intervene during routine navigation.</p></div>}</section><section><span className="eyebrow">WHY IT MAY INTERVENE</span><ul><li>{campaign.dependencySummaries.filter((item) => item.status === "pending").length} unresolved dependencies</li><li>{campaign.records.tasks.filter((item) => item.status === "open").length} open tasks</li><li>{campaign.timeline.filter((item) => item.ts === campaign.clock.lastEvaluationAt).length} changes at the last evaluation</li></ul></section><div className="director-composer"><textarea value={task} onChange={(event) => onTask(event.target.value)} placeholder="Ask for an assessment, not an automatic decision…" rows={3} /><button onClick={onAsk} disabled={saving}>{saving ? "Reviewing…" : "Ask Director"}</button><small>Shares recent events, role, authority, and relevant records.</small></div></aside>;
}

function ProposalCard({ proposal }: { proposal: AIProposal }) {
  return <article className="proposal-card"><span className="proposal-badge">PROPOSAL ONLY</span><h3>{String(proposal.output.headline ?? proposal.output.title ?? humanize(proposal.role))}</h3><p>{String(proposal.output.rationale ?? proposal.output.body ?? "Structured proposal ready for review.")}</p><small>{proposal.provider} · {proposal.modelRole}</small></article>;
}

function DeveloperWelcome({ campaigns, capabilities, scenarioPackCount, onBack, onOpen, onImport }: { campaigns: CampaignSummary[]; capabilities: Capabilities; scenarioPackCount: number; onBack: () => void; onOpen: (id: string) => void; onImport: () => void }) {
  return <main className="developer-screen"><header className="simple-header dark"><BrandMark compact /><button onClick={onBack}>Back to start</button></header><section className="developer-intro"><span className="eyebrow">SEPARATE SYSTEM SURFACE</span><h1>Developer Mode</h1><p>Inspect engine capabilities and open a campaign’s authoritative diagnostics. This surface is intentionally separate from play.</p></section><div className="developer-overview"><section><span>ENGINE SCHEMA</span><strong>{ENGINE_SCHEMA_VERSION}</strong><small>Migration registry active</small></section><section><span>SCENARIO PACKS</span><strong>{scenarioPackCount}</strong><small>Versioned data manifests</small></section><section><span>SAVED CAMPAIGNS</span><strong>{campaigns.length}</strong><small>D1 persistence</small></section><section><span>AI AUTHORITY</span><strong>Draft</strong><small>Proposal only</small></section></div><section className="developer-card"><div className="section-heading"><div><span className="eyebrow">CAMPAIGN DIAGNOSTICS</span><h2>Choose authoritative state</h2></div><button onClick={onImport}>Import campaign</button></div>{campaigns.length ? campaigns.map((item) => <button className="developer-campaign" key={item.id} onClick={() => onOpen(item.id)}><span><strong>{item.title}</strong><small>{item.scenarioPackId} · pack {item.scenarioPackVersion}</small></span><span>state {item.stateVersion} →</span></button>) : <EmptyState title="No campaign state yet" body="Create or import a campaign to inspect events, queues, receipts, migrations." />}</section><section className="developer-card"><PanelHeader label="RUNTIME CAPABILITIES" title="Active adapters and known limits" /><CapabilityGrid capabilities={capabilities} /></section></main>;
}

function CapabilityGrid({ capabilities }: { capabilities: Capabilities }) {
  return <div className="capability-grid">{Object.entries(capabilities).map(([key, value]) => <article key={key} data-level={value.level}><span className="status-dot" /><div><strong>{humanize(key)} · {humanize(value.level)}</strong><p>{value.adapter}</p><small>{value.status}</small>{value.limitation ? <small>{String(value.limitation)}</small> : null}</div></article>)}</div>;
}

function ScenarioMonogram({ pack }: { pack: ScenarioPack }) {
  return <span className={`scenario-monogram family-${pack.family.split("-")[0]}`}>{pack.name.split(" ").map((word) => word[0]).join("").slice(0, 3)}</span>;
}

function PanelHeader({ label, title }: { label: string; title: string }) {
  return <div className="panel-header"><span className="eyebrow">{label}</span><h2>{title}</h2></div>;
}

function RecordRow({ eyebrow, title, meta }: { eyebrow: string; title: string; meta: string }) {
  return <article className="record-row"><span className="record-dot" /><div><span>{humanize(eyebrow)}</span><strong>{title}</strong><small>{meta}</small></div></article>;
}

function Status({ value }: { value: string }) {
  return <span className={`status status-${value.toLowerCase().replaceAll("_", "-")}`}>{humanize(value)}</span>;
}

function EmptyState({ title, body }: { title: string; body: string }) {
  return <div className="empty-state"><span>○</span><strong>{title}</strong><p>{body}</p></div>;
}

function SceneBanner({ campaign }: { campaign: PlayerCampaignProjection; onOpen: () => void }) {
  return <div className="scene-banner"><span className="live-indicator">LIVE</span><strong>{campaign.activeScene?.purpose}</strong><small>{campaign.activeScene?.participants.join(", ")}</small></div>;
}

function actionForHandler(pack: ScenarioPack, handler: string) {
  return pack.actions.find((action) => action.handler === handler);
}

function preparationKindForPanel(kind: ReturnType<typeof getPreparationDescriptor>["kind"]): PreparedAction["kind"] {
  return kind === "scene_close" ? "close_scene" : kind;
}

function defaultPreparedValues(kind: PreparedAction["kind"], campaign: PlayerCampaignProjection | null): Record<string, string | boolean | string[]> {
  if (kind === "message") return { to: "Primary counterpart", subject: "", body: "" };
  if (kind === "document") return { title: "", reviewer: "Supervisor", body: "" };
  if (kind === "task") return { title: "", owner: campaign?.player.displayName ?? "", source: "", dueAt: "" };
  if (kind === "calendar") return { title: "", startAt: toLocalDateTime(campaign?.clock.ts), endAt: toLocalDateTime(campaign ? new Date(new Date(campaign.clock.ts).getTime() + 30 * 60_000).toISOString() : undefined), location: campaign?.clock.location ?? "" };
  if (kind === "dependency") return { type: "information_request", title: "", requestedFrom: "", dueAt: "" };
  if (kind === "scene") return { participant: "Supervisor", purpose: "Direct conversation", location: campaign?.clock.location ?? "" };
  if (kind === "open_action") return { intent: "" };
  return { summary: "", followUpTitle: "Follow up", createFollowUp: true };
}

function normalizedPreparedPayload(prepared: PreparedAction): Record<string, unknown> {
  return Object.fromEntries(Object.entries(prepared.values).map(([key, value]) => [
    key,
    ["dueAt", "startAt", "endAt"].includes(key) && typeof value === "string" && value ? new Date(value).toISOString() : value,
  ]));
}

function humanize(value: string) { return value.replaceAll("_", " ").replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function familyLabel(value: string) { return humanize(value); }
function packDescription(pack: ScenarioPack) { return pack.description ?? `A ${familyLabel(pack.family).toLowerCase()} operating environment with pack-defined roles, records, and actions.`; }
function initials(value: string) { return value.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase(); }
function firstName(value: string) { return value.split(/\s+/)[0] || value; }
function shortId(value: string) { return value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-5)}` : value; }
function slugify(value: string) { return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""); }
function formatDate(value: string) { return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value)); }
function formatTime(value: string) { return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date(value)); }
function toLocalDateTime(value?: string) { if (!value) return ""; const date = new Date(value); const offset = date.getTimezoneOffset() * 60_000; return new Date(date.getTime() - offset).toISOString().slice(0, 16); }
function formatRelative(value: string, now: string) { const minutes = Math.round((new Date(value).getTime() - new Date(now).getTime()) / 60_000); if (minutes < 0) return `${Math.abs(minutes)}m overdue`; if (minutes < 60) return `in ${minutes}m`; if (minutes < 1440) return `in ${Math.round(minutes / 60)}h`; return `in ${Math.round(minutes / 1440)}d`; }
function dayPart(value: string) { const hour = new Date(value).getHours(); return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"; }
function choiceHelp(label: string, option: string) { const help: Record<string, Record<string, string>> = { Realism: { strict: "Procedures and constraints lead", balanced: "Realism with moderate compression", cinematic: "Faster transitions, same authority rules" }, "AI Director": { quiet: "Only explicit requests and scenes", active: "High-signal interventions", intense: "Reviews most meaningful activity" }, "World autonomy": { reactive: "Acts from player causes and clocks", contextual: "NPC goals and institutions continue", active: "Broader causal processes continue" }, "Time scale": { scene: "Minute-level interaction", workday: "Professional daily rhythm", week: "Longer institutional cadence", transition: "Stop at material choices" } }; return help[label]?.[option] ?? "Scenario-defined behavior"; }
function eventSummary(event: PlayerCampaignProjection["timeline"][number]) { const subject = typeof event.payload.subject === "string" ? `: ${event.payload.subject}` : ""; return `${humanize(event.type)}${subject}`; }
function recordTypeFromId(id: string) { return humanize(id.split("-")[0] ?? "record"); }
function recordTitle(campaign: PlayerCampaignProjection, id: string) { const collections = [campaign.records.messages, campaign.records.tasks, campaign.records.calendar, campaign.records.people, campaign.records.documents]; for (const collection of collections) { const record = collection.find((item) => item.id === id) as Record<string, unknown> | undefined; if (record) return String(record.title ?? record.subject ?? record.name ?? id); } return "Linked record"; }

type MatterDisplayRow = { id: string; type: string; title: string; meta: string };

function matterTabRows(
  campaign: PlayerCampaignProjection,
  matterId: string,
  linked: Set<string>,
  tab: "overview" | "tasks" | "communications" | "documents" | "activity",
): MatterDisplayRow[] {
  if (tab === "overview") {
    return [...linked].map((id) => ({ id, type: recordTypeFromId(id), title: recordTitle(campaign, id), meta: shortId(id) }));
  }
  if (tab === "tasks") {
    return campaign.records.tasks
      .filter((item) => linked.has(item.id) || linked.has(item.source))
      .map((item) => ({ id: item.id, type: humanize(item.status), title: item.title, meta: item.dueAt ? formatRelative(item.dueAt, campaign.clock.ts) : item.owner }));
  }
  if (tab === "communications") {
    return campaign.records.messages
      .filter((item) => linked.has(item.id))
      .map((item) => ({ id: item.id, type: item.direction, title: item.subject, meta: item.direction === "received" ? item.from : item.to }));
  }
  if (tab === "documents") {
    return campaign.records.documents
      .filter((item) => linked.has(item.id))
      .map((item) => ({ id: item.id, type: item.status, title: item.title, meta: `${humanize(item.kind)} · v${item.version}` }));
  }
  return campaign.timeline
    .filter((event) => event.affectedIds.some((id) => id === matterId || linked.has(id)))
    .map((event) => ({ id: event.id, type: humanize(event.type), title: eventSummary(event), meta: formatDate(event.ts) }));
}
