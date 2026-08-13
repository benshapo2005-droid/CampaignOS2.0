class_name SignInView
extends Control

signal sign_in_requested()

@onready var status_label: Label = %StatusLabel
@onready var sign_in_button: Button = %SignInButton

func _ready() -> void:
	sign_in_button.pressed.connect(func() -> void: sign_in_requested.emit())
	sign_in_button.grab_focus()

func show_progress(message: String) -> void:
	status_label.text = message
	sign_in_button.disabled = true

func show_error(message: String) -> void:
	status_label.text = message
	sign_in_button.disabled = false
	sign_in_button.grab_focus()
