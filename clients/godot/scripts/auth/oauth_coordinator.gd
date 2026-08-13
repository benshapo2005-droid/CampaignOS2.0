class_name CloudflareAccessOAuthCoordinator
extends Node

signal sign_in_started()
signal sign_in_succeeded()
signal sign_in_failed(message: String)

const CALLBACK_PORT: int = 43817
const CALLBACK_URI: String = "http://127.0.0.1:43817/callback"
const REQUEST_TIMEOUT_SECONDS: float = 15.0
const CALLBACK_TIMEOUT_MSEC: int = 120000

var session := SimulationOAuthSession.new()
var _resource_url: String = ""
var _expected_resource: String = ""
var _oauth_resource: String = ""
var _discovered_issuer: String = ""
var _authorization_endpoint: String = ""
var _token_endpoint: String = ""
var _client_id: String = ""
var _verifier: String = ""
var _state: String = ""
var _server := TCPServer.new()
var _probe_request: HTTPRequest
var _resource_metadata_request: HTTPRequest
var _authorization_metadata_request: HTTPRequest
var _registration_request: HTTPRequest
var _token_request: HTTPRequest
var _callback_deadline_msec: int = 0

func _ready() -> void:
	_probe_request = _request_node(_on_probe_response)
	_resource_metadata_request = _request_node(_on_resource_metadata_response)
	_authorization_metadata_request = _request_node(_on_authorization_metadata_response)
	_registration_request = _request_node(_on_registration_response)
	_token_request = _request_node(_on_token_response)
	set_process(false)

func configure(api_base_url: String) -> void:
	_expected_resource = api_base_url.trim_suffix("/")
	_resource_url = _expected_resource + "/api/v1/simulation"

func begin_sign_in() -> void:
	_reset_transient_flow()
	if not _is_secure_resource(_resource_url):
		_fail("The API URL must use HTTPS (loopback HTTP is allowed for local development)")
		return
	session.clear()
	sign_in_started.emit()
	var error := _probe_request.request(_resource_url, PackedStringArray(["Accept: application/json"]), HTTPClient.METHOD_GET)
	if error != OK:
		_fail("Unable to discover Cloudflare Access OAuth metadata")

func _on_probe_response(result: int, _response_code: int, headers: PackedStringArray, _body: PackedByteArray) -> void:
	if result != HTTPRequest.RESULT_SUCCESS:
		_fail("The protected API could not be reached for OAuth discovery")
		return
	var metadata_url := extract_resource_metadata_url(headers)
	if metadata_url.is_empty():
		_fail("Cloudflare Access did not advertise RFC 9728 resource metadata")
		return
	if not _is_secure_resource(metadata_url):
		_fail("OAuth resource metadata URL is not secure")
		return
	var error := _resource_metadata_request.request(metadata_url, PackedStringArray(["Accept: application/json"]), HTTPClient.METHOD_GET)
	if error != OK:
		_fail("Unable to fetch OAuth resource metadata")

func _on_resource_metadata_response(result: int, response_code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	var metadata := _json_object(result, response_code, body)
	if metadata.is_empty():
		_fail("OAuth resource metadata was unavailable or malformed")
		return
	var resource: Variant = metadata.get("resource")
	var servers: Variant = metadata.get("authorization_servers")
	if not resource is String or not servers is Array or (servers as Array).is_empty() or not (servers as Array)[0] is String:
		_fail("OAuth resource metadata omitted required fields")
		return
	_oauth_resource = resource as String
	if _oauth_resource.trim_suffix("/") != _expected_resource:
		_fail("OAuth resource metadata does not identify the requested API")
		return
	var issuer: String = str((servers as Array)[0]).trim_suffix("/")
	if not _is_secure_resource(issuer):
		_fail("OAuth authorization server is not secure")
		return
	_discovered_issuer = issuer
	var error := _authorization_metadata_request.request(issuer + "/.well-known/oauth-authorization-server", PackedStringArray(["Accept: application/json"]), HTTPClient.METHOD_GET)
	if error != OK:
		_fail("Unable to fetch OAuth authorization-server metadata")

func _on_authorization_metadata_response(result: int, response_code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	var metadata := _json_object(result, response_code, body)
	if metadata.is_empty() or not _supports_public_pkce(metadata):
		_fail("OAuth server does not support public Authorization Code + S256 clients")
		return
	if str(metadata.get("issuer", "")).trim_suffix("/") != _discovered_issuer:
		_fail("OAuth authorization-server issuer does not match discovery")
		return
	_authorization_endpoint = str(metadata.get("authorization_endpoint", ""))
	_token_endpoint = str(metadata.get("token_endpoint", ""))
	var registration_endpoint := str(metadata.get("registration_endpoint", ""))
	if not _is_secure_resource(_authorization_endpoint) or not _is_secure_resource(_token_endpoint) or not _is_secure_resource(registration_endpoint):
		_fail("OAuth metadata omitted secure authorization, token, or registration endpoints")
		return
	var registration := {
		"redirect_uris": [CALLBACK_URI],
		"token_endpoint_auth_method": "none",
		"grant_types": ["authorization_code"],
		"response_types": ["code"],
		"resource": _oauth_resource,
	}
	var error := _registration_request.request(registration_endpoint, PackedStringArray(["Content-Type: application/json", "Accept: application/json"]), HTTPClient.METHOD_POST, JSON.stringify(registration))
	if error != OK:
		_fail("Unable to register the public OAuth client")

func _on_registration_response(result: int, response_code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	var registration := _json_object(result, response_code, body)
	_client_id = str(registration.get("client_id", ""))
	if _client_id.is_empty():
		_fail("OAuth dynamic client registration failed")
		return
	_verifier = SimulationOAuthSession.generate_verifier()
	while not _starts_alphanumeric(SimulationOAuthSession.pkce_challenge(_verifier)):
		_verifier = SimulationOAuthSession.generate_verifier()
	_state = SimulationOAuthSession.random_state()
	var listen_error := _server.listen(CALLBACK_PORT, "127.0.0.1")
	if listen_error != OK:
		_fail("Unable to open the local OAuth callback")
		return
	var query := authorization_query(_client_id, CALLBACK_URI, SimulationOAuthSession.pkce_challenge(_verifier), _state, _oauth_resource)
	var launch_error := OS.shell_open(_authorization_endpoint + ("&" if "?" in _authorization_endpoint else "?") + query)
	if launch_error != OK:
		_fail("Unable to open the system browser for sign-in")
		return
	_callback_deadline_msec = Time.get_ticks_msec() + CALLBACK_TIMEOUT_MSEC
	set_process(true)

func _process(_delta: float) -> void:
	if _callback_deadline_msec > 0 and Time.get_ticks_msec() >= _callback_deadline_msec:
		_fail("OAuth browser sign-in timed out")
		return
	if not _server.is_connection_available():
		return
	var peer := _server.take_connection()
	peer.set_no_delay(true)
	var started := Time.get_ticks_msec()
	while peer.get_available_bytes() == 0 and Time.get_ticks_msec() - started < 1000:
		OS.delay_msec(10)
	var request_text := peer.get_utf8_string(peer.get_available_bytes())
	var target := request_text.get_slice("\r\n", 0).get_slice(" ", 1)
	var callback := "http://127.0.0.1:%d%s" % [CALLBACK_PORT, target]
	var code := _query_value(callback, "code")
	var returned_state := _query_value(callback, "state")
	peer.put_data("HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nConnection: close\r\n\r\nSimulation OS sign-in received. You can return to the game.".to_utf8_buffer())
	peer.disconnect_from_host()
	_server.stop()
	_callback_deadline_msec = 0
	set_process(false)
	if code.is_empty() or returned_state != _state:
		_fail("OAuth callback validation failed")
		return
	_exchange_code(code)

func _exchange_code(code: String) -> void:
	var form := "grant_type=authorization_code&code=%s&redirect_uri=%s&client_id=%s&code_verifier=%s&resource=%s" % [
		code.uri_encode(), CALLBACK_URI.uri_encode(), _client_id.uri_encode(), _verifier.uri_encode(), _oauth_resource.uri_encode()
	]
	var error := _token_request.request(_token_endpoint, PackedStringArray(["Content-Type: application/x-www-form-urlencoded", "Accept: application/json"]), HTTPClient.METHOD_POST, form)
	if error != OK:
		_fail("Unable to exchange the authorization code")

func _on_token_response(result: int, response_code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	var payload := _json_object(result, response_code, body)
	var access_token: Variant = payload.get("access_token")
	if not access_token is String or (access_token as String).is_empty():
		_fail("OAuth token exchange failed")
		return
	session.install_token(access_token as String, int(payload.get("expires_in", 300)))
	_verifier = ""
	_state = ""
	sign_in_succeeded.emit()

func _request_node(callback: Callable) -> HTTPRequest:
	var request := HTTPRequest.new()
	request.timeout = REQUEST_TIMEOUT_SECONDS
	add_child(request)
	request.request_completed.connect(callback)
	return request

func _reset_transient_flow() -> void:
	if _server.is_listening():
		_server.stop()
	set_process(false)
	_callback_deadline_msec = 0
	_verifier = ""
	_state = ""
	_client_id = ""
	_oauth_resource = ""
	_discovered_issuer = ""

func _fail(message: String) -> void:
	_reset_transient_flow()
	session.clear()
	sign_in_failed.emit(message)

func _json_object(result: int, response_code: int, body: PackedByteArray) -> Dictionary:
	if result != HTTPRequest.RESULT_SUCCESS or response_code < 200 or response_code >= 300:
		return {}
	var parsed: Variant = JSON.parse_string(body.get_string_from_utf8())
	return parsed as Dictionary if parsed is Dictionary else {}

static func extract_resource_metadata_url(headers: PackedStringArray) -> String:
	var pattern := RegEx.new()
	pattern.compile("resource_metadata\\s*=\\s*\"([^\"]+)\"")
	for header: String in headers:
		if header.to_lower().begins_with("www-authenticate:"):
			var matched := pattern.search(header)
			if matched != null:
				return matched.get_string(1)
	return ""

static func authorization_query(client_id: String, redirect_uri: String, challenge: String, state: String, resource: String) -> String:
	return "response_type=code&client_id=%s&redirect_uri=%s&code_challenge=%s&code_challenge_method=S256&state=%s&resource=%s" % [
		client_id.uri_encode(), redirect_uri.uri_encode(), challenge.uri_encode(), state.uri_encode(), resource.uri_encode()
	]

static func _supports_public_pkce(metadata: Dictionary) -> bool:
	return (
		metadata.get("token_endpoint_auth_methods_supported", []) is Array
		and (metadata.get("token_endpoint_auth_methods_supported", []) as Array).has("none")
		and metadata.get("grant_types_supported", []) is Array
		and (metadata.get("grant_types_supported", []) as Array).has("authorization_code")
		and metadata.get("code_challenge_methods_supported", []) is Array
		and (metadata.get("code_challenge_methods_supported", []) as Array).has("S256")
	)

static func _starts_alphanumeric(value: String) -> bool:
	return not value.is_empty() and value[0].to_lower() in "abcdefghijklmnopqrstuvwxyz0123456789"

static func _is_secure_resource(value: String) -> bool:
	return value.begins_with("https://") or value.begins_with("http://127.0.0.1:") or value.begins_with("http://localhost:")

func _query_value(url: String, key: String) -> String:
	var query := url.get_slice("?", 1)
	for pair in query.split("&"):
		if pair.get_slice("=", 0).uri_decode() == key:
			return pair.get_slice("=", 1).uri_decode()
	return ""
