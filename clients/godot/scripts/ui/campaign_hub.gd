class_name CampaignHubView
extends Control

signal campaign_selected(campaign_id: String)

@onready var campaign_list: VBoxContainer = %CampaignList

func install_campaigns(campaigns: Array) -> void:
	for child in campaign_list.get_children():
		child.queue_free()
	for candidate: Variant in campaigns:
		var campaign := candidate as Dictionary
		var button := Button.new()
		button.text = "%s — version %s" % [campaign.get("title", "Campaign"), campaign.get("stateVersion", "?")]
		button.tooltip_text = "Open %s" % campaign.get("title", "campaign")
		button.alignment = HORIZONTAL_ALIGNMENT_LEFT
		var campaign_id: String = str(campaign.get("id", ""))
		button.pressed.connect(func() -> void: campaign_selected.emit(campaign_id))
		campaign_list.add_child(button)
	if campaign_list.get_child_count() > 0:
		(campaign_list.get_child(0) as Control).grab_focus()
