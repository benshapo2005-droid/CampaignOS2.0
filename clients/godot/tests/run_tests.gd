extends SceneTree

const DtoDecoder = preload("res://scripts/net/dto_decoder.gd")
const OAuthSession = preload("res://scripts/auth/oauth_session.gd")
const OAuthCoordinator = preload("res://scripts/auth/oauth_coordinator.gd")
const ApiRequestBuilder = preload("res://scripts/net/api_request_builder.gd")
const SimulationState = preload("res://scripts/state/simulation_state.gd")
const ParityWorkspaceModel = preload("res://scripts/ui/parity_workspace_model.gd")
const LocalDemoMode = preload("res://scripts/build/local_demo_mode.gd")
const SignInScene = preload("res://scenes/sign_in.tscn")

var failures: int = 0

func _initialize() -> void:
	_test_campaign_list_fixture()
	_test_versioned_pack_catalog_preserves_exact_reopen_and_default_creation()
	_test_pack_catalog_rejects_hidden_config()
	_test_player_projection_fixture()
	_test_objective_progress_fixture_is_strictly_cached()
	_test_malformed_or_unknown_progress_is_rejected()
	_test_server_only_projection_fields_never_enter_cache()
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
	_test_advance_request()
	_test_general_action_draft_requires_renewed_admission_after_stale_state()
	_test_all_pack_scene_compatibility_and_parity_view_models()
	_test_document_submission_and_dependency_cancellation_compatibility()
	_test_local_demo_gate_is_compile_feature_only()
	_test_local_demo_api_base_is_fixed()
	_test_local_demo_session_is_memory_only_and_expiring()
	_test_local_demo_button_tracks_explicit_configuration()
	if failures == 0:
		print("Godot native tests passed: 26")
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
	var packs: Array = data.get("packs", [])
	_expect(packs.size() == 4, "all four bundled packs are available to the native client")
	if packs.size() == 4:
		var navy: Dictionary = packs[0]
		var actions: Array = navy.get("actions", [])
		_expect(actions.any(func(action: Variant) -> bool: return action is Dictionary and (action as Dictionary).get("id") == "start_call" and (action as Dictionary).get("kind") == "scene"), "Navy JAG scene action is discoverable")

func _test_versioned_pack_catalog_preserves_exact_reopen_and_default_creation() -> void:
	var fixture: Dictionary = _fixture("campaign-list-success.json")
	var raw_packs: Array = (fixture.get("data", {}) as Dictionary).get("packs", [])
	var newer: Dictionary = (raw_packs[3] as Dictionary).duplicate(true)
	newer["version"] = "0.2.0"
	newer["isDefault"] = false
	raw_packs.push_front(newer)
	var decoded: Dictionary = DtoDecoder.decode_campaign_list(fixture)
	_expect(decoded.get("ok") == true, "coexisting pack versions decode with default metadata")
	if decoded.get("ok") != true:
		return
	var state := SimulationState.new()
	state.install_bootstrap((decoded.get("data", {}) as Dictionary).get("packs", []))
	state.install_campaign({"scenarioPackId": "custom-sandbox", "scenarioPackVersion": "0.2.0"})
	_expect(state.packs.size() == 5, "native state retains the full version catalog")
	_expect(state.active_pack().get("version") == "0.2.0", "native exact reopen resolves a non-default installed version")
	var creation_packs: Array = state.creation_packs()
	_expect(creation_packs.size() == 4, "native creation catalog exposes only configured defaults")
	_expect(creation_packs.all(func(pack: Variant) -> bool: return pack is Dictionary and (pack as Dictionary).get("isDefault") == true), "native creation candidates cannot select non-default versions")

func _test_pack_catalog_rejects_hidden_config() -> void:
	var fixture: Dictionary = _fixture("campaign-list-success.json")
	var packs: Array = (fixture.get("data", {}) as Dictionary).get("packs", [])
	(packs[0] as Dictionary)["ai"] = {"systemPrompt": "must stay server-side"}
	var decoded: Dictionary = DtoDecoder.decode_campaign_list(fixture)
	_expect(decoded.get("ok") == false, "native pack catalog rejects hidden AI configuration")
	_expect(decoded.get("code") == "UNSAFE_DTO", "hidden pack configuration uses the unsafe DTO code")

	var malformed_fixture: Dictionary = _fixture("campaign-list-success.json")
	var malformed_packs: Array = (malformed_fixture.get("data", {}) as Dictionary).get("packs", [])
	(malformed_packs[0] as Dictionary)["isDefault"] = "true"
	var malformed: Dictionary = DtoDecoder.decode_campaign_list(malformed_fixture)
	_expect(malformed.get("ok") == false and malformed.get("code") == "MALFORMED_RESPONSE", "native pack default metadata must be boolean")

func _test_player_projection_fixture() -> void:
	var decoded: Dictionary = DtoDecoder.decode_campaign(_fixture("campaign-open-success.json"))
	_expect(decoded.get("ok") == true, "player projection fixture decodes")
	var campaign: Dictionary = (decoded.get("data", {}) as Dictionary).get("campaign", {})
	_expect(campaign.get("campaignId") == "cmp-navy-jag", "player projection preserves campaign identity")
	_expect(campaign.get("stateVersion") == 3, "player projection preserves authoritative version")
	var progress: Dictionary = campaign.get("progress", {})
	_expect(progress.get("status") == "complete" and progress.get("completed") == 0 and progress.get("total") == 0 and (progress.get("objectives", []) as Array).is_empty(), "packs without objectives cache empty complete progress")

func _test_objective_progress_fixture_is_strictly_cached() -> void:
	var decoded: Dictionary = DtoDecoder.decode_campaign(_fixture("objective-progress-success.json"))
	_expect(decoded.get("ok") == true, "objective progress fixture decodes")
	var progress: Dictionary = ((decoded.get("data", {}) as Dictionary).get("campaign", {}) as Dictionary).get("progress", {})
	_expect(progress.get("status") == "in_progress", "progress status is cached")
	_expect(progress.get("completed") == 1 and progress.get("total") == 2, "progress counts are cached")
	var objectives: Array = progress.get("objectives", [])
	_expect(objectives.size() == 2, "safe objective summaries are cached")
	if objectives.size() == 2:
		_expect((objectives[0] as Dictionary).keys().all(func(field: Variant) -> bool: return field in ["id", "title", "description", "playerHint", "status"]), "objective cache contains only explicit safe fields")

func _test_malformed_or_unknown_progress_is_rejected() -> void:
	var unknown_fixture: Dictionary = _fixture("objective-progress-success.json")
	var unknown_progress: Dictionary = ((unknown_fixture.get("data", {}) as Dictionary).get("campaign", {}) as Dictionary).get("progress", {})
	(unknown_progress.get("objectives", [])[0] as Dictionary)["allOf"] = [{"kind": "event_committed", "actionId": "hidden"}]
	var unknown_decoded: Dictionary = DtoDecoder.decode_campaign(unknown_fixture)
	_expect(unknown_decoded.get("ok") == false and unknown_decoded.get("code") == "UNSAFE_DTO", "unknown nested objective fields fail closed")

	var malformed_fixture: Dictionary = _fixture("objective-progress-success.json")
	var malformed_progress: Dictionary = ((malformed_fixture.get("data", {}) as Dictionary).get("campaign", {}) as Dictionary).get("progress", {})
	malformed_progress["completed"] = 3
	var malformed_decoded: Dictionary = DtoDecoder.decode_campaign(malformed_fixture)
	_expect(malformed_decoded.get("ok") == false and malformed_decoded.get("code") == "MALFORMED_RESPONSE", "inconsistent progress counts fail closed")

func _test_server_only_projection_fields_never_enter_cache() -> void:
	var server_fields := {
		"sceneProfiles": [{"responses": ["Future response must stay server-side."]}],
		"scheduledEvents": [{"payload": {"body": "Future payload must stay server-side."}}],
		"actionReceipts": [{"requestFingerprint": "server-only-fingerprint"}],
	}
	for field: String in server_fields:
		var fixture: Dictionary = _fixture("campaign-open-success.json")
		var campaign: Dictionary = (fixture.get("data", {}) as Dictionary).get("campaign", {})
		campaign[field] = server_fields[field]
		var decoded: Dictionary = DtoDecoder.decode_campaign(fixture)
		_expect(decoded.get("ok") == false and decoded.get("code") == "UNSAFE_DTO", "%s is rejected before caching" % field)

	var restricted_fixture: Dictionary = _fixture("campaign-open-success.json")
	var restricted_campaign: Dictionary = (restricted_fixture.get("data", {}) as Dictionary).get("campaign", {})
	var knowledge: Array = restricted_campaign.get("knowledge", [])
	knowledge.append({
		"id": "knowledge-restricted",
		"classification": "RESTRICTED",
		"statement": "Restricted knowledge must stay server-side.",
		"provenance": "server-only",
	})
	var restricted_decoded: Dictionary = DtoDecoder.decode_campaign(restricted_fixture)
	_expect(restricted_decoded.get("ok") == false and restricted_decoded.get("code") == "UNSAFE_DTO", "restricted knowledge is rejected before caching")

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

func _test_advance_request() -> void:
	var advance: Dictionary = ApiRequestBuilder.advance("cmp-1", 9, 60, "clock-1")
	_expect(advance == {"operation": "advance", "campaignId": "cmp-1", "expectedVersion": 9, "minutes": 60, "idempotencyKey": "clock-1"}, "clock request carries authoritative admission fields")

func _test_general_action_draft_requires_renewed_admission_after_stale_state() -> void:
	var state := SimulationState.new()
	state.install_campaign({"campaignId": "cmp-1", "stateVersion": 7})
	state.set_draft({"participant": "Supervisor", "purpose": "Case review"}, "start_call")
	state.begin_submission("scene-stable", 7)
	state.reject_stale_submission()
	_expect(state.draft_action_id == "start_call", "stale state preserves the generalized action draft")
	_expect(state.draft.get("participant") == "Supervisor", "stale state preserves draft fields")
	_expect(state.draft_idempotency_key.is_empty(), "stale state discards prior idempotency admission")
	_expect(state.draft_expected_version == -1, "stale state discards prior expected version")
	_expect(not state.can_commit(), "stale state requires refresh and renewed preparation")

func _test_all_pack_scene_compatibility_and_parity_view_models() -> void:
	var bootstrap: Dictionary = DtoDecoder.decode_campaign_list(_fixture("campaign-list-success.json"))
	var packs: Array = (bootstrap.get("data", {}) as Dictionary).get("packs", [])
	for pack_id: String in ["navy-jag-career", "congressional-office", "diplomatic-crisis", "custom-sandbox"]:
		var pack: Dictionary = ParityWorkspaceModel.pack_by_identity(packs, pack_id, "0.1.0")
		_expect(not pack.is_empty(), "%s pack is available" % pack_id)
		_expect(not ParityWorkspaceModel.action_for_kind(pack, "scene").is_empty(), "%s exposes a native scene entry action" % pack_id)
	var campaign: Dictionary = ((DtoDecoder.decode_campaign(_fixture("campaign-open-success.json")).get("data", {}) as Dictionary).get("campaign", {}) as Dictionary).duplicate(true)
	(campaign.get("dependencySummaries", []) as Array).append({"id": "dep-1", "type": "review", "title": "Review due", "requestedFrom": "Supervisor", "createdAt": "2030-01-01T12:00:00.000Z", "dueAt": null, "status": "pending", "resolvedAt": null})
	(campaign.get("records", {}) as Dictionary).documents.append({"id": "doc-1", "title": "Draft advice", "kind": "memo", "status": "submitted", "version": 1, "body": "Role-safe body", "provenance": "Committed by Alex", "createdAt": "2030-01-01T12:00:00.000Z"})
	_expect(ParityWorkspaceModel.dependency_rows(campaign) == ["Review due — pending — Supervisor"], "dependency view is built from role-safe summaries")
	_expect(ParityWorkspaceModel.document_rows(campaign) == ["Draft advice — submitted — v1"], "document review is built from role-safe records")
	_expect(ParityWorkspaceModel.document_body(campaign, "doc-1") == "Role-safe body", "document selection reveals only the sanitized body")

func _test_document_submission_and_dependency_cancellation_compatibility() -> void:
	var bootstrap: Dictionary = DtoDecoder.decode_campaign_list(_fixture("campaign-list-success.json"))
	var packs: Array = (bootstrap.get("data", {}) as Dictionary).get("packs", [])
	var congress: Dictionary = ParityWorkspaceModel.pack_by_identity(packs, "congressional-office", "0.1.0")
	var diplomatic: Dictionary = ParityWorkspaceModel.pack_by_identity(packs, "diplomatic-crisis", "0.1.0")
	_expect(ParityWorkspaceModel.submittable_action_for_kind(congress, "document").is_empty(), "preparation-only congressional document cannot be submitted")
	_expect(ParityWorkspaceModel.submittable_action_for_kind(diplomatic, "document").get("commitActionId") == "send_cable", "diplomatic document resolves an authoritative submission target")
	var campaign := {
		"dependencySummaries": [
			{"id": "pending-1", "status": "pending"},
			{"id": "resolved-1", "status": "resolved"},
			{"id": "cancelled-1", "status": "cancelled"},
		],
	}
	_expect(ParityWorkspaceModel.pending_dependency_ids(campaign) == ["pending-1"], "only pending dependencies may be offered for cancellation")

func _test_local_demo_gate_is_compile_feature_only() -> void:
	_expect(LocalDemoMode.enabled_for_features(PackedStringArray(["local_demo"])), "local demo feature enables demo entry")
	_expect(not LocalDemoMode.enabled_for_features(PackedStringArray(["windows", "release"])), "ordinary Windows features do not enable demo entry")

func _test_local_demo_api_base_is_fixed() -> void:
	var fallback := "http://127.0.0.1:8788"
	var supplied_override := "https://untrusted.example.invalid"
	_expect(LocalDemoMode.resolve_api_base_url(true, supplied_override, fallback) == fallback, "local demo ignores a supplied API base URL")
	_expect(LocalDemoMode.resolve_api_base_url(false, supplied_override, fallback) == supplied_override, "ordinary exports retain the configured API base URL")

func _test_local_demo_session_is_memory_only_and_expiring() -> void:
	var session := OAuthSession.new()
	session.install_local_demo_token()
	_expect(session.has_valid_token(), "local demo installs an in-memory session token")
	_expect("Bearer local-demo" in session.authorization_header(), "local demo uses an unmistakable non-secret token")
	session.clear()
	_expect(not session.has_valid_token(), "local demo token clears with the session")

func _test_local_demo_button_tracks_explicit_configuration() -> void:
	var sign_in := SignInScene.instantiate()
	root.add_child(sign_in)
	var local_demo_button := sign_in.get_node_or_null("%LocalDemoButton") as Button
	_expect(sign_in.has_method("configure"), "sign-in view supports explicit local demo configuration")
	_expect(local_demo_button != null, "sign-in view includes the local demo button")
	if not sign_in.has_method("configure") or local_demo_button == null:
		sign_in.free()
		return
	_expect(not local_demo_button.visible, "local demo button is hidden by default in the scene")
	_expect(local_demo_button.disabled, "local demo button is disabled by default in the scene")
	sign_in.local_demo_button = local_demo_button
	sign_in.configure(false)
	_expect(not local_demo_button.visible, "local demo button stays hidden when explicitly disabled")
	_expect(local_demo_button.disabled, "local demo button cannot be activated when explicitly disabled")
	sign_in.configure(true)
	_expect(local_demo_button.visible, "local demo button appears when explicitly enabled")
	_expect(not local_demo_button.disabled, "local demo button can be activated when explicitly enabled")
	sign_in.free()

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
