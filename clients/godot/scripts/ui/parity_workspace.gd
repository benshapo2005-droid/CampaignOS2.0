class_name ParityWorkspaceView
extends Control

signal prepare_requested(action_id: String, payload: Dictionary)
signal commit_requested(action_id: String, payload: Dictionary)
signal advance_requested(minutes: int)
signal pending_cancelled()
signal back_requested()

const Model = preload("res://scripts/ui/parity_workspace_model.gd")

var _campaign: Dictionary = {}
var _pack: Dictionary = {}
var _pending_action_id: String = ""
var _pending_commit_action_id: String = ""
var _pending_payload: Dictionary = {}
var _prepared: bool = false

func _ready() -> void:
	%BackButton.pressed.connect(func() -> void: back_requested.emit())
	%PrepareStartButton.pressed.connect(_prepare_scene_start)
	%PrepareTurnButton.pressed.connect(_prepare_scene_turn)
	%PrepareCloseButton.pressed.connect(_prepare_scene_close)
	%PrepareAdvanceButton.pressed.connect(_prepare_advance)
	%PrepareDependencyButton.pressed.connect(_prepare_dependency)
	%PrepareCancelDependencyButton.pressed.connect(_prepare_cancel_dependency)
	%PrepareDocumentButton.pressed.connect(_prepare_document)
	%ConfirmButton.pressed.connect(_confirm_pending)
	%CancelPendingButton.pressed.connect(_cancel_pending)
	%DocumentList.item_selected.connect(_show_document)
	%DependencyList.item_selected.connect(_dependency_selected)
	for label: String in ["15 minutes", "1 hour", "4 hours", "1 day"]:
		%AdvanceMinutes.add_item(label)
	for value: String in ["information_request", "delegated_work", "review", "approval", "rsvp", "callback", "external_decision"]:
		%DependencyType.add_item(value)

func install(campaign: Dictionary, pack: Dictionary) -> void:
	_campaign = campaign.duplicate(true)
	_pack = pack.duplicate(true)
	%WorkspaceTitle.text = "%s — Native Operations" % campaign.get("title", "Campaign")
	_update_clock()
	_update_scene()
	_update_dependencies()
	_update_documents()
	if _pending_action_id.is_empty():
		%ReviewStatus.text = "Choose an operation, prepare it against the latest state, then confirm."
		%ConfirmButton.disabled = true
		%CancelPendingButton.disabled = true

func preparation_succeeded(preparation: Dictionary) -> void:
	var action: Dictionary = preparation.get("action", {})
	var commit_action_id: Variant = action.get("commitActionId")
	_pending_commit_action_id = str(commit_action_id) if commit_action_id is String and not (commit_action_id as String).strip_edges().is_empty() else str(action.get("actionId", _pending_action_id))
	_prepared = true
	%ReviewStatus.text = "Prepared at authoritative version %s. Review the exact payload and confirm." % preparation.get("stateVersion", "?")
	%ConfirmButton.disabled = false
	%CancelPendingButton.disabled = false
	%ConfirmButton.grab_focus()

func preparation_failed(message: String) -> void:
	_prepared = false
	%ReviewStatus.text = message
	%ConfirmButton.disabled = true
	%CancelPendingButton.disabled = false

func require_refresh(message: String) -> void:
	_prepared = false
	%ReviewStatus.text = message
	%ConfirmButton.disabled = true
	%CancelPendingButton.disabled = false

func submission_started() -> void:
	%ReviewStatus.text = "Submitting the confirmed operation…"
	%ConfirmButton.disabled = true
	%CancelPendingButton.disabled = true

func begin_uncertain_retry(action_id: String, payload: Dictionary) -> void:
	_pending_action_id = action_id
	_pending_commit_action_id = action_id
	_pending_payload = payload.duplicate(true)
	_prepared = true
	%ReviewStatus.text = "The previous result was lost. Confirm an exact idempotent retry after refresh."
	%ConfirmButton.disabled = false
	%CancelPendingButton.disabled = false
	%ConfirmButton.grab_focus()

func begin_preserved_draft(action_id: String, payload: Dictionary) -> void:
	_pending_action_id = action_id
	_pending_payload = payload.duplicate(true)
	_pending_commit_action_id = ""
	_prepared = false
	%ReviewStatus.text = "Draft preserved. Prepare it again against the refreshed authoritative state."
	%ConfirmButton.disabled = true
	%CancelPendingButton.disabled = false

func _prepare_scene_start() -> void:
	var action := Model.action_for_kind(_pack, "scene")
	_begin_action(action, {
		"participant": %ParticipantEdit.text.strip_edges(),
		"purpose": %PurposeEdit.text.strip_edges(),
		"location": %SceneLocationEdit.text.strip_edges(),
	})

func _prepare_scene_turn() -> void:
	_begin_action(Model.action_by_id(_pack, "core.scene_turn"), {"playerText": %TurnEdit.text.strip_edges()})

func _prepare_scene_close() -> void:
	_begin_action(Model.action_by_id(_pack, "core.close_scene"), {
		"summary": %CloseSummaryEdit.text.strip_edges(),
		"createFollowUp": %CreateFollowUp.button_pressed,
		"followUpTitle": %FollowUpTitleEdit.text.strip_edges(),
	})

func _prepare_advance() -> void:
	var minutes_by_index := [15, 60, 240, 1440]
	var minutes: int = minutes_by_index[%AdvanceMinutes.selected]
	_pending_action_id = "core.advance_time"
	_pending_commit_action_id = "core.advance_time"
	_pending_payload = {"minutes": minutes}
	_prepared = true
	%ReviewStatus.text = "Ready to advance authoritative time by %d minutes and process every due consequence." % minutes
	%ConfirmButton.disabled = false
	%CancelPendingButton.disabled = false
	%ConfirmButton.grab_focus()

func _prepare_dependency() -> void:
	var payload := {
		"type": %DependencyType.get_item_text(%DependencyType.selected),
		"title": %DependencyTitleEdit.text.strip_edges(),
		"requestedFrom": %RequestedFromEdit.text.strip_edges(),
	}
	var due_at: String = %DependencyDueEdit.text.strip_edges()
	if not due_at.is_empty():
		payload["dueAt"] = due_at
	_begin_action(Model.action_by_id(_pack, "core.request_dependency"), payload)

func _prepare_cancel_dependency() -> void:
	var selected: PackedInt32Array = %DependencyList.get_selected_items()
	if selected.is_empty():
		preparation_failed("Select a pending dependency to cancel.")
		return
	var dependency_id: String = str(%DependencyList.get_item_metadata(selected[0]))
	if not Model.pending_dependency_ids(_campaign).has(dependency_id):
		preparation_failed("Only a pending dependency can be cancelled.")
		return
	_begin_action(Model.action_by_id(_pack, "core.cancel_dependency"), {"dependencyId": dependency_id})

func _prepare_document() -> void:
	_begin_action(Model.submittable_action_for_kind(_pack, "document"), {
		"title": %DocumentTitleEdit.text.strip_edges(),
		"body": %DocumentDraftEdit.text.strip_edges(),
		"kind": "submission",
		"reviewer": %ReviewerEdit.text.strip_edges(),
	})

func _begin_action(action: Dictionary, payload: Dictionary) -> void:
	if action.is_empty():
		preparation_failed("This operation is not available in the active Scenario Pack.")
		return
	for field: Variant in action.get("requiredFields", []):
		if not payload.has(field) or (payload[field] is String and (payload[field] as String).strip_edges().is_empty()):
			preparation_failed("%s is required." % field)
			return
	_pending_action_id = str(action.get("id", ""))
	_pending_commit_action_id = ""
	_pending_payload = payload.duplicate(true)
	_prepared = false
	%ReviewStatus.text = "Preparing %s against authoritative state…" % action.get("label", _pending_action_id)
	%ConfirmButton.disabled = true
	%CancelPendingButton.disabled = false
	prepare_requested.emit(_pending_action_id, _pending_payload)

func _confirm_pending() -> void:
	if not _prepared:
		return
	if _pending_action_id == "core.advance_time":
		advance_requested.emit(int(_pending_payload.get("minutes", 0)))
	else:
		commit_requested.emit(_pending_commit_action_id, _pending_payload.duplicate(true))

func _cancel_pending() -> void:
	_pending_action_id = ""
	_pending_commit_action_id = ""
	_pending_payload.clear()
	_prepared = false
	%ReviewStatus.text = "Operation cancelled without changing authoritative state."
	%ConfirmButton.disabled = true
	%CancelPendingButton.disabled = true
	pending_cancelled.emit()

func _update_clock() -> void:
	var clock: Dictionary = _campaign.get("clock", {})
	%ClockLabel.text = "Simulation time: %s\nMode: %s\nLocation: %s\nAuthoritative version: %s" % [clock.get("ts", "Unknown"), clock.get("mode", "Unknown"), clock.get("location", "Unknown"), _campaign.get("stateVersion", "?")]
	%PrepareAdvanceButton.disabled = _campaign.get("activeScene") is Dictionary

func _update_scene() -> void:
	var active: Variant = _campaign.get("activeScene")
	var has_scene: bool = active is Dictionary
	%SceneSummary.text = "No live scene." if not has_scene else "Live with %s — %s" % [", ".join(PackedStringArray((active as Dictionary).get("participants", []))), (active as Dictionary).get("purpose", "")]
	%Transcript.text = Model.scene_transcript(_campaign)
	%PrepareStartButton.disabled = has_scene or Model.action_for_kind(_pack, "scene").is_empty()
	%PrepareTurnButton.disabled = not has_scene
	%PrepareCloseButton.disabled = not has_scene

func _update_dependencies() -> void:
	%DependencyList.clear()
	var rows := Model.dependency_rows(_campaign)
	var summaries: Array = _campaign.get("dependencySummaries", [])
	for index in rows.size():
		%DependencyList.add_item(rows[index])
		var summary := summaries[index] as Dictionary
		%DependencyList.set_item_metadata(index, summary.get("id", ""))
		%DependencyList.set_item_disabled(index, summary.get("status") != "pending")
	%PrepareDependencyButton.disabled = _campaign.get("activeScene") is Dictionary
	%PrepareCancelDependencyButton.disabled = true

func _update_documents() -> void:
	%DocumentList.clear()
	var rows := Model.document_rows(_campaign)
	var records: Dictionary = _campaign.get("records", {})
	var documents: Array = records.get("documents", [])
	for index in rows.size():
		%DocumentList.add_item(rows[index])
		%DocumentList.set_item_metadata(index, (documents[index] as Dictionary).get("id", ""))
	%DocumentBody.text = "Select a role-safe document to review."
	%PrepareDocumentButton.disabled = Model.submittable_action_for_kind(_pack, "document").is_empty() or _campaign.get("activeScene") is Dictionary

func _show_document(index: int) -> void:
	var document_id: String = str(%DocumentList.get_item_metadata(index))
	%DocumentBody.text = Model.document_body(_campaign, document_id)

func _dependency_selected(index: int) -> void:
	var dependency_id: String = str(%DependencyList.get_item_metadata(index))
	%PrepareCancelDependencyButton.disabled = not Model.pending_dependency_ids(_campaign).has(dependency_id) or _campaign.get("activeScene") is Dictionary
