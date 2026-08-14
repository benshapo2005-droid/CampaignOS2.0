class_name SimulationState
extends RefCounted

var campaign: Dictionary = {}
var sanitized_campaign_cache: Dictionary = {}
var packs: Array = []
var draft: Dictionary = {}
var draft_action_id: String = ""
var draft_idempotency_key: String = ""
var draft_expected_version: int = -1
var submission_uncertain: bool = false
var connected: bool = false
var _requires_refresh: bool = true

func install_campaign(value: Dictionary) -> void:
	campaign = value.duplicate(true)
	sanitized_campaign_cache = value.duplicate(true)
	connected = true
	_requires_refresh = false

func install_bootstrap(value: Array) -> void:
	packs = value.duplicate(true)

func active_pack() -> Dictionary:
	for candidate: Variant in packs:
		if candidate is Dictionary and (candidate as Dictionary).get("id") == campaign.get("scenarioPackId") and (candidate as Dictionary).get("version") == campaign.get("scenarioPackVersion"):
			return (candidate as Dictionary).duplicate(true)
	return {}

func creation_packs() -> Array:
	var result: Array = []
	for candidate: Variant in packs:
		if candidate is Dictionary and (candidate as Dictionary).get("isDefault") == true:
			result.append((candidate as Dictionary).duplicate(true))
	return result

func actions_for_kind(kind: String) -> Array:
	var result: Array = []
	for candidate: Variant in active_pack().get("actions", []):
		if candidate is Dictionary and (candidate as Dictionary).get("kind") == kind:
			result.append((candidate as Dictionary).duplicate(true))
	return result

func mark_disconnected() -> void:
	connected = false
	_requires_refresh = true

func mark_connected_without_refresh() -> void:
	connected = true

func require_refresh() -> void:
	_requires_refresh = true

func can_commit() -> bool:
	return connected and not _requires_refresh and not campaign.is_empty()

func set_draft(value: Dictionary, action_id: String = "") -> void:
	if draft != value or draft_action_id != action_id:
		draft_idempotency_key = ""
		draft_expected_version = -1
		submission_uncertain = false
	draft = value.duplicate(true)
	draft_action_id = action_id

func begin_submission(idempotency_key: String, expected_version: int) -> void:
	draft_idempotency_key = idempotency_key
	draft_expected_version = expected_version
	submission_uncertain = false

func mark_submission_uncertain() -> void:
	submission_uncertain = true

func abandon_uncertain_submission() -> void:
	submission_uncertain = false
	draft_idempotency_key = ""
	draft_expected_version = -1

func reject_stale_submission() -> void:
	require_refresh()
	abandon_uncertain_submission()

func clear_draft() -> void:
	draft.clear()
	draft_action_id = ""
	draft_idempotency_key = ""
	draft_expected_version = -1
	submission_uncertain = false
