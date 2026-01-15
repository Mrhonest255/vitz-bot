import axios from 'axios';
import fs from 'fs/promises';
import path from 'path';
import { spawn } from 'child_process';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';
import { retry } from '../../utils/helpers.js';

const logger = createModuleLogger('GoogleTTS');

// ============================================================
// TTS CONFIGURATION
// ============================================================
// TTS_PROVIDER options:
//   'edge'   - Microsoft Edge TTS (FREE, high quality!) - RECOMMENDED
//   'piper'  - Self-hosted Piper TTS (FREE, requires server)
//   'gemini' - Google Gemini TTS (has quota limits)
//   'auto'   - Try Edge first, fallback to Gemini
// ============================================================
const TTS_PROVIDER = process.env.TTS_PROVIDER || 'edge';

// Local Piper TTS API URL
const PIPER_TTS_URL = process.env.PIPER_TTS_URL || 'http://localhost:3004';

// Edge TTS Voice mappings
const EDGE_VOICES = {
  // English voices
  'en': 'en-US-AriaNeural',        // Female, natural
  'en-male': 'en-US-GuyNeural',    // Male, professional
  // Swahili voices
  'sw': 'sw-KE-ZuriNeural',        // Female Swahili (Kenya)
  'sw-male': 'sw-KE-RafikiNeural', // Male Swahili (Kenya)
  // Other languages
  'ar': 'ar-EG-SalmaNeural',
  'fr': 'fr-FR-DeniseNeural',
  'es': 'es-ES-ElviraNeural',
  'pt': 'pt-BR-FranciscaNeural',
  'hi': 'hi-IN-SwaraNeural',
  'zh': 'zh-CN-XiaoxiaoNeural',
};

/**
 * Create WAV header for raw PCM audio data
 * @param {number} dataLength - Length of PCM data
 * @param {number} sampleRate - Sample rate (e.g., 24000)
 * @param {number} channels - Number of channels (1 = mono, 2 = stereo)
 * @param {number} bitsPerSample - Bits per sample (16 for L16)
 * @returns {Buffer} WAV header buffer
 */
const createWavHeader = (dataLength, sampleRate = 24000, channels = 1, bitsPerSample = 16) => {
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const buffer = Buffer.alloc(44);
  
  // RIFF header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataLength, 4);
  buffer.write('WAVE', 8);
  
  // fmt subchunk
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // Subchunk1Size for PCM
  buffer.writeUInt16LE(1, 20); // AudioFormat: 1 = PCM
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  
  // data subchunk
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataLength, 40);
  
  return buffer;
};

// ============================================================
// PIPER TTS - Self-hosted, FREE, NO RATE LIMITS
// ============================================================

/**
 * Generate voiceover using self-hosted Piper TTS
 * @param {string} text - Text to convert to speech
 * @param {object} options - TTS options
 * @returns {Promise<{buffer: Buffer, mimeType: string}>}
 */
const generateVoiceoverPiper = async (text, options = {}) => {
  const { language = 'en' } = options;
  
  // Map language to Piper voice
  const piperLang = language === 'sw' ? 'sw' : 'en';
  
  logger.info('Generating voiceover with Piper TTS (self-hosted)', {
    textLength: text.length,
    language: piperLang
  });
  
  try {
    const response = await axios.post(
      `${PIPER_TTS_URL}/api/tts`,
      { text, language: piperLang },
      {
        headers: { 'Content-Type': 'application/json' },
        responseType: 'arraybuffer',
        timeout: 90000 // 90 second timeout for faster fallback
      }
    );
    
    const audioBuffer = Buffer.from(response.data);
    
    logger.info('Piper TTS generated successfully', { 
      size: audioBuffer.length 
    });
    
    return {
      buffer: audioBuffer,
      mimeType: 'audio/wav'
    };
    
  } catch (error) {
    logger.error('Piper TTS failed', { error: error.message });
    throw error;
  }
};

// ============================================================
// EDGE TTS - Microsoft Edge TTS (FREE, HIGH QUALITY!)
// ============================================================

/**
 * Generate voiceover using Microsoft Edge TTS
 * FREE, no API key needed, high quality voices
 * @param {string} text - Text to convert to speech
 * @param {object} options - TTS options
 * @returns {Promise<{buffer: Buffer, mimeType: string}>}
 */
const generateVoiceoverEdge = async (text, options = {}) => {
  const { language = 'en' } = options;
  
  // Select voice based on language
  let voice = EDGE_VOICES[language] || EDGE_VOICES['en'];
  if (language === 'sw' || language.startsWith('sw')) {
    voice = EDGE_VOICES['sw'];
  }
  
  logger.info('Generating voiceover with Edge TTS', {
    textLength: text.length,
    language,
    voice
  });
  
  // Create temp file for output
  const tempFile = path.join(config.paths.temp, `edge_tts_${Date.now()}.mp3`);
  await fs.mkdir(config.paths.temp, { recursive: true });
  
  return new Promise((resolve, reject) => {
    // Use edge-tts CLI command
    const edgeTts = spawn('edge-tts', [
      '--voice', voice,
      '--text', text,
      '--write-media', tempFile
    ]);
    
    let stderr = '';
    edgeTts.stderr.on('data', (d) => { stderr += d.toString(); });
    
    edgeTts.on('close', async (code) => {
      if (code === 0) {
        try {
          const audioBuffer = await fs.readFile(tempFile);
          // Clean up temp file
          try { await fs.unlink(tempFile); } catch (e) {}
          
          logger.info('Edge TTS generated successfully', { 
            size: audioBuffer.length,
            voice 
          });
          
          resolve({
            buffer: audioBuffer,
            mimeType: 'audio/mpeg'
          });
        } catch (readError) {
          reject(new Error(`Failed to read Edge TTS output: ${readError.message}`));
        }
      } else {
        logger.error('Edge TTS failed', { code, stderr: stderr.slice(-200) });
        reject(new Error(`Edge TTS failed with code ${code}`));
      }
    });
    
    edgeTts.on('error', (err) => {
      logger.error('Edge TTS spawn error', { error: err.message });
      reject(err);
    });
  });
};

// ============================================================
// GOOGLE TEXT-TO-SPEECH via Gemini API
// Using Gemini 2.0 Flash with audio output
// ============================================================

/**
 * Generate voiceover audio from text
 * Provider is selected via TTS_PROVIDER env variable:
 *   - 'edge': Use Microsoft Edge TTS (FREE, recommended!)
 *   - 'piper': Use self-hosted Piper (FREE, requires server)
 *   - 'gemini': Use Gemini TTS (has quota limits)
 *   - 'auto': Try Edge first, fallback to Gemini
 * @param {string} text - Text to convert to speech
 * @param {object} options - TTS options
 * @returns {Promise<{buffer: Buffer, mimeType: string}>}
 */
export const generateVoiceover = async (text, options = {}) => {
  logger.info(`Using TTS provider: ${TTS_PROVIDER}`);
  
  // EDGE TTS - FREE, high quality (RECOMMENDED)
  if (TTS_PROVIDER === 'edge') {
    return await generateVoiceoverEdge(text, options);
  }
  
  // PIPER ONLY - Free, requires self-hosted server
  if (TTS_PROVIDER === 'piper') {
    return await generateVoiceoverPiper(text, options);
  }
  
  // GEMINI ONLY - Has quota limits
  if (TTS_PROVIDER === 'gemini') {
    return await generateVoiceoverGemini(text, options);
  }
  
  // AUTO MODE - Try Edge first, fallback to Gemini
  try {
    return await generateVoiceoverEdge(text, options);
  } catch (error) {
    logger.warn('Edge TTS failed, falling back to Gemini TTS', { 
      error: error.message 
    });
    return await generateVoiceoverGemini(text, options);
  }
};

/**
 * Generate voiceover audio from text using Gemini TTS
 * REALISTIC VOICES from Google AI Studio - Very cheap!
 * @param {string} text - Text to convert to speech
 * @param {object} options - TTS options
 * @returns {Promise<{buffer: Buffer, mimeType: string}>}
 */
const generateVoiceoverGemini = async (text, options = {}) => {
  // Available Gemini TTS Voices (all sound natural/realistic):
  // Aoede  - Female, warm and expressive
  // Charon - Male, deep and authoritative  
  // Fenrir - Male, energetic and dynamic
  // Kore   - Female, clear and professional (DEFAULT)
  // Puck   - Male, friendly and conversational
  const {
    voice = 'Kore',  // Default: Kore (professional female)
    language = 'en-US',
  } = options;
  
  // Select voice based on language
  let selectedVoice = voice;
  if (language === 'sw' || language.startsWith('sw')) {
    // Swahili - use friendly voice
    selectedVoice = 'Puck';  
  }
  
  // Use Gemini 2.5 Flash Preview TTS model (dedicated TTS model)
  const modelName = 'gemini-2.5-flash-preview-tts';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${config.gemini.apiKey}`;
  
  const requestBody = {
    contents: [
      {
        parts: [
          {
            text: text
          }
        ]
      }
    ],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: selectedVoice  // Use selected voice
          }
        }
      }
    }
  };
  
  logger.info('Generating voiceover with Gemini TTS', { 
    textLength: text.length,
    model: modelName,
    voice
  });
  
  try {
    const response = await axios.post(url, requestBody, {
      headers: {
        'Content-Type': 'application/json'
      },
      timeout: 180000 // 3 minute timeout
    });
    
    // Extract audio from response
    const candidates = response.data?.candidates;
    if (!candidates || candidates.length === 0) {
      throw new Error('No candidates in response');
    }
    
    const parts = candidates[0]?.content?.parts;
    if (!parts || parts.length === 0) {
      throw new Error('No content parts in response');
    }
    
    // Find inlineData with audio
    const audioPart = parts.find(p => p.inlineData?.mimeType?.startsWith('audio/'));
    
    if (audioPart) {
      const rawPcmBuffer = Buffer.from(audioPart.inlineData.data, 'base64');
      const mimeType = audioPart.inlineData.mimeType;
      
      // Parse sample rate from mimeType (e.g., "audio/L16;codec=pcm;rate=24000")
      let sampleRate = 24000; // Default
      const rateMatch = mimeType.match(/rate=(\d+)/);
      if (rateMatch) {
        sampleRate = parseInt(rateMatch[1], 10);
      }
      
      // Create proper WAV file with header
      const wavHeader = createWavHeader(rawPcmBuffer.length, sampleRate, 1, 16);
      const audioBuffer = Buffer.concat([wavHeader, rawPcmBuffer]);
      
      logger.info('Voiceover generated successfully', { 
        size: audioBuffer.length,
        rawSize: rawPcmBuffer.length,
        sampleRate,
        mimeType
      });
      
      return {
        buffer: audioBuffer,
        mimeType: 'audio/wav'
      };
    }
    
    // If we get text instead of audio, it's a failure for TTS
    throw new Error('No audio data in Gemini response');
    
  } catch (error) {
    const isQuotaError = error.response?.status === 429 || 
                         error.message?.includes('429') || 
                         error.message?.includes('quota');
    
    const responseData = error.response?.data;
    logger.error('Gemini TTS generation failed', { 
      error: error.message,
      isQuotaError,
      details: responseData 
    });

    // Fallback to Piper TTS if Gemini quota exceeded or other error
    if (TTS_PROVIDER === 'piper') {
      // We already tried Piper and it failed (since generateVoiceover calls Piper first)
      // but if generateVoiceover called us directly as default, we might want to try Piper.
      // However, the current logic in generateVoiceover is: Piper -> Gemini.
      // So if we are here, Gemini failed.
    }

    throw error;
  }
};

/**
 * Generate voiceover for scene narration
 * @param {string} narration - Scene narration text
 * @param {string} jobId - Job ID
 * @param {number} sceneNumber - Scene number
 * @param {object} options - Options
 * @returns {Promise<string>} Path to audio file
 */
export const generateSceneVoiceover = async (narration, jobId, sceneNumber = 1, options = {}) => {
  const outputPath = path.join(config.paths.temp, jobId, `scene_${String(sceneNumber).padStart(2, '0')}_voice.wav`);
  
  logger.info('Generating scene voiceover', { 
    sceneNumber, 
    narrationLength: narration.length 
  });
  
  try {
    // Ensure directory exists
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    
    // Generate audio with retry
    const { buffer, mimeType } = await retry(async () => {
      return await generateVoiceover(narration, options);
    }, 3, 2000);
    
    // Save audio file
    await fs.writeFile(outputPath, buffer);
    
    logger.info('Scene voiceover saved', { 
      sceneNumber, 
      outputPath,
      size: buffer.length
    });
    
    return outputPath;
    
  } catch (error) {
    logger.error('Scene voiceover generation failed', { 
      sceneNumber, 
      error: error.message 
    });
    throw error;
  }
};

/**
 * Generate voiceover for all scenes
 * @param {Array} scenes - Array of scene objects with narration
 * @param {string} jobId - Job ID
 * @param {Function} onProgress - Progress callback
 * @param {object} options - Options including language
 * @returns {Promise<Array<string>>} Array of audio file paths
 */
export const generateAllVoiceovers = async (scenes, jobId, onProgress = null, options = {}) => {
  const audioPaths = [];
  const totalScenes = scenes.length;
  const { language = 'en' } = options;
  
  // Select voice based on language
  // Note: Gemini TTS voices work best with English, but can speak other languages
  const voice = language === 'sw' ? 'Charon' : 'Kore'; // Charon has better multilingual support
  
  logger.info('Starting batch voiceover generation', { jobId, totalScenes, language, voice });
  
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const sceneNumber = i + 1;
    
    // Get narration text from scene
    const narration = scene.narration || scene.voiceover || scene.description || '';
    
    if (!narration || narration.trim().length === 0) {
      logger.warn('Scene has no narration, skipping voiceover', { sceneNumber });
      audioPaths.push(null);
      continue;
    }
    
    try {
      if (onProgress) {
        await onProgress({
          stage: 'generating_voiceover',
          current: sceneNumber,
          total: totalScenes,
          message: `🎤 Generating voiceover ${sceneNumber}/${totalScenes}...`,
        });
      }
      
      const audioPath = await generateSceneVoiceover(narration, jobId, sceneNumber, { voice });
      audioPaths.push(audioPath);
      
      logger.info('Scene voiceover completed', { 
        sceneNumber, 
        progress: `${sceneNumber}/${totalScenes}`,
      });
      
    } catch (error) {
      logger.error('Scene voiceover failed', { 
        sceneNumber, 
        error: error.message 
      });
      
      // Continue with other scenes (silent for this scene)
      audioPaths.push(null);
      
      if (onProgress) {
        await onProgress({
          stage: 'generating_voiceover',
          current: sceneNumber,
          total: totalScenes,
          message: `⚠️ Voiceover ${sceneNumber} failed, will be silent`,
        });
      }
    }
  }
  
  logger.info('Batch voiceover generation completed', { 
    jobId, 
    successful: audioPaths.filter(p => p !== null).length,
    total: totalScenes
  });
  
  return audioPaths;
};

/**
 * Generate full narration as single audio file
 * @param {string} fullNarration - Complete narration text
 * @param {string} jobId - Job ID
 * @param {object} options - Options
 * @returns {Promise<string>} Path to audio file
 */
export const generateFullNarration = async (fullNarration, jobId, options = {}) => {
  const outputPath = path.join(config.paths.temp, jobId, 'full_narration.wav');
  
  logger.info('Generating full narration', { 
    jobId, 
    textLength: fullNarration.length 
  });
  
  try {
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    
    const { buffer } = await retry(async () => {
      return await generateVoiceover(fullNarration, options);
    }, 3, 2000);
    
    await fs.writeFile(outputPath, buffer);
    
    logger.info('Full narration saved', { 
      jobId, 
      outputPath,
      size: buffer.length
    });
    
    return outputPath;
    
  } catch (error) {
    logger.error('Full narration generation failed', { 
      jobId, 
      error: error.message 
    });
    throw error;
  }
};

export default {
  generateVoiceover,
  generateSceneVoiceover,
  generateAllVoiceovers,
  generateFullNarration,
};
