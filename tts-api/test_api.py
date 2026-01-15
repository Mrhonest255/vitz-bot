#!/usr/bin/env python3
import requests
import sys

text = sys.argv[1] if len(sys.argv) > 1 else "Hello world, this is a test."
language = sys.argv[2] if len(sys.argv) > 2 else "en"
output = sys.argv[3] if len(sys.argv) > 3 else "/tmp/tts_output.wav"

print(f"Text: {text}")
print(f"Language: {language}")

response = requests.post(
    'http://localhost:3004/tts',
    json={'text': text, 'language': language},
    timeout=60
)

print(f"Status: {response.status_code}")
print(f"Content-Type: {response.headers.get('Content-Type')}")

if response.status_code == 200:
    with open(output, 'wb') as f:
        f.write(response.content)
    print(f"Saved to: {output} ({len(response.content)} bytes)")
else:
    print(f"Error: {response.text}")
