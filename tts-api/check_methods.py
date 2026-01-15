#!/usr/bin/env python3
from piper import PiperVoice
v = PiperVoice.load('/root/tts-api/models/en_US-lessac-medium.onnx')
methods = [m for m in dir(v) if not m.startswith('_')]
print("Methods:", methods)
print("\nConfig:", v.config)
