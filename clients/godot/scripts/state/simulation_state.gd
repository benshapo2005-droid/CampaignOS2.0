class_name SimulationState
extends RefCounted

var campaign: Dictionary = {}
var sanitized_campaign_cache: Dictionary = {}
var draft: Dictionary = {}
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

func can_commit() -> bool:
	return connected and not _requires_refresh and not campaign.is_empty()

func set_draft(value: Dictionary) -> void:
	draft = value.duplicate(true)

func clear_draft() -> void:
	draft.clear()
