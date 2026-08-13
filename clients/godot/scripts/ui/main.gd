extends Control

const API_PATH_DEFAULT := "http://127.0.0.1:8788"

@onready var oauth: CloudflareAccessOAuthCoordinator = %OAuthCoordinator
@onready var api: SimulationApiClient = %ApiClient
@onready var sign_in: SignInView = %SignIn
@onready var hub: CampaignHubView = %CampaignHub
@onready var shell: CampaignShellView = %CampaignShell
@onready var review: ActionReviewView = %ActionReview
@onready var connection: ConnectionStatusView = %ConnectionStatus
@onready var errors: ErrorPanelView = %ErrorPanel

var state := SimulationState.new()
var preparation: Dictionary = {}

func _ready() -> void:
	var api_base_url := _environment("SIMULATION_OS_API_BASE_URL", API_PATH_DEFAULT)
	oauth.configure(api_base_url)
	api.configure(api_base_url, oauth.session)
	sign_in.sign_in_requested.connect(oauth.begin_sign_in)
	oauth.sign_in_started.connect(func() -> void: sign_in.show_progress("Complete sign-in in your browser…"))
	oauth.sign_in_failed.connect(sign_in.show_error)
	oauth.sign_in_succeeded.connect(_on_signed_in)
	api.connection_changed.connect(_on_connection_changed)
	api.request_completed.connect(_on_api_result)
	hub.campaign_selected.connect(api.open_campaign)
	shell.action_review_requested.connect(_show_action_review)
	shell.back_requested.connect(_show_hub)
	review.prepare_requested.connect(_prepare_message)
	review.commit_requested.connect(_commit_message)
	review.cancelled.connect(_show_shell)
	_show_only(sign_in)

func _on_signed_in() -> void:
	connection.set_connection(true, "Authenticated; loading campaigns")
	api.list_campaigns()

func _on_connection_changed(connected: bool, detail: String) -> void:
	connection.set_connection(connected, detail)
	if not connected:
		state.mark_disconnected()

func _on_api_result(kind: String, result: Dictionary) -> void:
	if result.get("ok") != true:
		var message: String = str(result.get("message", "Request failed"))
		if result.get("code") == "AUTHENTICATION_REQUIRED":
			if kind == "commit":
				state.set_draft(review.draft_payload())
			state.mark_disconnected()
			sign_in.show_error("Your sign-in expired. Sign in again; your uncommitted draft is preserved.")
			_show_only(sign_in)
		elif result.get("code") == "STATE_CONFLICT":
			state.set_draft(review.draft_payload())
			state.require_refresh()
			state.abandon_uncertain_submission()
			review.require_refresh("State changed. Refresh, prepare, and confirm again.")
			api.open_campaign(str(state.campaign.get("campaignId", "")))
		elif kind == "commit" and result.get("code") == "NETWORK_ERROR":
			state.require_refresh()
			state.mark_submission_uncertain()
			review.require_refresh("The result was lost. Refreshing before an exact idempotent retry.")
			api.open_campaign(str(state.campaign.get("campaignId", "")))
		elif kind == "prepare" or kind == "commit":
			review.preparation_failed(message)
			errors.show_error(message)
		else:
			errors.show_error(message)
		return
	var data: Dictionary = result.get("data", {})
	match kind:
		"list":
			hub.install_campaigns(data.get("campaigns", []))
			_show_only(hub)
		"open":
			state.install_campaign(data.get("campaign", {}))
			shell.install_campaign(state.campaign)
			if state.submission_uncertain:
				review.begin_uncertain_retry(state.draft)
				_show_only(review)
			elif not state.draft.is_empty():
				review.begin(state.draft)
				_show_only(review)
			else:
				_show_only(shell)
		"prepare":
			preparation = data.get("preparation", {})
			review.preparation_succeeded()
		"commit":
			state.install_campaign(data.get("campaign", {}))
			state.clear_draft()
			shell.install_campaign(state.campaign)
			_show_only(shell)

func _show_action_review() -> void:
	review.begin(state.draft)
	_show_only(review)

func _prepare_message() -> void:
	api.prepare_action(str(state.campaign.get("campaignId", "")), "reply_message")

func _commit_message(payload: Dictionary) -> void:
	if not state.can_commit():
		state.set_draft(payload)
		review.require_refresh("Reconnect and refresh before committing this draft.")
		if state.connected and not state.campaign.is_empty():
			api.open_campaign(str(state.campaign.get("campaignId", "")))
		return
	state.set_draft(payload)
	if state.draft_idempotency_key.is_empty():
		state.begin_submission(_new_idempotency_key(), int(state.campaign.get("stateVersion", 0)))
	var action: Dictionary = preparation.get("action", {})
	var action_id: String = str(action.get("commitActionId", action.get("actionId", "send_message")))
	review.submission_started()
	api.commit_action(str(state.campaign.get("campaignId", "")), state.draft_expected_version, action_id, state.draft, state.draft_idempotency_key)

func _show_hub() -> void:
	api.list_campaigns()

func _show_shell() -> void:
	_show_only(shell)

func _show_only(view: Control) -> void:
	for candidate: Control in [sign_in, hub, shell, review]:
		candidate.visible = candidate == view

func _new_idempotency_key() -> String:
	return "%s-%s" % [Time.get_unix_time_from_system(), SimulationOAuthSession.random_state()]

func _environment(name: String, fallback: String) -> String:
	var value := OS.get_environment(name).strip_edges()
	return fallback if value.is_empty() else value
