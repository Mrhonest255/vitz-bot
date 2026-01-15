/**
 * MusicGPT Service
 * Generates AI music using MusicGPT API
 * 
 * API Docs: https://musicgpt.com/api
 * Endpoints:
 * - POST /api/public/v1/MusicAI - Generate music
 * - GET /api/public/v1/byId?conversionType=MUSIC_AI&conversion_id=<ID> - Get result
 */

import axios from 'axios';
import fs from 'fs/promises';
import path from 'path';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('MusicGPT');

// MusicGPT API configuration
const MUSICGPT_API_KEY = process.env.MUSICGPT_API_KEY;
const MUSICGPT_BASE_URL = 'https://api.musicgpt.com/api/public/v1';

/**
 * Generate music with MusicGPT
 * @param {string} prompt - Music description/prompt
 * @param {object} options - Generation options
 * @returns {Promise<{path: string, duration: number}>}
 */
export const generateMusic = async (prompt, options = {}) => {
  const {
    duration = 60,
    genre = 'cinematic',
    mood = 'dramatic',
    tempo = 'medium',
    instrumental = false,  // false = include vocals
    lyrics = '',  // AI will generate if empty but instrumental=false
    outputDir = config.paths.temp,
    jobId = 'music_' + Date.now()
  } = options;

  if (!MUSICGPT_API_KEY) {
    throw new Error('MUSICGPT_API_KEY not configured. Get one from https://musicgpt.com/api');
  }

  logger.info('Generating music with MusicGPT', {
    prompt: prompt.substring(0, 100),
    duration,
    genre,
    mood
  });

  try {
    // Build music style from genre and mood
    const musicStyle = `${genre}, ${mood}, ${tempo} tempo`;
    
    // Truncate prompt to max 280 characters (API limit is 300)
    const truncatedPrompt = prompt.length > 280 ? prompt.substring(0, 280) : prompt;
    
    // Step 1: Create generation request
    // Generate lyrics from prompt if not instrumental
    const autoLyrics = !instrumental && !lyrics ? `[Verse]\n${truncatedPrompt}\n\n[Chorus]\nFeel the rhythm, feel the beat\nMusic flowing through the street` : lyrics;
    
    const createResponse = await axios.post(
      `${MUSICGPT_BASE_URL}/MusicAI`,
      {
        prompt: truncatedPrompt,
        music_style: musicStyle,
        lyrics: autoLyrics,
        make_instrumental: instrumental,
        vocal_only: false,
        voice_id: 'en-US-1',  // English voice
        webhook_url: ''
      },
      {
        headers: {
          'Authorization': MUSICGPT_API_KEY,
          'Content-Type': 'application/json'
        },
        timeout: 60000
      }
    );

    logger.info('MusicGPT generation started', { 
      taskId: createResponse.data.task_id,
      conversionId1: createResponse.data.conversion_id_1,
      conversionId2: createResponse.data.conversion_id_2,
      eta: createResponse.data.eta
    });

    if (!createResponse.data.success) {
      throw new Error(createResponse.data.message || 'MusicGPT generation failed');
    }

    const conversionId = createResponse.data.conversion_id_1;
    const eta = createResponse.data.eta || 120;

    // Wait initial ETA before polling
    logger.info('Waiting for initial ETA', { eta: Math.min(eta, 30) });
    await new Promise(resolve => setTimeout(resolve, Math.min(eta, 30) * 1000));

    // Step 2: Poll for completion using byId endpoint
    const audioUrl = await pollForCompletion(conversionId);

    // Step 3: Download the audio file
    logger.info('Downloading generated music', { audioUrl: audioUrl.substring(0, 100) });
    
    const audioResponse = await axios.get(audioUrl, {
      responseType: 'arraybuffer',
      timeout: 120000
    });

    // Save to file
    const outputPath = path.join(outputDir, `${jobId}_music.mp3`);
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, Buffer.from(audioResponse.data));

    const stats = await fs.stat(outputPath);
    logger.info('Music generated successfully', {
      path: outputPath,
      size: stats.size,
      duration: duration
    });

    return {
      path: outputPath,
      duration: duration,
      genre: genre,
      mood: mood
    };

  } catch (error) {
    logger.error('MusicGPT generation failed', {
      error: error.message,
      response: error.response?.data,
      status: error.response?.status
    });
    throw error;
  }
};

/**
 * Poll for task completion using byId endpoint
 */
const pollForCompletion = async (conversionId) => {
  const maxAttempts = 60; // 5 minutes max (5 seconds per attempt)
  
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 5000)); // Wait 5 seconds
    
    try {
      const statusResponse = await axios.get(
        `${MUSICGPT_BASE_URL}/byId`,
        {
          params: {
            conversionType: 'MUSIC_AI',
            conversion_id: conversionId
          },
          headers: {
            'Authorization': MUSICGPT_API_KEY
          },
          timeout: 30000
        }
      );

      // Log full response structure for debugging
      const data = statusResponse.data;
      
      // Log more details about the response
      logger.info('MusicGPT status check', {
        attempt,
        keys: Object.keys(data),
        conversion: data.conversion ? Object.keys(data.conversion) : null,
        hasSuccess: data.success
      });

      // Check in conversion object (based on keys: ["success","conversion"])
      if (data.conversion) {
        const conv = data.conversion;
        
        // Log conversion details
        if (attempt === 1 || attempt % 10 === 0) {
          logger.info('MusicGPT conversion details', {
            conversionKeys: Object.keys(conv),
            status: conv.status || conv.state,
            progress: conv.progress || conv.percent
          });
        }
        
        // Check for audio URL in conversion object
        // Based on API response: conversion_path_1, conversion_path_2 contain the audio URLs
        const audioUrl = conv.conversion_path_1 || conv.conversion_path_2 ||
                        conv.audio_url || conv.audioUrl || conv.url || 
                        conv.output_url || conv.file_url || conv.result_url || 
                        conv.download_url || conv.mp3_url || conv.audio;
        
        if (audioUrl) {
          logger.info('MusicGPT audio URL found!', { audioUrl: audioUrl.substring(0, 100) });
          return audioUrl;
        }
        
        // Check status
        const status = conv.status || conv.state;
        if (status === 'completed' || status === 'success' || status === 'done' || status === 'finished' || status === 'ready' || status === 'COMPLETED') {
          // Audio should be in conversion_path_1 or conversion_path_2
          if (conv.conversion_path_1) {
            logger.info('MusicGPT audio found in conversion_path_1');
            return conv.conversion_path_1;
          }
          if (conv.conversion_path_2) {
            logger.info('MusicGPT audio found in conversion_path_2');
            return conv.conversion_path_2;
          }
          // Try nested result
          if (conv.result?.url) return conv.result.url;
          if (conv.output?.url) return conv.output.url;
          
          logger.warn('Status completed but no audio URL', { 
            status, 
            conversionPath1: conv.conversion_path_1,
            conversionPath2: conv.conversion_path_2,
            conversionKeys: Object.keys(conv).join(',')
          });
        }
        
        if (status === 'failed' || status === 'error' || status === 'FAILED') {
          throw new Error(`MusicGPT generation failed: ${conv.error || conv.message || 'Unknown error'}`);
        }
      }

      // Also check top-level fields
      const audioUrl = data.audio_url || data.audioUrl || data.url || data.output_url || data.file_url;
      if (audioUrl) {
        return audioUrl;
      }

    } catch (error) {
      if (error.response?.status === 404) {
        logger.info('Result not ready yet, continuing...', { attempt });
        continue;
      }
      logger.warn('Polling error', { attempt, error: error.message });
    }
  }
  
  throw new Error('MusicGPT generation timed out after 5 minutes');
};

/**
 * Analyze music to get beat/rhythm information
 * @param {string} audioPath - Path to audio file
 * @returns {Promise<{bpm: number, beats: number[], sections: object[]}>}
 */
export const analyzeMusicBeats = async (audioPath) => {
  // This would ideally use a beat detection library
  // For now, estimate based on duration
  const duration = await getAudioDuration(audioPath);
  
  // Default to 120 BPM for cinematic music
  const bpm = 120;
  const beatInterval = 60 / bpm; // seconds per beat
  
  const beats = [];
  for (let t = 0; t < duration; t += beatInterval) {
    beats.push(t);
  }
  
  // Create sections (every 10 seconds = new visual section)
  const sectionDuration = 10;
  const sections = [];
  for (let i = 0; i < duration; i += sectionDuration) {
    sections.push({
      start: i,
      end: Math.min(i + sectionDuration, duration),
      intensity: i < duration / 2 ? 'building' : 'climax'
    });
  }
  
  return { bpm, beats, sections, duration };
};

/**
 * Get audio duration using FFprobe
 */
const getAudioDuration = async (audioPath) => {
  const { spawn } = await import('child_process');
  
  return new Promise((resolve, reject) => {
    const ffprobe = spawn('ffprobe', [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      audioPath
    ]);
    
    let output = '';
    ffprobe.stdout.on('data', (data) => {
      output += data.toString();
    });
    
    ffprobe.on('close', (code) => {
      if (code === 0) {
        try {
          const info = JSON.parse(output);
          resolve(parseFloat(info.format.duration) || 60);
        } catch {
          resolve(60);
        }
      } else {
        resolve(60); // Default to 60 seconds
      }
    });
    
    ffprobe.on('error', () => resolve(60));
  });
};

/**
 * Get available genres
 */
export const getAvailableGenres = () => [
  'cinematic',
  'electronic',
  'hip-hop',
  'pop',
  'rock',
  'ambient',
  'classical',
  'jazz',
  'lofi',
  'african',
  'reggae',
  'bongo'
];

/**
 * Get available moods
 */
export const getAvailableMoods = () => [
  'dramatic',
  'happy',
  'sad',
  'energetic',
  'calm',
  'mysterious',
  'romantic',
  'dark',
  'uplifting',
  'nostalgic'
];

export default {
  generateMusic,
  analyzeMusicBeats,
  getAvailableGenres,
  getAvailableMoods
};
