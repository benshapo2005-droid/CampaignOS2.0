"use client";

import { useState } from "react";
import type { PlayerCampaignProjection } from "../../../../src/client/types";

export function LiveScene({ campaign, saving, onTurn, onClose }: { campaign: PlayerCampaignProjection; saving: boolean; onTurn: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const scene = campaign.activeScene!;
  return <section className="live-scene"><header><div><span className="live-indicator">LIVE SCENE</span><h1>{scene.purpose}</h1><p>{scene.participants.join(", ")} · {scene.location} · started {formatTime(scene.startedAt)}</p></div><button className="secondary" onClick={onClose}>Close and record</button></header><div className="scene-boundary"><strong>You control every player word and action.</strong><span>The Scene Actor controls NPCs and the environment only. Responses are validated before entering the scene record.</span></div><div className="transcript">{scene.transcript.length ? scene.transcript.map((turn) => <article key={turn.id} className={turn.speaker}><span>{turn.speaker === "player" ? campaign.player.displayName : scene.participants[0]}</span><p>{turn.text}</p><time>{formatTime(turn.ts)}</time></article>) : <div className="scene-opening"><span className="avatar">{initials(scene.participants[0] ?? "NPC")}</span><p>{scene.participants[0]} is present. The scene waits for the player to speak or act.</p></div>}</div><div className="scene-composer"><label htmlFor="scene-turn">Your words or action</label><textarea id="scene-turn" value={text} onChange={(event) => setText(event.target.value)} placeholder="Write only what your character says or does…" rows={3} /><div><small>No suggested player dialogue is generated.</small><button className="primary-button" disabled={saving || !text.trim()} onClick={() => { onTurn(text); setText(""); }}>{saving ? "Waiting for response…" : "Commit turn"}</button></div></div></section>;
}

function initials(value: string) { return value.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase(); }
function formatTime(value: string) { return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(new Date(value)); }
