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
	"activeScene", "settings", "timeline", "dependencySummaries",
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
	return decoded

static func decode_campaign(value: Variant) -> Dictionary:
	var decoded: Dictionary = decode_envelope(value)
	if decoded.get("ok") != true:
		return decoded
	if not decoded.data is Dictionary or not (decoded.data as Dictionary).get("campaign") is Dictionary:
		return _failure("MALFORMED_RESPONSE", "Campaign data is required")
	var campaign: Dictionary = (decoded.data as Dictionary).campaign as Dictionary
	for field: Variant in campaign.keys():
		if not ALLOWED_CAMPAIGN_FIELDS.has(str(field)):
			return _failure("UNSAFE_DTO", "Player campaign included unknown field: %s" % field)
	for field: String in FORBIDDEN_CAMPAIGN_FIELDS:
		if campaign.has(field):
			return _failure("UNSAFE_DTO", "Player campaign included forbidden field: %s" % field)
	if not _valid_campaign(campaign):
		return _failure("MALFORMED_RESPONSE", "Player campaign projection is invalid")
	return decoded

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
		and value.get("timeline") is Array
		and value.get("dependencySummaries") is Array
	)

static func _nonempty_string(value: Variant) -> bool:
	return value is String and not (value as String).strip_edges().is_empty()

static func _is_integer_number(value: Variant) -> bool:
	return value is int or (value is float and is_equal_approx(value as float, floorf(value as float)))

static func _failure(code: String, message: String) -> Dictionary:
	return {"ok": false, "code": code, "message": message}
