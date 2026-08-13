class_name ActionReviewView
extends Control

signal prepare_requested()
signal commit_requested(payload: Dictionary)
signal cancelled()

var _prepared: bool = false

func _ready() -> void:
	%PrepareButton.pressed.connect(_on_prepare)
	%ConfirmButton.pressed.connect(_on_confirm)
	%CancelButton.pressed.connect(func() -> void: cancelled.emit())
	%ConfirmButton.disabled = true

func begin(draft: Dictionary = {}) -> void:
	_prepared = false
	%SubjectEdit.text = str(draft.get("subject", ""))
	%BodyEdit.text = str(draft.get("body", ""))
	%ReviewStatus.text = "Prepare the action against the latest authoritative state."
	%PrepareButton.disabled = false
	%ConfirmButton.disabled = true
	%SubjectEdit.editable = true
	%BodyEdit.editable = true
	%SubjectEdit.grab_focus()

func begin_uncertain_retry(draft: Dictionary) -> void:
	begin(draft)
	_prepared = true
	%SubjectEdit.editable = false
	%BodyEdit.editable = false
	%PrepareButton.disabled = true
	%ConfirmButton.disabled = false
	%ReviewStatus.text = "The previous result was lost. Confirm an exact idempotent retry after refresh."
	%ConfirmButton.grab_focus()

func draft_payload() -> Dictionary:
	return {"subject": %SubjectEdit.text.strip_edges(), "body": %BodyEdit.text.strip_edges()}

func preparation_succeeded() -> void:
	_prepared = true
	%ReviewStatus.text = "Prepared. Review the message, then explicitly confirm the send."
	%PrepareButton.disabled = true
	%ConfirmButton.disabled = false
	%ConfirmButton.grab_focus()

func preparation_failed(message: String) -> void:
	_prepared = false
	%ReviewStatus.text = message
	%PrepareButton.disabled = false
	%ConfirmButton.disabled = true
	%SubjectEdit.editable = true
	%BodyEdit.editable = true

func require_refresh(message: String) -> void:
	_prepared = false
	%ReviewStatus.text = message
	%PrepareButton.disabled = false
	%ConfirmButton.disabled = true

func submission_started() -> void:
	%SubjectEdit.editable = false
	%BodyEdit.editable = false
	%PrepareButton.disabled = true
	%ConfirmButton.disabled = true
	%ReviewStatus.text = "Submitting the confirmed action…"

func _on_prepare() -> void:
	if %SubjectEdit.text.strip_edges().is_empty() or %BodyEdit.text.strip_edges().is_empty():
		preparation_failed("Subject and body are required.")
		return
	%ReviewStatus.text = "Preparing…"
	%PrepareButton.disabled = true
	prepare_requested.emit()

func _on_confirm() -> void:
	if _prepared:
		commit_requested.emit(draft_payload())
