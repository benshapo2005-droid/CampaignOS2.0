extends SceneTree

const DtoDecoder = preload("res://scripts/net/dto_decoder.gd")
const OAuthSession = preload("res://scripts/auth/oauth_session.gd")
const OAuthCoordinator = preload("res://scripts/auth/oauth_coordinator.gd")
const ApiRequestBuilder = preload("res://scripts/net/api_request_builder.gd")
const SimulationState = preload("res://scripts/state/simulation_state.gd")

var failures: int = 0

func _initialize() -> void:
	_test_campaign_list_fixture()
	_test_player_projection_fixture()
	_test_hidden_state_is_rejected()
	_test_unknown_campaign_field_is_rejected()
	_test_nested_authoritative_field_is_rejected()
	_test_unknown_nested_field_is_not_cached()
	_test_commit_response_uses_sanitized_campaign()
	_test_typed_error_fixture()
	_test_pkce_rfc_vector()
	_test_managed_oauth_discovery_and_resource_parameter()
	_test_commit_requires_refresh_after_disconnect()
	_test_lost_response_preserves_exact_retry()
	_test_prepare_and_commit_requests()
	if failures == 0:
		print("Godot native tests passed: 13")
		quit(0)
	else:
		push_error("Godot native tests failed: %d" % failures)
		quit(1)

func _test_campaign_list_fixture() -> void:
	var decoded: Dictionary = DtoDecoder.decode_campaign_list(_fixture("campaign-list-success.json"))
	_expect(decoded.get("ok") == true, "campaign list fixture decodes")
	var data: Dictionary = decoded.get("data", {})
	var campaigns: Array = data.get("campaigns", [])
	_expect(campaigns.size() == 1, "campaign list preserves one campaign")
	if campaigns.size() == 1:
		_expect((campaigns[0] as Dictionary).get("scenarioPackVersion") == "0.1.0", "campaign list requires pack version")

func _test_player_projection_fixture() -> void:
	var decoded: Dictionary = DtoDecoder.decode_campaign(_fixture("campaign-open-success.json"))
	_expect(decoded.get("ok") == true, "player projection fixture decodes")
	var campaign: Dictionary = (decoded.get("data", {}) as Dictionary).get("campaign", {})
	_expect(campaign.get("campaignId") == "cmp-navy-jag", "player projection preserves campaign identity")
	_expect(campaign.get("stateVersion") == 3, "player projection preserves authoritative version")

func _test_hidden_state_is_rejected() -> void:
	var fixture: Dictionary = _fixture("campaign-open-success.json")
	var campaign: Dictionary = (fixture.get("data", {}) as Dictionary).get("campaign", {})
	campaign["hiddenGMState"] = {"secret": true}
	var decoded: Dictionary = DtoDecoder.decode_campaign(fixture)
	_expect(decoded.get("ok") == false, "hidden GM state is rejected")
	_expect(decoded.get("code") == "UNSAFE_DTO", "hidden GM state uses the unsafe DTO code")

func _test_unknown_campaign_field_is_rejected() -> void:
	var fixture: Dictionary = _fixture("campaign-open-success.json")
	var campaign: Dictionary = (fixture.get("data", {}) as Dictionary).get("campaign", {})
	campaign["futureServerField"] = {"unknown": true}
	var decoded: Dictionary = DtoDecoder.decode_campaign(fixture)
	_expect(decoded.get("ok") == false, "unknown campaign fields fail closed")
	_expect(decoded.get("code") == "UNSAFE_DTO", "unknown campaign fields use the unsafe DTO code")

func _test_nested_authoritative_field_is_rejected() -> void:
	var fixture: Dictionary = _fixture("campaign-open-success.json")
	var campaign: Dictionary = (fixture.get("data", {}) as Dictionary).get("campaign", {})
	(campaign.get("records", {}) as Dictionary)["messages"] = [{"id": "msg-1", "payload": {"hiddenGMState": "secret"}}]
	var decoded: Dictionary = DtoDecoder.decode_campaign(fixture)
	_expect(decoded.get("ok") == false, "nested authoritative fields fail closed before caching")
	_expect("campaign.records.messages[0].payload.hiddenGMState" in str(decoded.get("message", "")), "unsafe nested path is reported")

func _test_unknown_nested_field_is_not_cached() -> void:
	var fixture: Dictionary = _fixture("campaign-open-success.json")
	var campaign: Dictionary = (fixture.get("data", {}) as Dictionary).get("campaign", {})
	(campaign.get("player", {}) as Dictionary)["futureSecret"] = "must not cache"
	var decoded: Dictionary = DtoDecoder.decode_campaign(fixture)
	_expect(decoded.get("ok") == true, "forward-compatible nested field can be decoded")
	var cached_campaign: Dictionary = (decoded.get("data", {}) as Dictionary).get("campaign", {})
	_expect(not (cached_campaign.get("player", {}) as Dictionary).has("futureSecret"), "unknown nested field is omitted from the sanitized cache")

func _test_commit_response_uses_sanitized_campaign() -> void:
	var opened: Dictionary = _fixture("campaign-open-success.json")
	var campaign: Dictionary = (opened.get("data", {}) as Dictionary).get("campaign", {})
	(campaign.get("player", {}) as Dictionary)["futureSecret"] = "must not cache"
	var response := {
		"apiVersion": "1",
		"requestId": "fixture-commit-1",
		"data": {"campaign": campaign, "receipt": {"idempotencyKey": "idem-1"}},
	}
	var decoded: Dictionary = DtoDecoder.decode_commit(response)
	_expect(decoded.get("ok") == true, "commit response decodes")
	var cached_campaign: Dictionary = (decoded.get("data", {}) as Dictionary).get("campaign", {})
	_expect(not (cached_campaign.get("player", {}) as Dictionary).has("futureSecret"), "commit response cannot bypass the sanitized cache")

func _test_typed_error_fixture() -> void:
	var decoded: Dictionary = DtoDecoder.decode_envelope(_fixture("state-conflict-error.json"))
	_expect(decoded.get("ok") == false, "error fixture decodes as failure")
	_expect(decoded.get("code") == "STATE_CONFLICT", "error code is preserved")
	_expect(decoded.get("latestVersion") == 4, "latest authoritative version is preserved")

func _test_pkce_rfc_vector() -> void:
	var verifier := "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	var challenge: String = OAuthSession.pkce_challenge(verifier)
	_expect(challenge == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", "PKCE uses S256")

func _test_managed_oauth_discovery_and_resource_parameter() -> void:
	var headers := PackedStringArray(['WWW-Authenticate: Bearer resource_metadata="https://game.example/.well-known/oauth-protected-resource"'])
	_expect(OAuthCoordinator.extract_resource_metadata_url(headers) == "https://game.example/.well-known/oauth-protected-resource", "managed OAuth reads RFC 9728 metadata")
	var query: String = OAuthCoordinator.authorization_query("client", "http://127.0.0.1:43817/callback", "challenge", "state", "https://game.example/")
	_expect("code_challenge_method=S256" in query, "managed OAuth requires S256")
	_expect("resource=https%3A%2F%2Fgame.example%2F" in query, "managed OAuth carries the RFC 8707 resource")

func _test_commit_requires_refresh_after_disconnect() -> void:
	var state := SimulationState.new()
	state.install_campaign({"campaignId": "cmp-1", "stateVersion": 7})
	state.mark_disconnected()
	_expect(state.can_commit() == false, "disconnect blocks commit")
	state.install_campaign({"campaignId": "cmp-1", "stateVersion": 8})
	_expect(state.can_commit() == true, "authoritative refresh re-enables commit")

func _test_lost_response_preserves_exact_retry() -> void:
	var state := SimulationState.new()
	state.install_campaign({"campaignId": "cmp-1", "stateVersion": 7})
	state.set_draft({"subject": "Status", "body": "Report"})
	state.begin_submission("idem-stable", 7)
	state.mark_disconnected()
	state.mark_submission_uncertain()
	state.install_campaign({"campaignId": "cmp-1", "stateVersion": 8})
	_expect(state.submission_uncertain, "lost successful response remains explicit after refresh")
	_expect(state.draft_idempotency_key == "idem-stable", "lost response preserves the exact idempotency key")
	_expect(state.draft_expected_version == 7, "lost response preserves the exact expected version")
	_expect(state.can_commit(), "authoritative refresh permits only the explicit exact retry")

func _test_prepare_and_commit_requests() -> void:
	var preparation: Dictionary = ApiRequestBuilder.prepare("cmp-1", "reply_message")
	_expect(preparation == {"operation": "prepare", "campaignId": "cmp-1", "actionId": "reply_message"}, "prepare request is typed")
	var commit: Dictionary = ApiRequestBuilder.commit("cmp-1", 8, "send_message", {"subject": "Status", "body": "Report"}, "idem-1")
	_expect(commit.get("campaignId") == "cmp-1", "commit request carries campaign identity")
	var request: Dictionary = commit.get("request", {})
	_expect(request.get("expectedVersion") == 8, "commit request carries expected version")
	_expect(request.get("idempotencyKey") == "idem-1", "commit request carries idempotency key")
	_expect(request.get("confirmed") == true, "consequential commit is explicitly confirmed")

func _fixture(filename: String) -> Dictionary:
	var file := FileAccess.open("res://tests/fixtures/%s" % filename, FileAccess.READ)
	if file == null:
		_expect(false, "fixture exists: %s" % filename)
		return {}
	var parsed: Variant = JSON.parse_string(file.get_as_text())
	if not parsed is Dictionary:
		_expect(false, "fixture is JSON object: %s" % filename)
		return {}
	return parsed as Dictionary

func _expect(condition: bool, description: String) -> void:
	if condition:
		return
	failures += 1
	push_error("FAIL: %s" % description)
