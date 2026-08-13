class_name SimulationOAuthSession
extends RefCounted

var _access_token: String = ""
var _expires_at_unix: int = 0

func install_token(access_token: String, expires_in_seconds: int) -> void:
	_access_token = access_token.strip_edges()
	_expires_at_unix = int(Time.get_unix_time_from_system()) + maxi(expires_in_seconds, 0)

func install_local_demo_token() -> void:
	install_token("local-demo", 24 * 60 * 60)

func clear() -> void:
	_access_token = ""
	_expires_at_unix = 0

func has_valid_token() -> bool:
	return not _access_token.is_empty() and int(Time.get_unix_time_from_system()) < _expires_at_unix

func authorization_header() -> String:
	if not has_valid_token():
		return ""
	return "Authorization: Bearer %s" % _access_token

static func generate_verifier() -> String:
	return _base64_url(Crypto.new().generate_random_bytes(32))

static func pkce_challenge(verifier: String) -> String:
	return _base64_url(verifier.sha256_buffer())

static func random_state() -> String:
	return _base64_url(Crypto.new().generate_random_bytes(24))

static func _base64_url(bytes: PackedByteArray) -> String:
	return Marshalls.raw_to_base64(bytes).replace("+", "-").replace("/", "_").replace("=", "")
