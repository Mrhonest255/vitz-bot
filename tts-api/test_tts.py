#!/usr/bin/env python3
from piper import PiperVoice
import wave
import io
import sys

print("Loading voice...")
voice = PiperVoice.load('/root/tts-api/models/en_US-lessac-medium.onnx')
print("Voice loaded!")

text = sys.argv[1] if len(sys.argv) > 1 else "Hello world, this is a test."
output = sys.argv[2] if len(sys.argv) > 2 else "/tmp/test_piper.wav"

print(f"Generating: {text}")

# Collect all audio chunks
audio_data = b""
for audio_chunk in voice.synthesize(text):
    # Use audio_int16_bytes property
    audio_data += audio_chunk.audio_int16_bytes

print(f"Audio data: {len(audio_data)} bytes")

# Write WAV file
with wave.open(output, 'wb') as wav_file:
    wav_file.setnchannels(1)
    wav_file.setsampwidth(2)
    wav_file.setframerate(voice.config.sample_rate)
    wav_file.writeframes(audio_data)

import os
size = os.path.getsize(output)
print(f"Generated: {output} ({size} bytes)")
print(f"Sample rate: {voice.config.sample_rate}")
