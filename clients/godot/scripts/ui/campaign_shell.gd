class_name CampaignShellView
extends Control

signal action_review_requested()
signal operations_requested()
signal back_requested()

@onready var title_label: Label = %CampaignTitle
@onready var detail_label: Label = %CampaignDetail

func _ready() -> void:
	%ComposeButton.pressed.connect(func() -> void: action_review_requested.emit())
	%OperationsButton.pressed.connect(func() -> void: operations_requested.emit())
	%BackButton.pressed.connect(func() -> void: back_requested.emit())

func install_campaign(campaign: Dictionary) -> void:
	title_label.text = str(campaign.get("title", "Campaign"))
	var clock: Dictionary = campaign.get("clock", {})
	var player: Dictionary = campaign.get("player", {})
	detail_label.text = "Role: %s\nLocation: %s\nSimulation time: %s\nAuthoritative version: %s" % [
		player.get("roleTitle", "Unknown"), clock.get("location", "Unknown"), clock.get("ts", "Unknown"), campaign.get("stateVersion", "?")
	]
	%ComposeButton.grab_focus()
