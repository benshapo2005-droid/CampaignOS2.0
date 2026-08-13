class_name LocalDemoMode
extends RefCounted

static func enabled_for_features(features: PackedStringArray) -> bool:
	return features.has("local_demo")

static func runtime_enabled() -> bool:
	return OS.has_feature("local_demo")
