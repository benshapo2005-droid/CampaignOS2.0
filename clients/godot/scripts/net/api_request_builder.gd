class_name SimulationApiRequestBuilder
extends RefCounted

static func prepare(campaign_id: String, action_id: String) -> Dictionary:
	return {"operation": "prepare", "campaignId": campaign_id, "actionId": action_id}

static func commit(campaign_id: String, expected_version: int, action_id: String, payload: Dictionary, idempotency_key: String) -> Dictionary:
	return {
		"operation": "commit",
		"campaignId": campaign_id,
		"request": {
			"actionId": action_id,
			"expectedVersion": expected_version,
			"idempotencyKey": idempotency_key,
			"confirmed": true,
			"payload": payload.duplicate(true),
		},
	}

static func advance(campaign_id: String, expected_version: int, minutes: int, idempotency_key: String) -> Dictionary:
	return {
		"operation": "advance",
		"campaignId": campaign_id,
		"expectedVersion": expected_version,
		"minutes": minutes,
		"idempotencyKey": idempotency_key,
	}
