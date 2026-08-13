class_name ConnectionStatusView
extends PanelContainer

func set_connection(connected: bool, detail: String) -> void:
	%ConnectionLabel.text = ("Online — " if connected else "Offline — ") + detail
