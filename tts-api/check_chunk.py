#!/usr/bin/env python3
from piper import PiperVoice
v = PiperVoice.load('/root/tts-api/models/en_US-lessac-medium.onnx')
chunks = list(v.synthesize("Hello"))
print("Chunk type:", type(chunks[0]))
print("Chunk attrs:", dir(chunks[0]))
print("Chunk:", chunks[0])
