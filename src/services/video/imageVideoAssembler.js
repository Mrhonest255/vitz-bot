import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('ImageVideoAssembler');

/**
 * Generate SRT subtitle file from scenes with narration
 * @param {Array} scenes - Array of scene objects with narration
 * @param {Array} durations - Array of durations for each scene
 * @param {string} outputPath - Path to save SRT file
 * @returns {Promise<string>} Path to SRT file
 */
const generateSubtitleFile = async (scenes, durations, outputPath) => {
  let srtContent = '';
  let currentTime = 0;
  let subtitleIndex = 1;
  
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const duration = durations[i] || 6;
    const narration = scene.narration || scene.description || '';
    
    if (!narration.trim()) {
      currentTime += duration;
      continue;
    }
    
    // Format time as HH:MM:SS,mmm
    const formatTime = (seconds) => {
      const h = Math.floor(seconds / 3600);
      const m = Math.floor((seconds % 3600) / 60);
      const s = Math.floor(seconds % 60);
      const ms = Math.floor((seconds % 1) * 1000);
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
    };
    
    // Split narration into shorter chunks for better readability
    // Max 30 chars per line, max 2 lines per subtitle block
    const words = narration.split(' ');
    let chunks = [];
    let currentChunk = '';
    
    for (const word of words) {
      const testLine = (currentChunk + ' ' + word).trim();
      if (testLine.length > 30) {
        if (currentChunk) chunks.push(currentChunk.trim());
        currentChunk = word;
      } else {
        currentChunk = testLine;
      }
    }
    if (currentChunk) chunks.push(currentChunk.trim());
    
    // Group chunks into pairs (2 lines per subtitle)
    const subtitleBlocks = [];
    for (let j = 0; j < chunks.length; j += 2) {
      const block = chunks.slice(j, j + 2);
      subtitleBlocks.push(block.join('\n'));
    }
    
    // Calculate timing for each subtitle block within the scene
    const blockDuration = duration / subtitleBlocks.length;
    
    for (let j = 0; j < subtitleBlocks.length; j++) {
      const blockStart = currentTime + (j * blockDuration);
      const blockEnd = currentTime + ((j + 1) * blockDuration) - 0.1; // Small gap between blocks
      
      srtContent += `${subtitleIndex}\n`;
      srtContent += `${formatTime(blockStart)} --> ${formatTime(blockEnd)}\n`;
      srtContent += `${subtitleBlocks[j]}\n\n`;
      subtitleIndex++;
    }
    
    currentTime += duration;
  }
  
  await fs.writeFile(outputPath, srtContent, 'utf-8');
  logger.info('Subtitle file generated', { outputPath, sceneCount: scenes.length, subtitleBlocks: subtitleIndex - 1 });
  
  return outputPath;
};

/**
 * Burn subtitles into video using FFmpeg
 * @param {string} videoPath - Input video path
 * @param {string} subtitlePath - SRT subtitle file path
 * @param {string} outputPath - Output video path
 * @param {string} aspectRatio - '9:16' or '16:9'
 * @returns {Promise<string>} Output video path
 */
const burnSubtitles = async (videoPath, subtitlePath, outputPath, aspectRatio = '9:16') => {
  // Subtitle styling - SMALLER, positioned at very bottom
  // Designed to NOT cover the main image/content
  const fontSize = aspectRatio === '16:9' ? 14 : 16;  // Much smaller font
  const marginV = aspectRatio === '16:9' ? 15 : 25;   // Very close to bottom edge
  const outline = 1.5;  // Thinner outline
  const shadow = 1;     // Light shadow
  
  // Escape path for Windows (double backslashes and colons)
  const escapedSubPath = subtitlePath
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:');
  
  // ASS/SSA style - Clean, minimal design that doesn't obstruct video
  const styleOptions = [
    'FontName=Arial',                 // Clean font (not bold)
    `FontSize=${fontSize}`,           // Smaller font size
    'PrimaryColour=&H00FFFFFF',       // White text
    'OutlineColour=&H00000000',       // Black outline
    'BackColour=&H00000000',          // No background (transparent)
    'Bold=0',                         // Not bold
    `Outline=${outline}`,             // Thin outline
    `Shadow=${shadow}`,               // Light shadow
    `MarginV=${marginV}`,             // Very bottom
    'MarginL=20',                     // Smaller margins
    'MarginR=20',
    'Alignment=2',                    // Bottom center
    'BorderStyle=1'                   // Outline only, no box
  ].join(',');
  
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-i', videoPath,
      '-vf', `subtitles='${escapedSubPath}':force_style='${styleOptions}'`,
      '-c:v', 'libx264',
      '-c:a', 'copy',
      '-preset', 'fast',
      '-crf', '23',
      outputPath
    ];
    
    logger.info('Burning subtitles into video', { videoPath, subtitlePath, outputPath });
    
    const ffmpeg = spawn('ffmpeg', args);
    
    let stderr = '';
    ffmpeg.stderr.on('data', (data) => {
      stderr += data.toString();
    });
    
    ffmpeg.on('close', (code) => {
      if (code === 0) {
        logger.info('Subtitles burned successfully', { outputPath });
        resolve(outputPath);
      } else {
        logger.warn('Subtitle burning failed, using original video', { code, stderr: stderr.slice(-300) });
        // Fallback: return original video if subtitle burning fails
        resolve(videoPath);
      }
    });
    
    ffmpeg.on('error', (err) => {
      logger.warn('Subtitle burning error, using original video', { error: err.message });
      resolve(videoPath);
    });
  });
};

/**
 * Get audio duration using FFprobe
 * @param {string} audioPath - Path to audio file
 * @returns {Promise<number>} Duration in seconds
 */
const getAudioDuration = async (audioPath) => {
  return new Promise((resolve, reject) => {
    const ffprobe = spawn('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      audioPath
    ]);
    
    let output = '';
    ffprobe.stdout.on('data', (data) => {
      output += data.toString();
    });
    
    ffprobe.on('close', (code) => {
      if (code === 0) {
        const duration = parseFloat(output.trim());
        resolve(isNaN(duration) ? 6 : duration);
      } else {
        resolve(6); // Default 6 seconds if ffprobe fails
      }
    });
    
    ffprobe.on('error', () => resolve(6));
  });
};

/**
 * Create video from single image with Ken Burns effect
 * @param {string} imagePath - Path to image
 * @param {number} duration - Duration in seconds
 * @param {string} outputPath - Output video path
 * @param {number} effectType - Ken Burns effect type (0-3)
 */
const createKenBurnsClip = async (imagePath, duration, outputPath, effectType = 0) => {
  // Ken Burns effect variations:
  // 0: Zoom in slowly
  // 1: Zoom out slowly  
  // 2: Pan left to right
  // 3: Pan right to left
  
  const fps = 30;
  const frames = Math.ceil(duration * fps);
  
  // Video dimensions (9:16 portrait)
  const width = 720;
  const height = 1280;
  
  // Scale factor for zoom effects
  const zoomStart = effectType <= 1 ? (effectType === 0 ? 1 : 1.3) : 1.15;
  const zoomEnd = effectType <= 1 ? (effectType === 0 ? 1.3 : 1) : 1.15;
  
  // Pan offsets
  let panFilter = '';
  if (effectType === 0 || effectType === 1) {
    // Zoom effect - center the image
    panFilter = `zoompan=z='${zoomStart}+(${zoomEnd}-${zoomStart})*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps}`;
  } else if (effectType === 2) {
    // Pan left to right
    panFilter = `zoompan=z='1.15':x='(iw-iw/zoom)*on/${frames}':y='(ih-ih/zoom)/2':d=${frames}:s=${width}x${height}:fps=${fps}`;
  } else {
    // Pan right to left
    panFilter = `zoompan=z='1.15':x='(iw-iw/zoom)*(1-on/${frames})':y='(ih-ih/zoom)/2':d=${frames}:s=${width}x${height}:fps=${fps}`;
  }
  
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-i', imagePath,
      '-vf', `scale=${width*1.5}:${height*1.5}:force_original_aspect_ratio=increase,crop=${width*1.5}:${height*1.5},${panFilter}`,
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-preset', 'ultrafast',
      '-tune', 'stillimage',
      '-threads', '1',
      outputPath
    ];
    
    logger.info('Creating Ken Burns clip', { 
      imagePath, 
      duration, 
      effectType,
      outputPath 
    });
    
    const ffmpeg = spawn('ffmpeg', args);
    
    let stderr = '';
    ffmpeg.stderr.on('data', (data) => {
      stderr += data.toString();
    });
    
    ffmpeg.on('close', (code) => {
      if (code === 0) {
        logger.info('Ken Burns clip created', { outputPath });
        resolve(outputPath);
      } else {
        logger.error('Ken Burns clip failed', { code, stderr: stderr.slice(-500) });
        reject(new Error(`FFmpeg failed with code ${code}`));
      }
    });
    
    ffmpeg.on('error', reject);
  });
};

/**
 * Create video clip from image with audio
 * @param {string} imagePath - Path to image
 * @param {string} audioPath - Path to audio (optional)
 * @param {number} duration - Duration in seconds
 * @param {string} outputPath - Output path
 * @param {number} effectType - Ken Burns effect
 * @param {string} aspectRatio - '9:16' for portrait, '16:9' for landscape
 */
const createImageClipWithAudio = async (imagePath, audioPath, duration, outputPath, effectType, aspectRatio = '9:16') => {
  const fps = 30;
  const frames = Math.ceil(duration * fps);
  
  // Video dimensions based on aspect ratio
  let width, height, scaleW, scaleH;
  if (aspectRatio === '16:9') {
    // YouTube landscape format (1920x1080)
    width = 1920;
    height = 1080;
    scaleW = 1280; 
    scaleH = 720;
  } else {
    // Portrait format for TikTok/Reels/WhatsApp (720x1280)
    width = 720;
    height = 1280;
    scaleW = 720;
    scaleH = 1280;
  }
  
  // Zoom effect
  const zoomStart = effectType % 2 === 0 ? 1 : 1.2;
  const zoomEnd = effectType % 2 === 0 ? 1.2 : 1;
  
  const zoomFilter = `zoompan=z='${zoomStart}+(${zoomEnd}-${zoomStart})*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps}`;
  
  return new Promise((resolve, reject) => {
    let args;
    
    if (audioPath) {
      args = [
        '-y',
        '-i', imagePath,
        '-i', audioPath,
        '-vf', `scale=${width*1.5}:${height*1.5}:force_original_aspect_ratio=increase,crop=${width*1.5}:${height*1.5},${zoomFilter}`,
        '-c:v', 'libx264',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-pix_fmt', 'yuv420p',
        '-preset', 'ultrafast',
        '-tune', 'stillimage',
        '-threads', '1',
        '-shortest',
        outputPath
      ];
    } else {
      args = [
        '-y',
        '-i', imagePath,
        '-vf', `scale=${width*1.5}:${height*1.5}:force_original_aspect_ratio=increase,crop=${width*1.5}:${height*1.5},${zoomFilter}`,
        '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p',
        '-preset', 'ultrafast',
        '-tune', 'stillimage',
        '-threads', '1',
        '-an',
        outputPath
      ];
    }
    
    const ffmpeg = spawn('ffmpeg', args);
    
    let stderr = '';
    ffmpeg.stderr.on('data', (data) => {
      stderr += data.toString();
    });
    
    ffmpeg.on('close', (code) => {
      if (code === 0) {
        resolve(outputPath);
      } else {
        logger.error('Clip creation failed', { code, stderr: stderr.slice(-500) });
        reject(new Error(`FFmpeg failed with code ${code}`));
      }
    });
    
    ffmpeg.on('error', reject);
  });
};

/**
 * Concatenate video clips into final video
 * @param {Array<string>} clipPaths - Paths to video clips
 * @param {string} outputPath - Final output path
 * @returns {Promise<string>} Output path
 */
const concatenateClips = async (clipPaths, outputPath) => {
  const tempDir = path.dirname(outputPath);
  const listFile = path.join(tempDir, 'concat_list.txt');
  
  // Create concat list file
  const fileContent = clipPaths
    .filter(p => p)
    .map(p => `file '${p.replace(/\\/g, '/')}'`)
    .join('\n');
  
  await fs.writeFile(listFile, fileContent);
  
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-f', 'concat',
      '-safe', '0',
      '-i', listFile,
      '-c:v', 'libx264',
      '-c:a', 'aac',
      '-pix_fmt', 'yuv420p',
      '-preset', 'ultrafast',
      '-threads', '1',
      '-crf', '28',
      outputPath
    ];
    
    logger.info('Concatenating clips', { 
      clipCount: clipPaths.length, 
      outputPath 
    });
    
    const ffmpeg = spawn('ffmpeg', args);
    
    let stderr = '';
    ffmpeg.stderr.on('data', (data) => {
      stderr += data.toString();
    });
    
    ffmpeg.on('close', async (code) => {
      // Cleanup temp list file
      try {
        await fs.unlink(listFile);
      } catch (e) {}
      
      if (code === 0) {
        logger.info('Clips concatenated successfully', { outputPath });
        resolve(outputPath);
      } else {
        logger.error('Concatenation failed', { code, stderr: stderr.slice(-500) });
        reject(new Error(`FFmpeg concat failed with code ${code}`));
      }
    });
    
    ffmpeg.on('error', reject);
  });
};

/**
 * Add background music to video
 * Handles both videos with and without existing audio
 * @param {string} videoPath - Path to video
 * @param {string} musicPath - Path to background music
 * @param {string} outputPath - Output path
 * @param {number} musicVolume - Music volume (0-1)
 * @param {boolean} hasExistingAudio - Whether video has existing audio track
 */
const addBackgroundMusic = async (videoPath, musicPath, outputPath, musicVolume = 0.15, hasExistingAudio = true) => {
  return new Promise((resolve, reject) => {
    let args;
    
    if (hasExistingAudio) {
      // Mix music with existing audio (voiceover)
      args = [
        '-y',
        '-i', videoPath,
        '-i', musicPath,
        '-filter_complex', `[1:a]volume=${musicVolume},aloop=loop=-1:size=2e9[bg];[0:a][bg]amix=inputs=2:duration=first:dropout_transition=2[out]`,
        '-map', '0:v',
        '-map', '[out]',
        '-c:v', 'copy',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-shortest',
        outputPath
      ];
    } else {
      // No existing audio - just add music as the only audio track
      args = [
        '-y',
        '-i', videoPath,
        '-i', musicPath,
        '-filter_complex', `[1:a]volume=${musicVolume * 2.5},aloop=loop=-1:size=2e9[out]`,
        '-map', '0:v',
        '-map', '[out]',
        '-c:v', 'copy',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-shortest',
        outputPath
      ];
    }
    
    const ffmpeg = spawn('ffmpeg', args);
    
    let stderr = '';
    ffmpeg.stderr.on('data', (d) => { stderr += d.toString(); });
    
    ffmpeg.on('close', (code) => {
      if (code === 0) {
        resolve(outputPath);
      } else {
        logger.error('FFmpeg music mix failed', { code, stderr: stderr.slice(-300) });
        reject(new Error(`FFmpeg music mix failed with code ${code}`));
      }
    });
    
    ffmpeg.on('error', reject);
  });
};

/**
 * Assemble complete video from images and audio
 * @param {object} params - Assembly parameters
 * @returns {Promise<string>} Final video path
 */
export const assembleImageVideo = async ({
  imagePaths,
  audioPaths,
  scenes,
  jobId,
  outputPath,
  aspectRatio = '9:16', // '9:16' for portrait, '16:9' for landscape
  bgMusicPath = null, // Background music path
  onProgress = null,
}) => {
  logger.info('Starting image video assembly', { 
    jobId, 
    imageCount: imagePaths.length,
    audioCount: audioPaths?.length || 0,
    aspectRatio,
    hasBgMusic: !!bgMusicPath
  });
  
  const tempDir = path.join(config.paths.temp, jobId);
  await fs.mkdir(tempDir, { recursive: true });
  
  const clipPaths = [];
  
  // Create individual clips from images
  for (let i = 0; i < imagePaths.length; i++) {
    const imagePath = imagePaths[i];
    if (!imagePath) continue;
    
    const sceneNumber = i + 1;
    const audioPath = audioPaths?.[i] || null;
    const scene = scenes[i];
    
    // Get MINIMUM duration from scene config (ensure video is not shorter than expected)
    const minDuration = scene?.duration || config.video.sceneDuration || 6;
    let duration = minDuration;
    
    if (audioPath) {
      try {
        const audioDuration = await getAudioDuration(audioPath);
        // Use the LONGER of audio duration or minimum scene duration
        // This ensures the video is at least the expected length
        duration = Math.max(minDuration, audioDuration + 0.5);
      } catch (e) {
        // Use minimum duration if audio check fails
        duration = minDuration;
      }
    }
    
    const clipPath = path.join(tempDir, `clip_${String(sceneNumber).padStart(2, '0')}.mp4`);
    
    try {
      if (onProgress) {
        await onProgress({
          stage: 'assembling',
          current: sceneNumber,
          total: imagePaths.length,
          message: `🎬 Creating clip ${sceneNumber}/${imagePaths.length}...`,
        });
      }
      
      // Alternate Ken Burns effects for variety
      const effectType = i % 4;
      
      await createImageClipWithAudio(
        imagePath,
        audioPath,
        duration,
        clipPath,
        effectType,
        aspectRatio // Pass aspect ratio for 16:9 or 9:16
      );
      
      clipPaths.push(clipPath);
      
    } catch (error) {
      logger.error('Clip creation failed', { sceneNumber, error: error.message });
    }
  }
  
  if (clipPaths.length === 0) {
    throw new Error('No clips created');
  }
  
  // Collect durations for subtitle timing
  const clipDurations = [];
  for (let i = 0; i < imagePaths.length; i++) {
    const audioPath = audioPaths?.[i] || null;
    const scene = scenes[i];
    const minDuration = scene?.duration || config.video.sceneDuration || 6;
    let duration = minDuration;
    
    if (audioPath) {
      try {
        const audioDuration = await getAudioDuration(audioPath);
        // Use longer of audio or minimum scene duration
        duration = Math.max(minDuration, audioDuration);
      } catch (e) {}
    }
    clipDurations.push(duration);
  }
  
  // Concatenate all clips
  if (onProgress) {
    await onProgress({
      stage: 'finalizing',
      current: 1,
      total: 1,
      message: '🎞️ Combining all clips into final video...',
    });
  }
  
  const tempOutput = path.join(tempDir, 'combined.mp4');
  await concatenateClips(clipPaths, tempOutput);
  
  // Generate and burn subtitles
  let finalVideoPath = tempOutput;
  
  if (scenes && scenes.length > 0) {
    try {
      if (onProgress) {
        await onProgress({
          stage: 'subtitles',
          current: 1,
          total: 1,
          message: '📝 Adding subtitles...',
        });
      }
      
      const subtitlePath = path.join(tempDir, 'subtitles.srt');
      await generateSubtitleFile(scenes, clipDurations, subtitlePath);
      
      const subtitledOutput = path.join(tempDir, 'subtitled.mp4');
      finalVideoPath = await burnSubtitles(tempOutput, subtitlePath, subtitledOutput, aspectRatio);
      
      // Cleanup subtitle file
      try {
        await fs.unlink(subtitlePath);
      } catch (e) {}
      
      logger.info('Subtitles added successfully', { jobId });
    } catch (subError) {
      logger.warn('Subtitle generation failed, continuing without subtitles', { error: subError.message });
      finalVideoPath = tempOutput;
    }
  }
  
  // Add background music if provided
  if (bgMusicPath) {
    try {
      if (onProgress) {
        await onProgress({
          stage: 'adding_music',
          current: 1,
          total: 1,
          message: '🎵 Adding background music...',
        });
      }
      
      // Check if video has existing audio (voiceover)
      const hasVoiceover = audioPaths && audioPaths.some(p => p !== null);
      
      const musicOutput = path.join(tempDir, 'with_music.mp4');
      await addBackgroundMusic(finalVideoPath, bgMusicPath, musicOutput, 0.12, hasVoiceover); // 12% volume
      
      // Cleanup previous file
      try {
        await fs.unlink(finalVideoPath);
      } catch (e) {}
      
      finalVideoPath = musicOutput;
      logger.info('Background music added successfully', { jobId, hasVoiceover });
    } catch (musicError) {
      logger.warn('Failed to add background music, continuing without it', { 
        error: musicError.message 
      });
    }
  }
  
  // Move to final output
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.rename(finalVideoPath, outputPath);
  
  // Cleanup temp files
  for (const clipPath of clipPaths) {
    try {
      await fs.unlink(clipPath);
    } catch (e) {}
  }
  
  // Cleanup temp combined video if subtitled video was created
  if (finalVideoPath !== tempOutput) {
    try {
      await fs.unlink(tempOutput);
    } catch (e) {}
  }
  
  logger.info('Image video assembly completed', { 
    jobId, 
    outputPath,
    clipCount: clipPaths.length,
    hasSubtitles: finalVideoPath !== tempOutput,
    hasBgMusic: !!bgMusicPath
  });
  
  return outputPath;
};

export default {
  assembleImageVideo,
  getAudioDuration,
};
