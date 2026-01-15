/**
 * Free Music Service
 * Generates background music using FFmpeg synthetic audio
 * Creates ambient, cinematic, or genre-specific background tracks
 * No API keys needed - 100% local generation
 */

import fs from 'fs/promises';
import path from 'path';
import { spawn } from 'child_process';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('FreeMusic');

// Genre configurations for synthetic music generation
const GENRE_CONFIGS = {
  cinematic: {
    baseFreq: 55,      // Low bass drone
    padFreq: 220,      // Pad frequency
    tremolo: 0.5,      // Slow tremolo for drama
    volume: 0.4,
    description: 'Epic cinematic drone'
  },
  horror: {
    baseFreq: 40,      // Very low, ominous
    padFreq: 110,      // Dissonant pad
    tremolo: 2,        // Fast tremolo for tension
    volume: 0.35,
    description: 'Dark horror atmosphere'
  },
  ambient: {
    baseFreq: 65,      // Warm bass
    padFreq: 330,      // High pad
    tremolo: 0.2,      // Very slow
    volume: 0.3,
    description: 'Calm ambient soundscape'
  },
  romantic: {
    baseFreq: 82,      // Warm mid
    padFreq: 440,      // A4 - pleasant
    tremolo: 0.3,
    volume: 0.35,
    description: 'Soft romantic ambience'
  },
  action: {
    baseFreq: 50,      // Punchy bass
    padFreq: 200,      // Mid tension
    tremolo: 4,        // Fast pulsing
    volume: 0.45,
    description: 'Intense action pulse'
  },
  mystery: {
    baseFreq: 60,      // Mysterious
    padFreq: 180,      // Eerie
    tremolo: 1,        // Medium
    volume: 0.35,
    description: 'Mysterious suspense'
  },
  happy: {
    baseFreq: 110,     // Bright bass
    padFreq: 440,      // Major feel
    tremolo: 0.5,
    volume: 0.4,
    description: 'Upbeat happy mood'
  },
  sad: {
    baseFreq: 55,      // Low and melancholic
    padFreq: 165,      // Minor feel
    tremolo: 0.3,
    volume: 0.3,
    description: 'Melancholic atmosphere'
  },
  documentary: {
    baseFreq: 73,      // Neutral
    padFreq: 293,      // D4
    tremolo: 0.4,
    volume: 0.35,
    description: 'Documentary background'
  },
  lofi: {
    baseFreq: 82,      // Warm
    padFreq: 330,      // E4
    tremolo: 0.6,
    volume: 0.35,
    description: 'Lofi chill vibes'
  }
};

// Keywords to detect mood from story content
const MOOD_KEYWORDS = {
  horror: ['horror', 'fear', 'scary', 'dark', 'death', 'ghost', 'monster', 'nightmare', 'blood', 'kill', 'evil', 'demon', 'curse', 'haunted', 'terror', 'hofu', 'kifo', 'shetani', 'laana', 'giza'],
  romantic: ['love', 'romance', 'heart', 'kiss', 'wedding', 'beautiful', 'together', 'forever', 'passion', 'upendo', 'moyo', 'harusi', 'mapenzi', 'mrembo'],
  action: ['fight', 'battle', 'war', 'attack', 'explosion', 'chase', 'run', 'escape', 'danger', 'enemy', 'hero', 'vita', 'mapambano', 'hatari', 'shujaa'],
  mystery: ['mystery', 'secret', 'hidden', 'strange', 'discover', 'clue', 'detective', 'puzzle', 'unknown', 'siri', 'fumbo', 'ajabu'],
  happy: ['happy', 'joy', 'celebrate', 'laugh', 'fun', 'smile', 'party', 'success', 'victory', 'furaha', 'sherehe', 'ushindi', 'cheka'],
  sad: ['sad', 'cry', 'tears', 'loss', 'goodbye', 'alone', 'lonely', 'grief', 'huzuni', 'machozi', 'kuaga', 'upweke'],
  cinematic: ['epic', 'adventure', 'journey', 'quest', 'legend', 'story', 'tale', 'kingdom', 'empire', 'hadithi', 'safari', 'ufalme'],
  documentary: ['history', 'documentary', 'facts', 'real', 'true', 'actual', 'happened', 'historia', 'ukweli'],
  lofi: ['study', 'relax', 'chill', 'peaceful', 'calm', 'quiet', 'pumzika', 'tulia', 'utulivu']
};

/**
 * Detect mood/genre from story content
 * @param {string} storyText - The story or prompt text
 * @returns {string} Detected genre/mood
 */
export const detectMoodFromStory = (storyText) => {
  if (!storyText) return 'cinematic';
  
  const text = storyText.toLowerCase();
  const moodScores = {};
  
  // Count keyword matches for each mood
  for (const [mood, keywords] of Object.entries(MOOD_KEYWORDS)) {
    moodScores[mood] = 0;
    for (const keyword of keywords) {
      // Count occurrences
      const regex = new RegExp(keyword, 'gi');
      const matches = text.match(regex);
      if (matches) {
        moodScores[mood] += matches.length;
      }
    }
  }
  
  // Find mood with highest score
  let bestMood = 'cinematic';
  let highestScore = 0;
  
  for (const [mood, score] of Object.entries(moodScores)) {
    if (score > highestScore) {
      highestScore = score;
      bestMood = mood;
    }
  }
  
  logger.info('Detected mood from story', { detectedMood: bestMood, score: highestScore });
  return bestMood;
};

/**
 * Generate background music for video
 * @param {object} options - Generation options
 * @returns {Promise<{path: string, duration: number, genre: string}>}
 */
export const generateBackgroundMusic = async (options = {}) => {
  const {
    duration = 60,
    genre = 'cinematic',
    storyText = '',
    outputDir = config.paths.temp,
    jobId = 'music_' + Date.now()
  } = options;

  // Auto-detect mood if storyText provided
  const detectedGenre = storyText ? detectMoodFromStory(storyText) : genre;
  const genreConfig = GENRE_CONFIGS[detectedGenre] || GENRE_CONFIGS.cinematic;

  logger.info('Generating background music', { 
    genre: detectedGenre, 
    duration,
    description: genreConfig.description 
  });

  const outputPath = path.join(outputDir, `${jobId}_bgmusic.mp3`);
  await fs.mkdir(outputDir, { recursive: true });

  try {
    // Generate layered ambient music
    await generateAmbientMusic(outputPath, duration, genreConfig);
    
    // Verify file was created
    const stats = await fs.stat(outputPath);
    
    logger.info('Background music generated', { 
      path: outputPath, 
      genre: detectedGenre,
      size: `${(stats.size / 1024).toFixed(1)}KB`
    });

    return {
      path: outputPath,
      duration: duration,
      genre: detectedGenre,
      description: genreConfig.description
    };
  } catch (error) {
    logger.error('Failed to generate music', { error: error.message });
    throw error;
  }
};

/**
 * Generate ambient music using FFmpeg audio synthesis
 * Creates a layered drone with bass, pad, and subtle modulation
 */
const generateAmbientMusic = async (outputPath, duration, config) => {
  const { baseFreq, padFreq, tremolo, volume } = config;
  
  return new Promise((resolve, reject) => {
    // Complex filter for layered ambient sound:
    // 1. Low bass drone
    // 2. Mid-range pad with slow tremolo
    // 3. High subtle shimmer
    // 4. Mix all layers with reverb-like effect
    
    const filterComplex = [
      // Bass layer - low sine with slow vibrato
      `sine=f=${baseFreq}:d=${duration}[bass]`,
      `[bass]tremolo=f=0.1:d=0.3,lowpass=f=150,volume=0.5[bassout]`,
      
      // Pad layer - main melody tone with tremolo
      `sine=f=${padFreq}:d=${duration}[pad]`,
      `[pad]tremolo=f=${tremolo}:d=0.5,lowpass=f=2000,volume=0.4[padout]`,
      
      // Shimmer layer - high harmonics
      `sine=f=${padFreq * 2}:d=${duration}[shimmer]`,
      `[shimmer]tremolo=f=${tremolo * 0.5}:d=0.3,highpass=f=1000,lowpass=f=4000,volume=0.2[shimmerout]`,
      
      // Sub bass - very low foundation
      `sine=f=${baseFreq / 2}:d=${duration}[sub]`,
      `[sub]lowpass=f=80,volume=0.3[subout]`,
      
      // Mix all layers
      `[bassout][padout][shimmerout][subout]amix=inputs=4:duration=longest[mixed]`,
      
      // Final processing - add warmth and fade
      `[mixed]afade=t=in:st=0:d=2,afade=t=out:st=${duration - 3}:d=3,volume=${volume}[final]`
    ].join(';');

    const ffmpegArgs = [
      '-f', 'lavfi',
      '-i', `anullsrc=channel_layout=stereo:sample_rate=44100`,
      '-filter_complex', filterComplex,
      '-map', '[final]',
      '-t', String(duration),
      '-c:a', 'libmp3lame',
      '-b:a', '192k',
      '-y',
      outputPath
    ];

    const ffmpeg = spawn('ffmpeg', ffmpegArgs);
    
    let stderr = '';
    ffmpeg.stderr.on('data', (d) => { stderr += d.toString(); });
    
    ffmpeg.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        logger.error('FFmpeg music generation failed', { code, stderr: stderr.slice(-500) });
        reject(new Error(`FFmpeg failed with code ${code}`));
      }
    });
    
    ffmpeg.on('error', (err) => {
      logger.error('FFmpeg spawn error', { error: err.message });
      reject(err);
    });
  });
};

/**
 * Get free background music (legacy function for compatibility)
 * @deprecated Use generateBackgroundMusic instead
 */
export const getFreeBgMusic = async (prompt, options = {}) => {
  return generateBackgroundMusic({
    ...options,
    storyText: prompt
  });
};

/**
 * Generate silent/minimal audio track as fallback
 * @param {number} duration - Duration in seconds
 * @param {string} outputDir - Output directory
 * @param {string} jobId - Job identifier
 */
export const generateSilentTrack = async (duration, outputDir, jobId) => {
  const outputPath = path.join(outputDir, `${jobId}_silent.mp3`);
  await fs.mkdir(outputDir, { recursive: true });
  
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn('ffmpeg', [
      '-f', 'lavfi',
      '-i', `anullsrc=channel_layout=stereo:sample_rate=44100`,
      '-t', String(duration),
      '-c:a', 'libmp3lame',
      '-b:a', '128k',
      '-y',
      outputPath
    ]);
    
    ffmpeg.on('close', (code) => {
      if (code === 0) {
        resolve({
          path: outputPath,
          duration: duration,
          source: 'silent'
        });
      } else {
        reject(new Error(`Failed to generate silent track`));
      }
    });
    
    ffmpeg.on('error', reject);
  });
};

export default {
  generateBackgroundMusic,
  detectMoodFromStory,
  getFreeBgMusic,
  generateSilentTrack,
  GENRE_CONFIGS
};