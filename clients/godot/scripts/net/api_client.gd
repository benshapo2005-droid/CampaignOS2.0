class_name SimulationApiClient
extends Node

signal connection_changed(connected: bool, detail: String)
signal request_completed(kind: String, result: Dictionary)

const DtoDecoder = preload("res://scripts/net/dto_decoder.gd")
const RequestBuilder = preload("res://scripts/net/api_request_builder.gd")

@export var base_url: String = "http://127.0.0.1:8788"
var session: SimulationOAuthSession
var _http: HTTPRequest
var _pending_kind: String = ""

func _ready() -> void:
	_http = HTTPRequest.new()
	add_child(_http)
	_http.request_completed.connect(_on_request_completed)

func configure(api_base_url: String, oauth_session: SimulationOAuthSession) -> void:
	base_url = api_base_url.trim_suffix("/")
	session = oauth_session

func list_campaigns() -> void:
	_send("list", HTTPClient.METHOD_GET, "/api/v1/simulation", {})

func open_campaign(campaign_id: String) -> void:
	_send("open", HTTPClient.METHOD_GET, "/api/v1/simulation?campaignId=%s" % campaign_id.uri_encode(), {})

func prepare_action(campaign_id: String, action_id: String) -> void:
	_send("prepare", HTTPClient.METHOD_POST, "/api/v1/simulation", RequestBuilder.prepare(campaign_id, action_id))

func commit_action(campaign_id: String, expected_version: int, action_id: String, payload: Dictionary, idempotency_key: String) -> void:
	_send("commit", HTTPClient.METHOD_POST, "/api/v1/simulation", RequestBuilder.commit(campaign_id, expected_version, action_id, payload, idempotency_key))

func advance_time(campaign_id: String, expected_version: int, minutes: int, idempotency_key: String) -> void:
	_send("advance", HTTPClient.METHOD_POST, "/api/v1/simulation", RequestBuilder.advance(campaign_id, expected_version, minutes, idempotency_key))

func _send(kind: String, method: HTTPClient.Method, path: String, body: Dictionary) -> void:
	if _pending_kind != "":
		request_completed.emit(kind, {"ok": false, "code": "CLIENT_BUSY", "message": "Another request is in progress"})
		return
	if session == null or not session.has_valid_token():
		request_completed.emit(kind, {"ok": false, "code": "AUTHENTICATION_REQUIRED", "message": "Sign in to continue"})
		return
	_pending_kind = kind
	var headers := PackedStringArray(["Accept: application/json", "Content-Type: application/json", session.authorization_header()])
	var encoded_body: String = "" if method == HTTPClient.METHOD_GET else JSON.stringify(body)
	var error: Error = _http.request(base_url + path, headers, method, encoded_body)
	if error != OK:
		_pending_kind = ""
		connection_changed.emit(false, "Unable to start request")
		request_completed.emit(kind, {"ok": false, "code": "NETWORK_ERROR", "message": error_string(error)})

func _on_request_completed(result: int, response_code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	var kind := _pending_kind
	_pending_kind = ""
	if result != HTTPRequest.RESULT_SUCCESS:
		connection_changed.emit(false, "Connection lost")
		request_completed.emit(kind, {"ok": false, "code": "NETWORK_ERROR", "message": "Request failed (%d)" % result})
		return
	connection_changed.emit(true, "Connected")
	var parsed: Variant = JSON.parse_string(body.get_string_from_utf8())
	var decoded: Dictionary
	match kind:
		"list": decoded = DtoDecoder.decode_campaign_list(parsed)
		"open": decoded = DtoDecoder.decode_campaign(parsed)
		"prepare": decoded = DtoDecoder.decode_preparation(parsed)
		"commit", "advance": decoded = DtoDecoder.decode_commit(parsed)
		_: decoded = DtoDecoder.decode_envelope(parsed)
	if response_code < 200 or response_code >= 300:
		if decoded.get("ok") == true:
			decoded = {"ok": false, "code": "HTTP_ERROR", "message": "HTTP %d" % response_code}
	request_completed.emit(kind, decoded)
