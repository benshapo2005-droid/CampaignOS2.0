class_name SimulationDtoDecoder
extends RefCounted

const API_VERSION: String = "1"
const FORBIDDEN_CAMPAIGN_FIELDS: PackedStringArray = [
	"scheduledEvents", "eventLog", "actionReceipts", "hiddenGMState",
	"npcMotives", "privateClocks", "futurePlans", "validationFailures",
]
const ALLOWED_CAMPAIGN_FIELDS: PackedStringArray = [
	"engineSchemaVersion", "campaignId", "title", "scenarioPackId", "scenarioPackVersion",
	"stateVersion", "clock", "player", "navigation", "records", "knowledge", "relationships",
	"activeScene", "settings", "progress", "timeline", "dependencySummaries",
]
const FORBIDDEN_KEYS_ANYWHERE: PackedStringArray = [
	"scheduledEvents", "eventLog", "actionReceipts", "hiddenGMState", "npcMotives",
	"privateClocks", "futurePlans", "validationFailures", "migrations", "capabilities",
	"hiddenStateBoundary", "scenarioValidationFailures", "trustedServerFields",
]
const ALLOWED_PACK_FIELDS: PackedStringArray = ["id", "name", "version", "family", "description", "isDefault", "modules", "actions"]
const ALLOWED_PACK_ACTION_FIELDS: PackedStringArray = [
	"id", "label", "category", "kind", "commitActionId", "consequential", "requiredFields",
	"clientWritableFields", "explicitConfirmation", "timeCostMinutes", "liveSceneRequirement",
]

static func decode_envelope(value: Variant) -> Dictionary:
	if not value is Dictionary:
		return _failure("MALFORMED_RESPONSE", "Response must be a JSON object")
	var envelope: Dictionary = value as Dictionary
	if envelope.get("apiVersion") != API_VERSION:
		return _failure("UNSUPPORTED_API_VERSION", "Expected API version %s" % API_VERSION)
	var request_id: Variant = envelope.get("requestId")
	if not request_id is String or (request_id as String).strip_edges().is_empty():
		return _failure("MALFORMED_RESPONSE", "Response requestId is required")
	var has_data: bool = envelope.has("data")
	var has_error: bool = envelope.has("error")
	if has_data == has_error:
		return _failure("MALFORMED_RESPONSE", "Response must contain exactly one of data or error")
	if has_error:
		if not envelope.error is Dictionary:
			return _failure("MALFORMED_RESPONSE", "Response error must be an object")
		var error: Dictionary = envelope.error as Dictionary
		if not _nonempty_string(error.get("code")) or not _nonempty_string(error.get("message")):
			return _failure("MALFORMED_RESPONSE", "Response error code and message are required")
		return {
			"ok": false,
			"requestId": request_id,
			"code": error.code,
			"message": error.message,
			"issues": error.get("issues", []),
			"latestVersion": error.get("latestVersion"),
		}
	return {"ok": true, "requestId": request_id, "data": envelope.data}

static func decode_campaign_list(value: Variant) -> Dictionary:
	var decoded: Dictionary = decode_envelope(value)
	if decoded.get("ok") != true:
		return decoded
	if not decoded.data is Dictionary:
		return _failure("MALFORMED_RESPONSE", "Campaign list data must be an object")
	var data: Dictionary = decoded.data as Dictionary
	if not data.get("campaigns") is Array:
		return _failure("MALFORMED_RESPONSE", "Campaign list campaigns must be an array")
	for candidate: Variant in data.campaigns:
		if not candidate is Dictionary or not _valid_campaign_summary(candidate as Dictionary):
			return _failure("MALFORMED_RESPONSE", "Campaign summary is invalid")
	if not data.get("packs", []) is Array or not data.get("actor", {}) is Dictionary:
		return _failure("MALFORMED_RESPONSE", "Campaign bootstrap fields are invalid")
	var safe_packs: Array = []
	for candidate: Variant in data.get("packs", []):
		var pack_result := _decode_pack(candidate)
		if pack_result.get("ok") != true:
			return pack_result
		safe_packs.append(pack_result.pack)
	data["packs"] = safe_packs
	return decoded

static func _decode_pack(value: Variant) -> Dictionary:
	if not value is Dictionary:
		return _failure("MALFORMED_RESPONSE", "Native pack catalog item must be an object")
	var pack := value as Dictionary
	var unsafe_path := _find_forbidden_key(pack, "pack")
	if not unsafe_path.is_empty():
		return _failure("UNSAFE_DTO", "Native pack included forbidden field: %s" % unsafe_path)
	for field: Variant in pack.keys():
		if not ALLOWED_PACK_FIELDS.has(str(field)):
			return _failure("UNSAFE_DTO", "Native pack included unknown field: %s" % field)
	if not _nonempty_string(pack.get("id")) or not _nonempty_string(pack.get("name")) or not _nonempty_string(pack.get("version")) or not _nonempty_string(pack.get("family")):
		return _failure("MALFORMED_RESPONSE", "Native pack identity is invalid")
	if not pack.get("isDefault") is bool:
		return _failure("MALFORMED_RESPONSE", "Native pack default metadata is required")
	if not pack.get("modules") is Array or not pack.get("actions") is Array:
		return _failure("MALFORMED_RESPONSE", "Native pack modules and actions are required")
	var modules := _copy_array(pack.modules, ["id", "label", "renderer"])
	if modules.size() != (pack.modules as Array).size() or modules.any(func(module: Variant) -> bool: return not _nonempty_string((module as Dictionary).get("id")) or not _nonempty_string((module as Dictionary).get("label")) or not _nonempty_string((module as Dictionary).get("renderer"))):
		return _failure("MALFORMED_RESPONSE", "Native pack module is invalid")
	var actions: Array = []
	for candidate: Variant in pack.actions:
		if not candidate is Dictionary:
			return _failure("MALFORMED_RESPONSE", "Native pack action must be an object")
		for field: Variant in (candidate as Dictionary).keys():
			if not ALLOWED_PACK_ACTION_FIELDS.has(str(field)):
				return _failure("UNSAFE_DTO", "Native pack action included unknown field: %s" % field)
		var action := _copy_fields(candidate, ALLOWED_PACK_ACTION_FIELDS)
		if not _nonempty_string(action.get("id")) or not _nonempty_string(action.get("label")) or not _nonempty_string(action.get("kind")) or not action.get("requiredFields") is Array or not action.get("clientWritableFields") is Array:
			return _failure("MALFORMED_RESPONSE", "Native pack action is invalid")
		actions.append(action)
	return {"ok": true, "pack": {
		"id": pack.id,
		"name": pack.name,
		"version": pack.version,
		"family": pack.family,
		"isDefault": pack.isDefault,
		"description": pack.get("description", ""),
		"modules": modules,
		"actions": actions,
	}}

static func decode_campaign(value: Variant) -> Dictionary:
	var decoded: Dictionary = decode_envelope(value)
	if decoded.get("ok") != true:
		return decoded
	if not decoded.data is Dictionary or not (decoded.data as Dictionary).get("campaign") is Dictionary:
		return _failure("MALFORMED_RESPONSE", "Campaign data is required")
	var campaign: Dictionary = (decoded.data as Dictionary).campaign as Dictionary
	var unsafe_path := _find_forbidden_key(campaign, "campaign")
	if not unsafe_path.is_empty():
		return _failure("UNSAFE_DTO", "Player campaign included forbidden field: %s" % unsafe_path)
	for field: Variant in campaign.keys():
		if not ALLOWED_CAMPAIGN_FIELDS.has(str(field)):
			return _failure("UNSAFE_DTO", "Player campaign included unknown field: %s" % field)
	for field: String in FORBIDDEN_CAMPAIGN_FIELDS:
		if campaign.has(field):
			return _failure("UNSAFE_DTO", "Player campaign included forbidden field: %s" % field)
	var knowledge: Variant = campaign.get("knowledge", [])
	if knowledge is Array:
		for candidate: Variant in knowledge:
			if candidate is Dictionary and (candidate as Dictionary).get("classification") == "RESTRICTED":
				return _failure("UNSAFE_DTO", "Player campaign included restricted knowledge")
	if not _valid_campaign(campaign):
		return _failure("MALFORMED_RESPONSE", "Player campaign projection is invalid")
	var progress_result := _decode_progress(campaign.get("progress"))
	if progress_result.get("ok") != true:
		return progress_result
	campaign["progress"] = progress_result.progress
	(decoded.data as Dictionary)["campaign"] = _safe_campaign_cache(campaign)
	return decoded

static func _decode_progress(value: Variant) -> Dictionary:
	if not value is Dictionary:
		return _failure("MALFORMED_RESPONSE", "Player campaign progress must be an object")
	var progress := value as Dictionary
	var allowed_progress_fields := ["status", "completed", "total", "objectives"]
	for field: Variant in progress.keys():
		if not allowed_progress_fields.has(str(field)):
			return _failure("UNSAFE_DTO", "Player campaign progress included unknown field: %s" % field)
	if not ["in_progress", "complete"].has(progress.get("status")):
		return _failure("MALFORMED_RESPONSE", "Player campaign progress status is invalid")
	if not _is_nonnegative_integer(progress.get("completed")) or not _is_nonnegative_integer(progress.get("total")):
		return _failure("MALFORMED_RESPONSE", "Player campaign progress counts are invalid")
	if not progress.get("objectives") is Array:
		return _failure("MALFORMED_RESPONSE", "Player campaign progress objectives must be an array")
	var safe_objectives: Array = []
	var completed_count := 0
	var objective_ids: Dictionary = {}
	var allowed_objective_fields := ["id", "title", "description", "playerHint", "status"]
	for candidate: Variant in progress.objectives:
		if not candidate is Dictionary:
			return _failure("MALFORMED_RESPONSE", "Player campaign objective must be an object")
		var objective := candidate as Dictionary
		for field: Variant in objective.keys():
			if not allowed_objective_fields.has(str(field)):
				return _failure("UNSAFE_DTO", "Player campaign objective included unknown field: %s" % field)
		if not _nonempty_string(objective.get("id")) or not _nonempty_string(objective.get("title")) or not _nonempty_string(objective.get("description")) or not _nonempty_string(objective.get("playerHint")):
			return _failure("MALFORMED_RESPONSE", "Player campaign objective text is invalid")
		if objective_ids.has(objective.id):
			return _failure("MALFORMED_RESPONSE", "Player campaign objective IDs must be unique")
		objective_ids[objective.id] = true
		if not ["locked", "active", "completed"].has(objective.get("status")):
			return _failure("MALFORMED_RESPONSE", "Player campaign objective status is invalid")
		if objective.status == "completed":
			completed_count += 1
		safe_objectives.append(_copy_fields(objective, allowed_objective_fields))
	if progress.total != safe_objectives.size() or progress.completed != completed_count:
		return _failure("MALFORMED_RESPONSE", "Player campaign progress counts are inconsistent")
	var expected_status := "complete" if completed_count == safe_objectives.size() else "in_progress"
	if progress.status != expected_status:
		return _failure("MALFORMED_RESPONSE", "Player campaign progress summary status is inconsistent")
	return {"ok": true, "progress": {
		"status": progress.status,
		"completed": progress.completed,
		"total": progress.total,
		"objectives": safe_objectives,
	}}

static func decode_preparation(value: Variant) -> Dictionary:
	var decoded: Dictionary = decode_envelope(value)
	if decoded.get("ok") != true:
		return decoded
	if not decoded.data is Dictionary or not (decoded.data as Dictionary).get("preparation") is Dictionary:
		return _failure("MALFORMED_RESPONSE", "Preparation data is required")
	var preparation: Dictionary = (decoded.data as Dictionary).preparation as Dictionary
	var action: Variant = preparation.get("action")
	if not _nonempty_string(preparation.get("campaignId")) or not _is_integer_number(preparation.get("stateVersion")):
		return _failure("MALFORMED_RESPONSE", "Preparation identity and version are required")
	if not action is Dictionary or not _nonempty_string((action as Dictionary).get("actionId")):
		return _failure("MALFORMED_RESPONSE", "Preparation action is invalid")
	return decoded

static func decode_commit(value: Variant) -> Dictionary:
	var decoded: Dictionary = decode_envelope(value)
	if decoded.get("ok") != true:
		return decoded
	if not decoded.data is Dictionary:
		return _failure("MALFORMED_RESPONSE", "Commit data is required")
	var data: Dictionary = decoded.data as Dictionary
	if not data.get("campaign") is Dictionary or not data.get("receipt") is Dictionary:
		return _failure("MALFORMED_RESPONSE", "Commit campaign and receipt are required")
	var campaign_result: Dictionary = decode_campaign({
		"apiVersion": API_VERSION,
		"requestId": decoded.requestId,
		"data": {"campaign": data.campaign},
	})
	if campaign_result.get("ok") != true:
		return campaign_result
	data["campaign"] = (campaign_result.data as Dictionary).campaign
	if not _nonempty_string((data.receipt as Dictionary).get("idempotencyKey")):
		return _failure("MALFORMED_RESPONSE", "Commit receipt idempotencyKey is required")
	return decoded

static func _valid_campaign_summary(value: Dictionary) -> bool:
	return (
		_nonempty_string(value.get("id"))
		and _nonempty_string(value.get("title"))
		and _nonempty_string(value.get("scenarioPackId"))
		and _nonempty_string(value.get("scenarioPackVersion"))
		and _is_integer_number(value.get("stateVersion"))
	)

static func _valid_campaign(value: Dictionary) -> bool:
	return (
		_nonempty_string(value.get("campaignId"))
		and _nonempty_string(value.get("title"))
		and _nonempty_string(value.get("scenarioPackId"))
		and _nonempty_string(value.get("scenarioPackVersion"))
		and _is_integer_number(value.get("stateVersion"))
		and value.get("clock") is Dictionary
		and value.get("player") is Dictionary
		and value.get("records") is Dictionary
		and value.get("progress") is Dictionary
		and value.get("timeline") is Array
		and value.get("dependencySummaries") is Array
	)

static func _nonempty_string(value: Variant) -> bool:
	return value is String and not (value as String).strip_edges().is_empty()

static func _is_integer_number(value: Variant) -> bool:
	return value is int or (value is float and is_equal_approx(value as float, floorf(value as float)))

static func _is_nonnegative_integer(value: Variant) -> bool:
	return _is_integer_number(value) and value >= 0

static func _find_forbidden_key(value: Variant, path: String) -> String:
	if value is Dictionary:
		for key: Variant in (value as Dictionary).keys():
			var field := str(key)
			var child_path := "%s.%s" % [path, field]
			if FORBIDDEN_KEYS_ANYWHERE.has(field):
				return child_path
			var nested := _find_forbidden_key((value as Dictionary)[key], child_path)
			if not nested.is_empty():
				return nested
	elif value is Array:
		for index in (value as Array).size():
			var nested := _find_forbidden_key((value as Array)[index], "%s[%d]" % [path, index])
			if not nested.is_empty():
				return nested
	return ""

static func _safe_campaign_cache(campaign: Dictionary) -> Dictionary:
	return {
		"engineSchemaVersion": campaign.get("engineSchemaVersion"),
		"campaignId": campaign.get("campaignId"),
		"title": campaign.get("title"),
		"scenarioPackId": campaign.get("scenarioPackId"),
		"scenarioPackVersion": campaign.get("scenarioPackVersion"),
		"stateVersion": campaign.get("stateVersion"),
		"clock": _copy_fields(campaign.get("clock", {}), ["ts", "timezone", "location", "mode", "lastEvaluationAt"]),
		"player": _copy_fields(campaign.get("player", {}), ["displayName", "pronouns", "roleId", "roleTitle", "organization"]),
		"navigation": _copy_array(campaign.get("navigation", []), ["id", "label", "renderer"]),
		"records": _safe_records(campaign.get("records", {})),
		"knowledge": _copy_array(campaign.get("knowledge", []), ["id", "classification", "statement", "provenance"]),
		"relationships": _safe_relationships(campaign.get("relationships", {})),
		"activeScene": _safe_scene(campaign.get("activeScene")),
		"settings": _copy_fields(campaign.get("settings", {}), ["realism", "directorMode", "worldAutonomy", "timeGranularity"]),
		"progress": _safe_progress(campaign.get("progress", {})),
		"timeline": _safe_timeline(campaign.get("timeline", [])),
		"dependencySummaries": _copy_array(campaign.get("dependencySummaries", []), ["id", "type", "title", "requestedFrom", "createdAt", "dueAt", "status", "resolvedAt"]),
	}

static func _safe_progress(value: Variant) -> Dictionary:
	if not value is Dictionary:
		return {}
	return {
		"status": (value as Dictionary).get("status"),
		"completed": (value as Dictionary).get("completed"),
		"total": (value as Dictionary).get("total"),
		"objectives": _copy_array((value as Dictionary).get("objectives", []), ["id", "title", "description", "playerHint", "status"]),
	}

static func _safe_records(value: Variant) -> Dictionary:
	if not value is Dictionary:
		return {}
	var records := value as Dictionary
	return {
		"messages": _copy_array(records.get("messages", []), ["id", "direction", "from", "to", "subject", "body", "ts", "immutable", "status"]),
		"tasks": _copy_array(records.get("tasks", []), ["id", "title", "owner", "source", "dueAt", "status", "blocker"]),
		"calendar": _copy_array(records.get("calendar", []), ["id", "title", "startAt", "endAt", "location", "status"]),
		"people": _copy_array(records.get("people", []), ["id", "name", "role", "organization", "lastInteractionAt", "relationshipEvidence"]),
		"matters": _copy_array(records.get("matters", []), ["id", "title", "type", "status", "summary", "linkedIds"]),
		"documents": _copy_array(records.get("documents", []), ["id", "title", "kind", "status", "version", "body", "provenance", "createdAt"]),
		"interactions": _copy_array(records.get("interactions", []), ["id", "participants", "purpose", "startedAt", "endedAt", "elapsedMinutes", "summary", "factsLearned", "commitments", "relationshipSignals", "followUpIds"]),
	}

static func _safe_relationships(value: Variant) -> Dictionary:
	var result: Dictionary = {}
	if not value is Dictionary:
		return result
	for key: Variant in (value as Dictionary).keys():
		result[str(key)] = _copy_fields((value as Dictionary)[key], ["evidence"])
	return result

static func _safe_scene(value: Variant) -> Variant:
	if value == null or not value is Dictionary:
		return null
	var scene := _copy_fields(value, ["id", "participantIds", "participants", "purpose", "location", "startedAt"])
	scene["transcript"] = _copy_array((value as Dictionary).get("transcript", []), ["id", "speaker", "text", "ts"])
	return scene

static func _safe_timeline(value: Variant) -> Array:
	var result: Array = []
	if not value is Array:
		return result
	for candidate: Variant in value:
		var event := _copy_fields(candidate, ["id", "ts", "type", "actor", "source", "affectedIds", "visibility", "causationId", "correlationId", "stateVersionBefore", "stateVersionAfter"])
		# Event payload shapes evolve on the server; omit them from the initial cache.
		result.append(event)
	return result

static func _copy_array(value: Variant, fields: Array) -> Array:
	var result: Array = []
	if not value is Array:
		return result
	for candidate: Variant in value:
		result.append(_copy_fields(candidate, fields))
	return result

static func _copy_fields(value: Variant, fields: Array) -> Dictionary:
	var result: Dictionary = {}
	if not value is Dictionary:
		return result
	for field: Variant in fields:
		if (value as Dictionary).has(field):
			result[field] = (value as Dictionary)[field]
	return result

static func _failure(code: String, message: String) -> Dictionary:
	return {"ok": false, "code": code, "message": message}
