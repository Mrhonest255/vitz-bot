#!/usr/bin/env python3
"""
Piper TTS API Server
Self-hosted TTS - No rate limits, no API costs!
"""

import os
import io
import wave
import tempfile
from flask import Flask, request, jsonify, send_file
from piper import PiperVoice

app = Flask(__name__)

# Models directory
MODELS_DIR = os.path.join(os.path.dirname(__file__), 'models')

# Load voices on startup
voices = {}

def load_voices():
    """Load all available voice models"""
    global voices
    
    # English voice
    en_model = os.path.join(MODELS_DIR, 'en_US-lessac-medium.onnx')
    if os.path.exists(en_model):
        voices['en'] = PiperVoice.load(en_model)
        print(f"✓ Loaded English voice: {en_model}")
    
    # Swahili voice
    sw_model = os.path.join(MODELS_DIR, 'sw_CD-lanfrica-medium.onnx')
    if os.path.exists(sw_model):
        voices['sw'] = PiperVoice.load(sw_model)
        print(f"✓ Loaded Swahili voice: {sw_model}")
    
    print(f"Total voices loaded: {len(voices)}")

@app.route('/health', methods=['GET'])
def health():
    """Health check endpoint"""
    return jsonify({
        'status': 'ok',
        'voices': list(voices.keys())
    })

@app.route('/voices', methods=['GET'])
def list_voices():
    """List available voices"""
    return jsonify({
        'voices': list(voices.keys()),
        'default': 'en'
    })

@app.route('/tts', methods=['POST'])
def text_to_speech():
    """
    Convert text to speech
    
    Request JSON:
    {
        "text": "Hello world",
        "language": "en" | "sw",
        "speed": 1.0  (optional, 0.5-2.0)
    }
    
    Returns: WAV audio file
    """
    try:
        data = request.get_json()
        
        if not data or 'text' not in data:
            return jsonify({'error': 'Missing text parameter'}), 400
        
        text = data['text']
        language = data.get('language', 'en')
        
        # Get voice
        if language not in voices:
            return jsonify({'error': f'Voice not available: {language}. Available: {list(voices.keys())}'}), 400
        
        voice = voices[language]
        
        # Generate audio
        audio_data = b""
        for audio_chunk in voice.synthesize(text):
            audio_data += audio_chunk.audio_int16_bytes
        
        # Create WAV in memory
        audio_buffer = io.BytesIO()
        with wave.open(audio_buffer, 'wb') as wav_file:
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(voice.config.sample_rate)
            wav_file.writeframes(audio_data)
        
        audio_buffer.seek(0)
        
        return send_file(
            audio_buffer,
            mimetype='audio/wav',
            as_attachment=True,
            download_name='speech.wav'
        )
        
    except Exception as e:
        print(f"TTS Error: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

@app.route('/tts/file', methods=['POST'])
def text_to_speech_file():
    """
    Convert text to speech and save to file
    """
    try:
        data = request.get_json()
        
        if not data or 'text' not in data:
            return jsonify({'error': 'Missing text parameter'}), 400
        
        text = data['text']
        language = data.get('language', 'en')
        output_path = data.get('output_path')
        
        if language not in voices:
            return jsonify({'error': f'Voice not available: {language}'}), 400
        
        voice = voices[language]
        
        # Generate audio
        audio_data = b""
        for audio_chunk in voice.synthesize(text):
            audio_data += audio_chunk.audio_int16_bytes
        
        # Generate output path if not provided
        if not output_path:
            fd, output_path = tempfile.mkstemp(suffix='.wav')
            os.close(fd)
        
        # Write WAV file
        with wave.open(output_path, 'wb') as wav_file:
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(voice.config.sample_rate)
            wav_file.writeframes(audio_data)
        
        # Get file size
        file_size = os.path.getsize(output_path)
        
        return jsonify({
            'success': True,
            'path': output_path,
            'size': file_size
        })
        
    except Exception as e:
        print(f"TTS Error: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({'error': str(e)}), 500

if __name__ == '__main__':
    print("Loading TTS voices...")
    load_voices()
    
    if not voices:
        print("ERROR: No voices loaded! Check models directory.")
        exit(1)
    
    print("\n🎤 Piper TTS API Server")
    print("========================")
    print(f"Available voices: {list(voices.keys())}")
    print("Starting on port 3004...")
    
    app.run(host='0.0.0.0', port=3004, debug=False)
