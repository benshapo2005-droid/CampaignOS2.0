extends SceneTree

const DtoDecoder = preload("res://scripts/net/dto_decoder.gd")
const OAuthSession = preload("res://scripts/auth/oauth_session.gd")
const ApiRequestBuilder = preload("res://scripts/net/api_request_builder.gd")
const SimulationState = preload("res://scripts/state/simulation_state.gd")

var failures: int = 0

func _initialize() -> void:
	_test_campaign_list_fixture()
	_test_player_projection_fixture()
	_test_hidden_state_is_rejected()
	_test_unknown_campaign_field_is_rejected()
	_test_typed_error_fixture()
	_test_pkce_rfc_vector()
	_test_commit_requires_refresh_after_disconnect()
	_test_prepare_and_commit_requests()
	if failures == 0:
		print("Godot native tests passed: 8")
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

func _test_typed_error_fixture() -> void:
	var decoded: Dictionary = DtoDecoder.decode_envelope(_fixture("state-conflict-error.json"))
	_expect(decoded.get("ok") == false, "error fixture decodes as failure")
	_expect(decoded.get("code") == "STATE_CONFLICT", "error code is preserved")
	_expect(decoded.get("latestVersion") == 4, "latest authoritative version is preserved")

func _test_pkce_rfc_vector() -> void:
	var verifier := "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	var challenge: String = OAuthSession.pkce_challenge(verifier)
	_expect(challenge == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", "PKCE uses S256")

func _test_commit_requires_refresh_after_disconnect() -> void:
	var state := SimulationState.new()
	state.install_campaign({"campaignId": "cmp-1", "stateVersion": 7})
	state.mark_disconnected()
	_expect(state.can_commit() == false, "disconnect blocks commit")
	state.install_campaign({"campaignId": "cmp-1", "stateVersion": 8})
	_expect(state.can_commit() == true, "authoritative refresh re-enables commit")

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
