extends Control

const API_PATH_DEFAULT := "http://127.0.0.1:8788"
const LocalDemoMode = preload("res://scripts/build/local_demo_mode.gd")

@onready var oauth: CloudflareAccessOAuthCoordinator = %OAuthCoordinator
@onready var api: SimulationApiClient = %ApiClient
@onready var sign_in: SignInView = %SignIn
@onready var hub: CampaignHubView = %CampaignHub
@onready var shell: CampaignShellView = %CampaignShell
@onready var review: ActionReviewView = %ActionReview
@onready var workspace: ParityWorkspaceView = %ParityWorkspace
@onready var connection: ConnectionStatusView = %ConnectionStatus
@onready var errors: ErrorPanelView = %ErrorPanel

var state := SimulationState.new()
var preparation: Dictionary = {}
var active_action_surface: String = ""

func _ready() -> void:
	var local_demo_enabled := LocalDemoMode.runtime_enabled()
	var api_base_url := LocalDemoMode.resolve_api_base_url(
		local_demo_enabled,
		_environment("SIMULATION_OS_API_BASE_URL", API_PATH_DEFAULT),
		API_PATH_DEFAULT,
	)
	oauth.configure(api_base_url)
	api.configure(api_base_url, oauth.session)
	sign_in.configure(local_demo_enabled)
	sign_in.sign_in_requested.connect(oauth.begin_sign_in)
	sign_in.local_demo_requested.connect(_start_local_demo)
	oauth.sign_in_started.connect(func() -> void: sign_in.show_progress("Complete sign-in in your browser…"))
	oauth.sign_in_failed.connect(sign_in.show_error)
	oauth.sign_in_succeeded.connect(_on_signed_in)
	api.connection_changed.connect(_on_connection_changed)
	api.request_completed.connect(_on_api_result)
	hub.campaign_selected.connect(api.open_campaign)
	shell.action_review_requested.connect(_show_action_review)
	shell.operations_requested.connect(_show_workspace)
	shell.back_requested.connect(_show_hub)
	review.prepare_requested.connect(_prepare_message)
	review.commit_requested.connect(_commit_message)
	review.cancelled.connect(_show_shell)
	workspace.prepare_requested.connect(_prepare_workspace_action)
	workspace.commit_requested.connect(_commit_workspace_action)
	workspace.advance_requested.connect(_advance_workspace_time)
	workspace.pending_cancelled.connect(state.clear_draft)
	workspace.back_requested.connect(_show_shell)
	_show_only(sign_in)

func _on_signed_in() -> void:
	connection.set_connection(true, "Authenticated; loading campaigns")
	api.list_campaigns()

func _start_local_demo() -> void:
	if not LocalDemoMode.runtime_enabled():
		sign_in.show_error("Local demo is not available in this build.")
		return
	oauth.session.install_local_demo_token()
	_on_signed_in()

func _on_connection_changed(connected: bool, detail: String) -> void:
	connection.set_connection(connected, detail)
	if not connected:
		state.mark_disconnected()

func _on_api_result(kind: String, result: Dictionary) -> void:
	if result.get("ok") != true:
		var message: String = str(result.get("message", "Request failed"))
		if result.get("code") == "AUTHENTICATION_REQUIRED":
			state.mark_disconnected()
			sign_in.show_error("Your sign-in expired. Sign in again; your uncommitted draft is preserved.")
			_show_only(sign_in)
		elif result.get("code") == "STATE_CONFLICT":
			state.reject_stale_submission()
			_action_surface_refresh_required("State changed. Refresh, prepare, and confirm again.")
			api.open_campaign(str(state.campaign.get("campaignId", "")))
		elif (kind == "commit" or kind == "advance") and result.get("code") == "NETWORK_ERROR":
			state.require_refresh()
			state.mark_submission_uncertain()
			_action_surface_refresh_required("The result was lost. Refreshing before an exact idempotent retry.")
			api.open_campaign(str(state.campaign.get("campaignId", "")))
		elif kind == "prepare" or kind == "commit" or kind == "advance":
			_action_surface_failed(message)
			errors.show_error(message)
		else:
			errors.show_error(message)
		return
	var data: Dictionary = result.get("data", {})
	match kind:
		"list":
			state.install_bootstrap(data.get("packs", []))
			hub.install_campaigns(data.get("campaigns", []))
			_show_only(hub)
		"open":
			state.install_campaign(data.get("campaign", {}))
			shell.install_campaign(state.campaign)
			workspace.install(state.campaign, state.active_pack())
			if state.submission_uncertain:
				if active_action_surface == "message":
					review.begin_uncertain_retry(state.draft)
					_show_only(review)
				else:
					workspace.begin_uncertain_retry(state.draft_action_id, state.draft)
					_show_only(workspace)
			elif not state.draft.is_empty():
				if active_action_surface == "message":
					review.begin(state.draft)
					_show_only(review)
				else:
					workspace.begin_preserved_draft(state.draft_action_id, state.draft)
					_show_only(workspace)
			else:
				_show_only(shell)
		"prepare":
			preparation = data.get("preparation", {})
			if active_action_surface == "message":
				review.preparation_succeeded()
			else:
				workspace.preparation_succeeded(preparation)
		"commit", "advance":
			var return_to_workspace: bool = active_action_surface == "workspace"
			state.install_campaign(data.get("campaign", {}))
			state.clear_draft()
			shell.install_campaign(state.campaign)
			workspace.install(state.campaign, state.active_pack())
			if return_to_workspace:
				_show_only(workspace)
			else:
				_show_only(shell)

func _show_action_review() -> void:
	active_action_surface = "message"
	review.begin(state.draft)
	_show_only(review)

func _prepare_message() -> void:
	active_action_surface = "message"
	state.set_draft(review.draft_payload(), "reply_message")
	api.prepare_action(str(state.campaign.get("campaignId", "")), "reply_message")

func _commit_message(payload: Dictionary) -> void:
	if not state.can_commit():
		state.set_draft(payload, "send_message")
		review.require_refresh("Reconnect and refresh before committing this draft.")
		if state.connected and not state.campaign.is_empty():
			api.open_campaign(str(state.campaign.get("campaignId", "")))
		return
	var action: Dictionary = preparation.get("action", {})
	var action_id: String = str(action.get("commitActionId", action.get("actionId", "send_message")))
	state.set_draft(payload, action_id)
	if state.draft_idempotency_key.is_empty():
		state.begin_submission(_new_idempotency_key(), int(state.campaign.get("stateVersion", 0)))
	review.submission_started()
	api.commit_action(str(state.campaign.get("campaignId", "")), state.draft_expected_version, action_id, state.draft, state.draft_idempotency_key)

func _prepare_workspace_action(action_id: String, payload: Dictionary) -> void:
	active_action_surface = "workspace"
	state.set_draft(payload, action_id)
	api.prepare_action(str(state.campaign.get("campaignId", "")), action_id)

func _commit_workspace_action(action_id: String, payload: Dictionary) -> void:
	active_action_surface = "workspace"
	if not state.can_commit():
		state.set_draft(payload, action_id)
		workspace.require_refresh("Reconnect and refresh before committing this operation.")
		if state.connected and not state.campaign.is_empty():
			api.open_campaign(str(state.campaign.get("campaignId", "")))
		return
	state.set_draft(payload, action_id)
	if state.draft_idempotency_key.is_empty():
		state.begin_submission(_new_idempotency_key(), int(state.campaign.get("stateVersion", 0)))
	workspace.submission_started()
	api.commit_action(str(state.campaign.get("campaignId", "")), state.draft_expected_version, action_id, state.draft, state.draft_idempotency_key)

func _advance_workspace_time(minutes: int) -> void:
	active_action_surface = "workspace"
	var payload := {"minutes": minutes}
	state.set_draft(payload, "core.advance_time")
	if not state.can_commit():
		workspace.require_refresh("Reconnect and refresh before advancing authoritative time.")
		if state.connected and not state.campaign.is_empty():
			api.open_campaign(str(state.campaign.get("campaignId", "")))
		return
	if state.draft_idempotency_key.is_empty():
		state.begin_submission(_new_idempotency_key(), int(state.campaign.get("stateVersion", 0)))
	workspace.submission_started()
	api.advance_time(str(state.campaign.get("campaignId", "")), state.draft_expected_version, minutes, state.draft_idempotency_key)

func _show_hub() -> void:
	api.list_campaigns()

func _show_shell() -> void:
	_show_only(shell)

func _show_workspace() -> void:
	active_action_surface = "workspace"
	workspace.install(state.campaign, state.active_pack())
	_show_only(workspace)

func _show_only(view: Control) -> void:
	for candidate: Control in [sign_in, hub, shell, review, workspace]:
		candidate.visible = candidate == view

func _action_surface_refresh_required(message: String) -> void:
	if active_action_surface == "message":
		review.require_refresh(message)
	else:
		workspace.require_refresh(message)

func _action_surface_failed(message: String) -> void:
	if active_action_surface == "message":
		review.preparation_failed(message)
	else:
		workspace.preparation_failed(message)

func _new_idempotency_key() -> String:
	return "%s-%s" % [Time.get_unix_time_from_system(), SimulationOAuthSession.random_state()]

func _environment(name: String, fallback: String) -> String:
	var value := OS.get_environment(name).strip_edges()
	return fallback if value.is_empty() else value
