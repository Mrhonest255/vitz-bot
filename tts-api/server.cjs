/**
 * Local Piper TTS Server
 * Runs Piper binary locally - 100% FREE, no API costs!
 */

const express = require('express');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(express.json());

const PORT = process.env.TTS_PORT || 3004;

// Paths
const PIPER_EXE = path.join(__dirname, 'piper', 'piper', 'piper.exe');
const MODELS_DIR = path.join(__dirname, 'models');

// Voice models
const VOICES = {
  en: path.join(MODELS_DIR, 'en_US-lessac-medium.onnx'),
  sw: path.join(MODELS_DIR, 'sw_CD-lanfrica-medium.onnx')
};

// Check if Piper exists
if (!fs.existsSync(PIPER_EXE)) {
  console.error('❌ Piper executable not found at:', PIPER_EXE);
  console.error('Please download from: https://github.com/rhasspy/piper/releases');
}

// Health check
app.get('/health', (req, res) => {
  const availableVoices = Object.keys(VOICES).filter(v => fs.existsSync(VOICES[v]));
  res.json({ status: 'ok', voices: availableVoices });
});

// TTS endpoint
app.post('/api/tts', async (req, res) => {
  const { text, language = 'en' } = req.body;

  if (!text) {
    return res.status(400).json({ error: 'Missing text parameter' });
  }

  const modelPath = VOICES[language] || VOICES.en;
  
  if (!fs.existsSync(modelPath)) {
    console.error('Voice model not found:', modelPath);
    return res.status(400).json({ error: `Voice not available: ${language}` });
  }

  console.log(`[TTS] Generating audio for: "${text.substring(0, 50)}..." (${language})`);

  try {
    const audioChunks = [];
    
    const piper = spawn(PIPER_EXE, [
      '--model', modelPath,
      '--output_raw'
    ], {
      cwd: path.dirname(PIPER_EXE)
    });

    piper.stdin.write(text);
    piper.stdin.end();

    piper.stdout.on('data', (chunk) => {
      audioChunks.push(chunk);
    });

    piper.stderr.on('data', (data) => {
      // Piper logs to stderr
      console.log(`[Piper] ${data.toString().trim()}`);
    });

    piper.on('close', (code) => {
      if (code !== 0) {
        console.error(`[TTS] Piper exited with code ${code}`);
        return res.status(500).json({ error: 'TTS generation failed' });
      }

      const rawAudio = Buffer.concat(audioChunks);
      
      // Create WAV header (16-bit PCM, 22050 Hz, mono)
      const sampleRate = 22050;
      const wavHeader = createWavHeader(rawAudio.length, sampleRate);
      const wavBuffer = Buffer.concat([wavHeader, rawAudio]);

      console.log(`[TTS] Generated ${wavBuffer.length} bytes of audio`);

      res.set('Content-Type', 'audio/wav');
      res.send(wavBuffer);
    });

    piper.on('error', (err) => {
      console.error('[TTS] Piper error:', err.message);
      res.status(500).json({ error: 'TTS process error' });
    });

  } catch (error) {
    console.error('[TTS] Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// Create WAV header
function createWavHeader(dataLength, sampleRate = 22050, channels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const buffer = Buffer.alloc(44);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataLength, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataLength, 40);

  return buffer;
}

const server = app.listen(PORT, () => {
  console.log(`
╔═══════════════════════════════════════════════════════════════╗
║     LOCAL PIPER TTS SERVER                                    ║
║     100% FREE - No API Costs!                                 ║
║     Port: ${PORT}                                               ║
╚═══════════════════════════════════════════════════════════════╝
  `);
  
  // Check available voices
  Object.entries(VOICES).forEach(([lang, modelPath]) => {
    if (fs.existsSync(modelPath)) {
      console.log(`✓ ${lang.toUpperCase()} voice loaded`);
    } else {
      console.log(`✗ ${lang.toUpperCase()} voice not found`);
    }
  });
  
  console.log('\nReady to accept requests...\n');
});

// Keep server running
server.on('error', (err) => {
  console.error('Server error:', err);
});

process.on('SIGINT', () => {
  console.log('\nShutting down TTS server...');
  server.close();
  process.exit(0);
});
