/**
 * Hugging Face MusicGen - FREE AI Music Generation
 * Uses Facebook's MusicGen model via Hugging Face Inference API
 */

import axios from 'axios';
import fs from 'fs/promises';
import path from 'path';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('HuggingFaceMusic');

// MusicGen model on Hugging Face
const HF_API_URL = 'https://api-inference.huggingface.co/models/facebook/musicgen-small';

/**
 * Generate music using Hugging Face MusicGen (FREE)
 * @param {string} prompt - Music description
 * @param {object} options - Options
 * @returns {Promise<{path: string, duration: number, source: string}>}
 */
export const generateWithHuggingFace = async (prompt, options = {}) => {
  const {
    duration = 30,
    outputDir = './temp',
    jobId = `hf_${Date.now()}`,
  } = options;

  const hfToken = process.env.HUGGINGFACE_TOKEN || process.env.HF_TOKEN;
  
  logger.info('Generating music with Hugging Face MusicGen (FREE)', { 
    prompt: prompt.substring(0, 80), 
    duration,
    hasToken: !!hfToken
  });

  const headers = {
    'Content-Type': 'application/json',
  };
  
  // Add token if available (recommended for higher rate limits)
  if (hfToken) {
    headers['Authorization'] = `Bearer ${hfToken}`;
  }

  try {
    // MusicGen takes text prompt directly
    const response = await axios.post(HF_API_URL, {
      inputs: prompt,
      parameters: {
        max_new_tokens: Math.min(duration * 50, 1500), // ~30 seconds max
      }
    }, {
      headers,
      responseType: 'arraybuffer',
      timeout: 300000, // 5 minutes - model may need to load
    });

    // Check if model is loading
    if (response.status === 503) {
      logger.info('Model is loading, waiting...');
      // Wait and retry
      await new Promise(resolve => setTimeout(resolve, 20000));
      return generateWithHuggingFace(prompt, options);
    }

    const audioBuffer = Buffer.from(response.data);
    
    // Save to file
    await fs.mkdir(outputDir, { recursive: true });
    const outputPath = path.join(outputDir, `${jobId}_hf_music.wav`);
    await fs.writeFile(outputPath, audioBuffer);

    // Convert to MP3 for smaller size
    const mp3Path = path.join(outputDir, `${jobId}_hf_music.mp3`);
    await convertToMp3(outputPath, mp3Path);

    // Clean up wav
    await fs.unlink(outputPath).catch(() => {});

    const stats = await fs.stat(mp3Path);
    
    logger.info('Hugging Face MusicGen succeeded', { 
      path: mp3Path,
      size: stats.size,
      duration 
    });

    return {
      path: mp3Path,
      duration: duration,
      source: 'huggingface-musicgen',
      size: stats.size,
    };

  } catch (error) {
    // Handle model loading state
    if (error.response?.status === 503) {
      const estimatedTime = error.response?.data?.estimated_time || 20;
      logger.info('Model is loading', { estimatedTime });
      
      await new Promise(resolve => setTimeout(resolve, estimatedTime * 1000));
      return generateWithHuggingFace(prompt, options);
    }

    // Handle rate limiting
    if (error.response?.status === 429) {
      logger.warn('Rate limited by Hugging Face');
      throw new Error('Hugging Face rate limited - try again later');
    }

    logger.error('Hugging Face MusicGen failed', { 
      error: error.message,
      status: error.response?.status 
    });
    throw error;
  }
};

/**
 * Convert WAV to MP3 using FFmpeg
 */
const convertToMp3 = async (inputPath, outputPath) => {
  const { spawn } = await import('child_process');
  
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn('ffmpeg', [
      '-y',
      '-i', inputPath,
      '-c:a', 'libmp3lame',
      '-b:a', '192k',
      '-ar', '44100',
      outputPath
    ]);

    ffmpeg.on('close', (code) => {
      if (code === 0) {
        resolve(outputPath);
      } else {
        reject(new Error(`FFmpeg conversion failed with code ${code}`));
      }
    });

    ffmpeg.on('error', reject);
  });
};

export default {
  generateWithHuggingFace,
};
