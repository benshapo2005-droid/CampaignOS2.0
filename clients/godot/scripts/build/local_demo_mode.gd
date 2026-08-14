class_name LocalDemoMode
extends RefCounted

static func enabled_for_features(features: PackedStringArray) -> bool:
	return features.has("local_demo")

static func runtime_enabled() -> bool:
	return OS.has_feature("local_demo")

static func resolve_api_base_url(local_demo_enabled: bool, configured_url: String, fallback: String) -> String:
	return fallback if local_demo_enabled else configured_url
