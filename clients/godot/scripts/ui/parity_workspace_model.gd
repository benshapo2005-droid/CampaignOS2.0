class_name ParityWorkspaceModel
extends RefCounted

static func pack_by_identity(packs: Array, pack_id: String, version: String) -> Dictionary:
	for candidate: Variant in packs:
		if candidate is Dictionary and (candidate as Dictionary).get("id") == pack_id and (candidate as Dictionary).get("version") == version:
			return (candidate as Dictionary).duplicate(true)
	return {}

static func action_for_kind(pack: Dictionary, kind: String) -> Dictionary:
	for candidate: Variant in pack.get("actions", []):
		if candidate is Dictionary and (candidate as Dictionary).get("kind") == kind:
			return (candidate as Dictionary).duplicate(true)
	return {}

static func submittable_action_for_kind(pack: Dictionary, kind: String) -> Dictionary:
	for candidate: Variant in pack.get("actions", []):
		if not candidate is Dictionary:
			continue
		var action := candidate as Dictionary
		if action.get("kind") != kind or action.get("consequential") != true:
			continue
		var commit_action_id: Variant = action.get("commitActionId")
		if commit_action_id is String and not (commit_action_id as String).strip_edges().is_empty():
			return action.duplicate(true)
	return {}

static func action_by_id(pack: Dictionary, action_id: String) -> Dictionary:
	for candidate: Variant in pack.get("actions", []):
		if candidate is Dictionary and (candidate as Dictionary).get("id") == action_id:
			return (candidate as Dictionary).duplicate(true)
	return {}

static func dependency_rows(campaign: Dictionary) -> Array:
	var result: Array = []
	for candidate: Variant in campaign.get("dependencySummaries", []):
		if not candidate is Dictionary:
			continue
		var dependency := candidate as Dictionary
		result.append("%s — %s — %s" % [dependency.get("title", "Untitled"), dependency.get("status", "unknown"), dependency.get("requestedFrom", "Unknown")])
	return result

static func pending_dependency_ids(campaign: Dictionary) -> Array:
	var result: Array = []
	for candidate: Variant in campaign.get("dependencySummaries", []):
		if candidate is Dictionary and (candidate as Dictionary).get("status") == "pending":
			result.append(str((candidate as Dictionary).get("id", "")))
	return result

static func document_rows(campaign: Dictionary) -> Array:
	var result: Array = []
	var records: Dictionary = campaign.get("records", {})
	for candidate: Variant in records.get("documents", []):
		if not candidate is Dictionary:
			continue
		var document := candidate as Dictionary
		result.append("%s — %s — v%s" % [document.get("title", "Untitled"), document.get("status", "unknown"), document.get("version", "?")])
	return result

static func document_body(campaign: Dictionary, document_id: String) -> String:
	var records: Dictionary = campaign.get("records", {})
	for candidate: Variant in records.get("documents", []):
		if candidate is Dictionary and (candidate as Dictionary).get("id") == document_id:
			return str((candidate as Dictionary).get("body", ""))
	return ""

static func scene_transcript(campaign: Dictionary) -> String:
	var scene: Variant = campaign.get("activeScene")
	if not scene is Dictionary:
		return "No live scene."
	var lines: PackedStringArray = []
	for candidate: Variant in (scene as Dictionary).get("transcript", []):
		if candidate is Dictionary:
			lines.append("%s: %s" % [(candidate as Dictionary).get("speaker", "unknown"), (candidate as Dictionary).get("text", "")])
	return "\n\n".join(lines) if not lines.is_empty() else "Scene is open; no dialogue has been committed yet."
