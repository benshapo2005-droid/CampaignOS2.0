class_name SimulationState
extends RefCounted

var campaign: Dictionary = {}
var sanitized_campaign_cache: Dictionary = {}
var draft: Dictionary = {}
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

func mark_disconnected() -> void:
	connected = false
	_requires_refresh = true

func mark_connected_without_refresh() -> void:
	connected = true

func require_refresh() -> void:
	_requires_refresh = true

func can_commit() -> bool:
	return connected and not _requires_refresh and not campaign.is_empty()

func set_draft(value: Dictionary) -> void:
	if draft != value:
		draft_idempotency_key = ""
		draft_expected_version = -1
		submission_uncertain = false
	draft = value.duplicate(true)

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

func clear_draft() -> void:
	draft.clear()
	draft_idempotency_key = ""
	draft_expected_version = -1
	submission_uncertain = false
