class_name SignInView
extends Control

signal sign_in_requested()
signal local_demo_requested()

@onready var status_label: Label = %StatusLabel
@onready var sign_in_button: Button = %SignInButton
@onready var local_demo_button: Button = %LocalDemoButton

func configure(local_demo_enabled: bool) -> void:
	local_demo_button.visible = local_demo_enabled
	local_demo_button.disabled = not local_demo_enabled

func _ready() -> void:
	sign_in_button.pressed.connect(func() -> void: sign_in_requested.emit())
	local_demo_button.pressed.connect(func() -> void: local_demo_requested.emit())
	sign_in_button.grab_focus()

func show_progress(message: String) -> void:
	status_label.text = message
	sign_in_button.disabled = true

func show_error(message: String) -> void:
	status_label.text = message
	sign_in_button.disabled = false
	sign_in_button.grab_focus()
