/**
 * Free Music Service
 * Uses royalty-free music for background
 * Falls back when AI music generation fails or no API key
 */

import fs from 'fs/promises';
import path from 'path';
import axios from 'axios';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('FreeMusic');

// Free music sources (royalty-free)
const FREE_MUSIC_SOURCES = [
  // Pixabay Music API (free, no key needed)
  {
    name: 'pixabay',
    searchUrl: 'https://pixabay.com/api/v2/music/',
    getAudioUrl: (item) => item.audio
  }
];

// Genre to search term mapping
const GENRE_MAPPINGS = {
  cinematic: ['cinematic', 'epic', 'trailer', 'dramatic'],
  electronic: ['electronic', 'edm', 'synth', 'electro'],
  ambient: ['ambient', 'relaxing', 'calm', 'meditation'],
  hiphop: ['hip hop', 'beat', 'rap', 'urban'],
  rock: ['rock', 'guitar', 'band', 'energy'],
  pop: ['pop', 'upbeat', 'happy', 'modern'],
  classical: ['classical', 'orchestra', 'piano', 'violin'],
  jazz: ['jazz', 'saxophone', 'blues', 'swing'],
  lofi: ['lofi', 'chill', 'study', 'beats'],
  motivational: ['motivational', 'inspiring', 'uplifting', 'success']
};

/**
 * Get free background music
 * @param {string} prompt - Description of music
 * @param {object} options - Options
 * @returns {Promise<{path: string, duration: number, source: string}>}
 */
export const getFreeBgMusic = async (prompt, options = {}) => {
  const {
    duration = 60,
    genre = 'cinematic',
    outputDir = config.paths.temp,
    jobId = 'music_' + Date.now()
  } = options;

  logger.info('Getting free background music', { prompt, genre, duration });

  // Determine search term from genre
  const searchTerms = GENRE_MAPPINGS[genre] || GENRE_MAPPINGS.cinematic;
  const searchTerm = searchTerms[Math.floor(Math.random() * searchTerms.length)];

  // Try Pixabay first (most reliable free source)
  try {
    const result = await getPixabayMusic(searchTerm, duration, outputDir, jobId);
    return result;
  } catch (error) {
    logger.warn('Pixabay failed, trying fallback', { error: error.message });
  }

  // Fallback: Use bundled royalty-free music if available
  const bundledPath = path.join(config.paths.assets || './assets', 'music', `${genre}.mp3`);
  try {
    await fs.access(bundledPath);
    logger.info('Using bundled music', { genre });
    return {
      path: bundledPath,
      duration: duration,
      source: 'bundled'
    };
  } catch {
    // No bundled music available - generate a simple beat
    logger.info('Generating synthetic beat', { genre, duration });
    return await generateSyntheticBeat(genre, duration, outputDir, jobId);
  }
};

/**
 * Generate synthetic beat using FFmpeg
 */
const generateSyntheticBeat = async (genre, duration, outputDir, jobId) => {
  const { spawn } = await import('child_process');
  
  const outputPath = path.join(outputDir, `${jobId}_beat.mp3`);
  await fs.mkdir(outputDir, { recursive: true });
  
  // Use simple sine wave tone (Windows compatible)
  // Different frequencies for different moods
  const frequencies = {
    cinematic: 60,
    electronic: 80,
    ambient: 55,
    hiphop: 50,
    rock: 80,
    pop: 70,
    motivational: 65,
    default: 60
  };
  
  const freq = frequencies[genre] || frequencies.default;
  
  return new Promise((resolve, reject) => {
    // Simple sine wave that works on Windows
    const ffmpeg = spawn('ffmpeg', [
      '-f', 'lavfi',
      '-i', `sine=frequency=${freq}:duration=${duration}`,
      '-af', 'volume=0.3,lowpass=f=200',
      '-c:a', 'libmp3lame',
      '-b:a', '128k',
      '-y',
      outputPath
    ]);
    
    let stderr = '';
    ffmpeg.stderr.on('data', (d) => { stderr += d.toString(); });
    
    ffmpeg.on('close', (code) => {
      if (code === 0) {
        logger.info('Synthetic beat generated', { path: outputPath, genre, freq });
        resolve({
          path: outputPath,
          duration: duration,
          source: 'generated-beat'
        });
      } else {
        logger.error('Failed to generate beat', { code, stderr: stderr.slice(-200) });
        reject(new Error('Failed to generate synthetic beat'));
      }
    });
    
    ffmpeg.on('error', reject);
  });
};

/**
 * Get music from Pixabay
 */
const getPixabayMusic = async (searchTerm, duration, outputDir, jobId) => {
  logger.info('Searching Pixabay for music', { searchTerm });

  // Pixabay API (they have a free tier)
  // Note: This requires creating a free account at pixabay.com
  const apiKey = process.env.PIXABAY_API_KEY || ''; // Optional

  // Alternative: Scrape public audio (without API key)
  const searchUrl = apiKey
    ? `https://pixabay.com/api/v2/music/?key=${apiKey}&q=${encodeURIComponent(searchTerm)}&per_page=10`
    : `https://pixabay.com/music/search/${encodeURIComponent(searchTerm)}/`;

  // If no API key, we'll use sample URLs or bundled music
  if (!apiKey) {
    // Use sample cinematic music URLs (CC0/royalty-free)
    const sampleUrls = {
      cinematic: 'https://www.soundjay.com/misc/sounds/epic-cinematic-trailer-7.mp3',
      electronic: 'https://www.soundjay.com/misc/sounds/electronic-technology-7.mp3',
      ambient: 'https://www.soundjay.com/misc/sounds/ambient-loop-1.mp3'
    };

    const genre = Object.keys(sampleUrls).find(g => 
      GENRE_MAPPINGS[g]?.includes(searchTerm)
    ) || 'cinematic';

    throw new Error('No free music API key. Set PIXABAY_API_KEY in .env');
  }

  const response = await axios.get(searchUrl, { timeout: 30000 });
  
  if (!response.data.hits || response.data.hits.length === 0) {
    throw new Error('No music found on Pixabay');
  }

  // Pick a random track that matches duration preference
  const tracks = response.data.hits.filter(t => t.duration >= duration * 0.5);
  const track = tracks.length > 0 
    ? tracks[Math.floor(Math.random() * tracks.length)]
    : response.data.hits[0];

  logger.info('Found track', { 
    title: track.title || 'Unknown',
    duration: track.duration 
  });

  // Download
  const audioUrl = track.audio || track.url;
  const audioResponse = await axios.get(audioUrl, {
    responseType: 'arraybuffer',
    timeout: 120000
  });

  const outputPath = path.join(outputDir, `${jobId}_bgmusic.mp3`);
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, Buffer.from(audioResponse.data));

  return {
    path: outputPath,
    duration: track.duration || duration,
    source: 'pixabay',
    title: track.title
  };
};

/**
 * Generate silent audio track with beats
 * (Fallback when no music sources work)
 */
export const generateSilentTrack = async (duration, outputDir, jobId) => {
  const ffmpegPath = (await import('ffmpeg-static')).default;
  const { execSync } = await import('child_process');

  const outputPath = path.join(outputDir, `${jobId}_silent.mp3`);
  await fs.mkdir(path.dirname(outputPath), { recursive: true });

  // Generate a simple tone-based beat pattern
  const cmd = `"${ffmpegPath}" -f lavfi -i "sine=frequency=440:duration=${duration}" -af "tremolo=f=8:d=0.8" -y "${outputPath}"`;
  
  execSync(cmd, { stdio: 'pipe' });

  return {
    path: outputPath,
    duration: duration,
    source: 'generated'
  };
};
