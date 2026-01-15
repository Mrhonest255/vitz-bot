/**
 * Music Video Generator
 * Creates music videos with AI-generated music and images (Gemini)
 * Tries: 1) Hugging Face MusicGen (FREE) 2) MusicGPT 3) Synthetic beat
 */

import path from 'path';
import fs from 'fs/promises';
import { spawn } from 'child_process';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';
import { generateJobId, retry } from '../../utils/helpers.js';
import { generateWithHuggingFace } from '../music/huggingFaceMusic.js';
import { generateMusic } from '../music/musicGptService.js';
import { getFreeBgMusic, generateSilentTrack } from '../music/freeMusicService.js';
import { generateImage } from '../gemini/imageService.js';
import { generateText } from '../gemini/textService.js';

const logger = createModuleLogger('MusicVideoGenerator');

/**
 * Generate a music video
 * @param {string} prompt - Description of the music video
 * @param {object} options - Generation options
 * @returns {Promise<{videoPath: string, duration: number}>}
 */
export const generateMusicVideo = async (prompt, options = {}) => {
  const {
    duration = 60,
    genre = 'cinematic',
    mood = 'dramatic',
    aspectRatio = '9:16',
    style = 'cinematic realism',
    userId = 'unknown',
    onProgress = () => {}
  } = options;

  const jobId = generateJobId();
  const tempDir = path.join(config.paths.temp, jobId);
  await fs.mkdir(tempDir, { recursive: true });

  logger.info('Starting music video generation', {
    jobId,
    prompt: prompt.substring(0, 100),
    duration,
    genre,
    mood,
    aspectRatio
  });

  const startTime = Date.now();
  let currentStep = 0;
  const totalSteps = 5;

  const updateProgress = (step, message) => {
    currentStep = step;
    onProgress({
      step: currentStep,
      totalSteps,
      message,
      percent: Math.round((step / totalSteps) * 100)
    });
  };

  try {
    // ========================================
    // STEP 1: Generate Music (tries FREE options first)
    // ========================================
    updateProgress(1, '🎵 Generating AI music...');
    
    const shortMusicPrompt = `${genre} ${mood} music, ${prompt.substring(0, 100)}`;
    
    let musicResult;
    
    // Try 1: Hugging Face MusicGen (FREE)
    try {
      logger.info('Trying Hugging Face MusicGen (FREE)...', { jobId });
      musicResult = await generateWithHuggingFace(shortMusicPrompt, {
        duration: Math.min(duration, 30), // HF max 30 seconds
        outputDir: tempDir,
        jobId
      });
      logger.info('Hugging Face music generated!', { jobId, source: 'huggingface' });
    } catch (hfError) {
      logger.warn('Hugging Face failed, trying MusicGPT...', { error: hfError.message });
      
      // Try 2: MusicGPT (paid)
      try {
        musicResult = await generateMusic(shortMusicPrompt, {
          duration,
          genre,
          mood,
          outputDir: tempDir,
          jobId
        });
        logger.info('MusicGPT music generated', { jobId, source: 'musicgpt' });
      } catch (aiError) {
        logger.warn('MusicGPT failed, using free beat', { error: aiError.message });
        
        // Try 3: Free background music / synthetic beat
        try {
          musicResult = await getFreeBgMusic(prompt, {
            duration,
            genre,
            outputDir: tempDir,
            jobId
          });
          logger.info('Free beat generated', { jobId, source: musicResult.source });
        } catch (freeError) {
          logger.warn('Free music failed, generating silent track', { error: freeError.message });
          
          // Last resort: silent track
          musicResult = await generateSilentTrack(duration, tempDir, jobId);
        }
      }
    }

    logger.info('Music ready', {
      jobId,
      path: musicResult.path,
      duration: musicResult.duration,
      source: musicResult.source || 'ai'
    });

    // ========================================
    // STEP 2: Calculate Image Timing (Simple)
    // ========================================
    updateProgress(2, '🎼 Planning visuals...');
    
    // Simple beat calculation (4 seconds per image)
    const actualDuration = musicResult.duration || duration;
    const imageInterval = 4; // seconds per image
    const numImages = Math.ceil(actualDuration / imageInterval);
    
    // Create simple sections
    const sections = [];
    for (let i = 0; i < numImages; i++) {
      sections.push({
        startTime: i * imageInterval,
        duration: imageInterval,
        intensity: 0.7
      });
    }

    logger.info('Visual plan created', {
      jobId,
      numImages,
      duration: actualDuration
    });

    // ========================================
    // STEP 3: Generate Visual Prompts for Each Section
    // ========================================
    updateProgress(3, '📝 Creating visual scenes...');

    const visualPrompts = await generateVisualPrompts(prompt, sections, style, genre);
    
    logger.info('Visual prompts generated', {
      jobId,
      promptCount: visualPrompts.length
    });

    // ========================================
    // STEP 4: Generate Images with Gemini
    // ========================================
    updateProgress(4, `🖼️ Generating ${visualPrompts.length} images...`);

    const { width, height } = getResolutionFromAspect(aspectRatio);
    const images = [];

    for (let i = 0; i < visualPrompts.length; i++) {
      const section = sections[i];
      const visualPrompt = visualPrompts[i];
      
      logger.info('Generating section image', {
        jobId,
        section: i + 1,
        of: visualPrompts.length
      });

      try {
        const imageBuffer = await retry(
          () => generateImage(visualPrompt, {
            aspectRatio,
            style
          }),
          3,
          2000
        );

        const imagePath = path.join(tempDir, `section_${String(i + 1).padStart(2, '0')}.png`);
        
        // Ensure we have a proper Buffer
        let finalBuffer = imageBuffer;
        if (imageBuffer instanceof ArrayBuffer) {
          finalBuffer = Buffer.from(imageBuffer);
        } else if (imageBuffer && imageBuffer.buffer) {
          // In case it's wrapped in an object
          finalBuffer = Buffer.from(imageBuffer.buffer);
        } else if (!(imageBuffer instanceof Buffer)) {
          finalBuffer = Buffer.from(imageBuffer);
        }
        
        await fs.writeFile(imagePath, finalBuffer);

        // Use proper section properties (startTime and duration)
        const startTime = section.startTime || 0;
        const sectionDuration = section.duration || imageInterval;
        
        images.push({
          path: imagePath,
          start: startTime,
          end: startTime + sectionDuration,
          duration: sectionDuration
        });

        updateProgress(4, `🖼️ Generated image ${i + 1}/${visualPrompts.length}`);
      } catch (error) {
        logger.error('Failed to generate section image', {
          jobId,
          section: i + 1,
          error: error.message
        });
        // Continue with other images
      }
    }

    if (images.length === 0) {
      throw new Error('No images were generated');
    }

    // ========================================
    // STEP 5: Assemble Video with Music
    // ========================================
    updateProgress(5, '🎬 Assembling music video...');

    const outputPath = path.join(config.paths.output, `${jobId}_musicvideo.mp4`);
    await fs.mkdir(config.paths.output, { recursive: true });

    await assembleMusicVideo({
      images,
      musicPath: musicResult.path,
      outputPath,
      width,
      height,
      totalDuration: actualDuration
    });

    const elapsedTime = ((Date.now() - startTime) / 1000).toFixed(1);
    const stats = await fs.stat(outputPath);

    logger.info('Music video generation complete', {
      jobId,
      outputPath,
      fileSizeMB: (stats.size / (1024 * 1024)).toFixed(2),
      elapsedTime: `${elapsedTime}s`,
      imagesUsed: images.length,
      genre,
      mood
    });

    // Cleanup temp files
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});

    return {
      videoPath: outputPath,
      duration: actualDuration,
      genre,
      mood,
      imagesGenerated: images.length
    };

  } catch (error) {
    logger.error('Music video generation failed', {
      jobId,
      error: error.message,
      stack: error.stack
    });

    // Cleanup on error
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
};

/**
 * Generate visual prompts for each music section
 */
const generateVisualPrompts = async (prompt, sections, style, genre) => {
  const systemPrompt = `You are a music video director creating visual scenes for an AI-generated music video.

The music theme is: "${prompt}"
Genre: ${genre}
Style: ${style}
Number of scenes needed: ${sections.length}

Create a visual description for each scene that:
1. Matches the music theme and genre
2. Creates a visual journey that builds with the music
3. Uses dynamic, cinematic imagery
4. Is suitable for AI image generation

Return ONLY a JSON array with visual prompts. Example:
[
  "A dark silhouette of a dancer against neon city lights, cinematic, dramatic lighting",
  "Abstract waves of color flowing like sound waves, vibrant, energy",
  ...
]`;

  try {
    const response = await generateText(systemPrompt, {
      maxTokens: 4096,
      temperature: 0.8
    });

    // Extract JSON array from response
    const jsonMatch = response.match(/\[[\s\S]*\]/);
    if (jsonMatch) {
      const prompts = JSON.parse(jsonMatch[0]);
      
      // Ensure we have enough prompts
      while (prompts.length < sections.length) {
        prompts.push(prompts[prompts.length - 1] || prompt);
      }
      
      return prompts.slice(0, sections.length);
    }
  } catch (error) {
    logger.error('Failed to generate visual prompts with AI', { error: error.message });
  }

  // Fallback: create simple prompts
  return sections.map((section, i) => {
    const intensity = section.intensity === 'climax' ? 'intense, dramatic' : 'building, atmospheric';
    return `${prompt}, ${genre} music video scene ${i + 1}, ${intensity}, ${style}, 4K, cinematic`;
  });
};

/**
 * Assemble the final music video
 */
const assembleMusicVideo = async ({ images, musicPath, outputPath, width, height, totalDuration }) => {
  return new Promise((resolve, reject) => {
    const fps = 30;
    const inputArgs = [];
    
    // Calculate duration per image if not set
    const defaultDuration = totalDuration / images.length;
    
    // Add all images as inputs with proper duration
    images.forEach((img, i) => {
      // Ensure duration is a valid number, default to calculated value
      let duration = img.duration;
      if (!duration || isNaN(duration) || duration <= 0) {
        duration = defaultDuration;
      }
      // Round to 2 decimal places to avoid floating point issues
      duration = Math.round(duration * 100) / 100;
      
      inputArgs.push('-loop', '1', '-t', String(duration), '-i', img.path);
    });
    
    // Add music input
    inputArgs.push('-i', musicPath);
    
    // Build filter complex for Ken Burns effect + crossfade
    const kenBurnsFilters = [];
    
    images.forEach((img, i) => {
      let duration = img.duration;
      if (!duration || isNaN(duration) || duration <= 0) {
        duration = defaultDuration;
      }
      
      const frames = Math.max(1, Math.floor(duration * fps));
      const zoomDir = i % 2 === 0 ? 'in' : 'out';
      const zoomStart = zoomDir === 'in' ? 1.0 : 1.2;
      const zoomEnd = zoomDir === 'in' ? 1.2 : 1.0;
      
      kenBurnsFilters.push(
        `[${i}:v]scale=${width * 2}:${height * 2},` +
        `zoompan=z='${zoomStart}+(${zoomEnd}-${zoomStart})*on/${frames}':` +
        `x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':` +
        `d=${frames}:s=${width}x${height}:fps=${fps}[v${i}]`
      );
    });
    
    // Concat all video streams
    const concatInputs = images.map((_, i) => `[v${i}]`).join('');
    kenBurnsFilters.push(`${concatInputs}concat=n=${images.length}:v=1:a=0[outv]`);
    
    const filterComplex = kenBurnsFilters.join(';');
    
    const ffmpegArgs = [
      ...inputArgs,
      '-filter_complex', filterComplex,
      '-map', '[outv]',
      '-map', `${images.length}:a`, // Map audio from music file
      '-c:v', 'libx264',
      '-profile:v', 'baseline', // WhatsApp compatibility
      '-level', '3.0',
      '-pix_fmt', 'yuv420p', // Mobile compatibility
      '-preset', 'fast',
      '-crf', '23',
      '-movflags', '+faststart', // Fast start for streaming
      '-c:a', 'aac',
      '-b:a', '128k',
      '-ar', '44100', // Standard audio sample rate
      '-shortest', // End when shortest stream ends
      '-y',
      outputPath
    ];

    logger.info('Starting FFmpeg assembly', { 
      imageCount: images.length,
      totalDuration,
      defaultDuration,
      outputPath 
    });

    const ffmpeg = spawn('ffmpeg', ffmpegArgs);
    
    let stderr = '';
    ffmpeg.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    ffmpeg.on('close', (code) => {
      if (code === 0) {
        logger.info('FFmpeg assembly complete');
        resolve();
      } else {
        logger.error('FFmpeg failed', { code, stderr: stderr.slice(-500) });
        reject(new Error(`FFmpeg exited with code ${code}`));
      }
    });

    ffmpeg.on('error', (error) => {
      reject(error);
    });
  });
};

/**
 * Get resolution from aspect ratio
 */
const getResolutionFromAspect = (aspectRatio) => {
  const resolutions = {
    '9:16': { width: 1080, height: 1920 },  // TikTok/Reels
    '16:9': { width: 1920, height: 1080 },  // YouTube
    '1:1': { width: 1080, height: 1080 },   // Instagram
    '4:3': { width: 1440, height: 1080 }    // Classic
  };
  return resolutions[aspectRatio] || resolutions['9:16'];
};

/**
 * Parse music video command
 */
export const parseMusicVideoCommand = (text) => {
  const genres = getAvailableGenres();
  
  // Extract genre if specified
  let genre = 'cinematic';
  for (const g of genres) {
    if (text.toLowerCase().includes(g)) {
      genre = g;
      break;
    }
  }
  
  // Extract duration
  let duration = 60;
  const durationMatch = text.match(/(\d+)\s*(sec|second|min|minute|dakika|sekunde)/i);
  if (durationMatch) {
    const value = parseInt(durationMatch[1]);
    if (durationMatch[2].startsWith('min') || durationMatch[2].startsWith('dak')) {
      duration = value * 60;
    } else {
      duration = value;
    }
  }
  
  // Limit duration
  duration = Math.min(duration, 180); // Max 3 minutes
  
  return { genre, duration };
};

export default {
  generateMusicVideo,
  parseMusicVideoCommand
};
