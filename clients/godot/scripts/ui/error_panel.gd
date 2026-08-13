class_name ErrorPanelView
extends PanelContainer

func _ready() -> void:
	%DismissButton.pressed.connect(hide)
	hide()

func show_error(message: String) -> void:
	%ErrorLabel.text = message
	show()
	%DismissButton.grab_focus()
