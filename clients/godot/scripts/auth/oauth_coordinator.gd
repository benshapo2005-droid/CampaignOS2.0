class_name CloudflareAccessOAuthCoordinator
extends Node

signal sign_in_started()
signal sign_in_succeeded()
signal sign_in_failed(message: String)

@export var authorization_endpoint: String = ""
@export var token_endpoint: String = ""
@export var client_id: String = ""
@export var redirect_uri: String = "http://127.0.0.1:43817/callback"

var session := SimulationOAuthSession.new()
var _verifier: String = ""
var _state: String = ""
var _server := TCPServer.new()
var _token_request: HTTPRequest

func _ready() -> void:
	_token_request = HTTPRequest.new()
	add_child(_token_request)
	_token_request.request_completed.connect(_on_token_response)

func begin_sign_in() -> void:
	if authorization_endpoint.is_empty() or token_endpoint.is_empty() or client_id.is_empty():
		sign_in_failed.emit("Cloudflare Access OAuth metadata is not configured")
		return
	_verifier = SimulationOAuthSession.generate_verifier()
	_state = SimulationOAuthSession.random_state()
	var listen_error := _server.listen(43817, "127.0.0.1")
	if listen_error != OK:
		sign_in_failed.emit("Unable to open the local OAuth callback")
		return
	var query := "response_type=code&client_id=%s&redirect_uri=%s&code_challenge=%s&code_challenge_method=S256&state=%s" % [
		client_id.uri_encode(), redirect_uri.uri_encode(), SimulationOAuthSession.pkce_challenge(_verifier).uri_encode(), _state.uri_encode()
	]
	OS.shell_open(authorization_endpoint + ("&" if "?" in authorization_endpoint else "?") + query)
	set_process(true)
	sign_in_started.emit()

func _process(_delta: float) -> void:
	if not _server.is_connection_available():
		return
	var peer := _server.take_connection()
	peer.set_no_delay(true)
	var started := Time.get_ticks_msec()
	while peer.get_available_bytes() == 0 and Time.get_ticks_msec() - started < 1000:
		OS.delay_msec(10)
	var request_text := peer.get_utf8_string(peer.get_available_bytes())
	var first_line := request_text.get_slice("\r\n", 0)
	var target := first_line.get_slice(" ", 1)
	var callback := "http://127.0.0.1:43817" + target
	var code := _query_value(callback, "code")
	var returned_state := _query_value(callback, "state")
	peer.put_data("HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nConnection: close\r\n\r\nSimulation OS sign-in received. You can return to the game.".to_utf8_buffer())
	peer.disconnect_from_host()
	_server.stop()
	set_process(false)
	if code.is_empty() or returned_state != _state:
		sign_in_failed.emit("OAuth callback validation failed")
		return
	_exchange_code(code)

func _exchange_code(code: String) -> void:
	var form := "grant_type=authorization_code&code=%s&redirect_uri=%s&client_id=%s&code_verifier=%s" % [
		code.uri_encode(), redirect_uri.uri_encode(), client_id.uri_encode(), _verifier.uri_encode()
	]
	var error := _token_request.request(token_endpoint, PackedStringArray(["Content-Type: application/x-www-form-urlencoded", "Accept: application/json"]), HTTPClient.METHOD_POST, form)
	if error != OK:
		sign_in_failed.emit("Unable to exchange authorization code")

func _on_token_response(result: int, response_code: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	if result != HTTPRequest.RESULT_SUCCESS or response_code < 200 or response_code >= 300:
		sign_in_failed.emit("OAuth token exchange failed")
		return
	var parsed: Variant = JSON.parse_string(body.get_string_from_utf8())
	if not parsed is Dictionary:
		sign_in_failed.emit("OAuth server returned malformed JSON")
		return
	var payload := parsed as Dictionary
	var access_token: Variant = payload.get("access_token")
	var expires_in: Variant = payload.get("expires_in", 300)
	if not access_token is String or (access_token as String).is_empty():
		sign_in_failed.emit("OAuth response did not include an access token")
		return
	session.install_token(access_token as String, int(expires_in))
	_verifier = ""
	_state = ""
	sign_in_succeeded.emit()

func _query_value(url: String, key: String) -> String:
	var query := url.get_slice("?", 1)
	for pair in query.split("&"):
		if pair.get_slice("=", 0).uri_decode() == key:
			return pair.get_slice("=", 1).uri_decode()
	return ""
