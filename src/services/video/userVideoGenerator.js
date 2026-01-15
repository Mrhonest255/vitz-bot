import path from 'path';
import fs from 'fs/promises';
import { spawn } from 'child_process';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';
import { generateJobId } from '../../utils/helpers.js';
import { generateVoiceover } from '../gemini/ttsService.js';
import { generateText } from '../gemini/textService.js';

const logger = createModuleLogger('UserVideoGenerator');

/**
 * Get media duration using FFprobe
 */
const getMediaDuration = async (mediaPath) => {
  return new Promise((resolve) => {
    const ffprobe = spawn('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      mediaPath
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
        resolve(6); // Default 6 seconds for images
      }
    });
    
    ffprobe.on('error', () => resolve(6));
  });
};

/**
 * Check if file is video or image
 */
const getMediaType = async (filePath) => {
  return new Promise((resolve) => {
    const ffprobe = spawn('ffprobe', [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_type,nb_frames',
      '-of', 'csv=p=0',
      filePath
    ]);
    
    let output = '';
    ffprobe.stdout.on('data', (data) => {
      output += data.toString();
    });
    
    ffprobe.on('close', () => {
      const parts = output.trim().split(',');
      const type = parts[0];
      const frames = parts[1];
      
      // If has video stream with multiple confirmed frames or is a video format
      // Most images return N/A or 1 for nb_frames
      if (type === 'video' && frames !== '1' && frames !== 'N/A') {
        resolve('video');
      } else {
        resolve('image');
      }
    });
    
    ffprobe.on('error', () => resolve('image'));
  });
};

/**
 * Create Ken Burns clip from image
 */
export const createKenBurnsFromImage = async (imagePath, duration, outputPath, effectType, aspectRatio = '9:16') => {
  const fps = 30;
  const frames = Math.ceil(duration * fps);
  
  // Video dimensions based on aspect ratio
  let width, height;
  if (aspectRatio === '16:9') {
    width = 1920;
    height = 1080;
  } else {
    width = 720;
    height = 1280;
  }
  
  // Zoom effect
  const zoomStart = effectType % 2 === 0 ? 1 : 1.2;
  const zoomEnd = effectType % 2 === 0 ? 1.2 : 1;
  
  // Use a more robust zoompan: d=total_frames produces d output frames from 1 input frame
  // No -loop 1 needed if we do it this way
  const zoomFilter = `zoompan=z='${zoomStart}+(${zoomEnd}-${zoomStart})*on/${frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps}`;
  
  return new Promise((resolve, reject) => {
    const args = [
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
    
    const ffmpeg = spawn('ffmpeg', args);
    
    let stderr = '';
    ffmpeg.stderr.on('data', (data) => {
      stderr += data.toString();
    });
    
    ffmpeg.on('close', (code) => {
      if (code === 0) {
        resolve(outputPath);
      } else {
        logger.error('Ken Burns creation failed', { code, stderr: stderr.slice(-300) });
        reject(new Error(`FFmpeg failed with code ${code}`));
      }
    });
    
    ffmpeg.on('error', reject);
  });
};

/**
 * Prepare video clip (resize/pad to target aspect ratio, optionally trim to duration)
 */
const prepareVideoClip = async (videoPath, outputPath, aspectRatio = '9:16', maxDuration = null) => {
  let width, height;
  if (aspectRatio === '16:9') {
    width = 1920;
    height = 1080;
  } else {
    width = 720;
    height = 1280;
  }
  
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-i', videoPath,
    ];
    
    // Add duration limit if specified
    if (maxDuration) {
      args.push('-t', String(maxDuration));
    }
    
    args.push(
      '-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black`,
      '-c:v', 'libx264',
      '-an', // Remove audio from individual clips (we add voiceover at the end)
      '-pix_fmt', 'yuv420p',
      '-preset', 'ultrafast',
      '-threads', '1',
      outputPath
    );
    
    const ffmpeg = spawn('ffmpeg', args);
    
    ffmpeg.on('close', (code) => {
      if (code === 0) {
        resolve(outputPath);
      } else {
        reject(new Error(`Video prep failed with code ${code}`));
      }
    });
    
    ffmpeg.on('error', reject);
  });
};

/**
 * Add audio to video clip
 */
const addAudioToClip = async (videoPath, audioPath, outputPath) => {
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-i', videoPath,
      '-i', audioPath,
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-map', '0:v',
      '-map', '1:a',
      '-shortest',
      outputPath
    ];
    
    const ffmpeg = spawn('ffmpeg', args);
    
    ffmpeg.on('close', (code) => {
      if (code === 0) {
        resolve(outputPath);
      } else {
        reject(new Error(`Audio add failed with code ${code}`));
      }
    });
    
    ffmpeg.on('error', reject);
  });
};

/**
 * Concatenate all clips into final video
 */
const concatenateClips = async (clipPaths, outputPath) => {
  const tempDir = path.dirname(outputPath);
  const listFile = path.join(tempDir, 'concat_list.txt');
  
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
      '-an', // No audio for now
      '-pix_fmt', 'yuv420p',
      '-preset', 'ultrafast',
      '-crf', '23',
      '-threads', '1',
      outputPath
    ];
    
    const ffmpeg = spawn('ffmpeg', args);
    
    let stderr = '';
    ffmpeg.stderr.on('data', (data) => {
      stderr += data.toString();
    });
    
    ffmpeg.on('close', async (code) => {
      try {
        await fs.unlink(listFile);
      } catch (e) {}
      
      if (code === 0) {
        resolve(outputPath);
      } else {
        logger.error('Concat failed', { code, stderr: stderr.slice(-300) });
        reject(new Error(`Concat failed with code ${code}`));
      }
    });
    
    ffmpeg.on('error', reject);
  });
};

/**
 * Add full audio track to video
 */
const addFullAudioToVideo = async (videoPath, audioPath, outputPath) => {
  return new Promise((resolve, reject) => {
    const args = [
      '-y',
      '-i', videoPath,
      '-i', audioPath,
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-map', '0:v:0',
      '-map', '1:a:0',
      '-shortest', // End when shortest stream ends
      outputPath
    ];
    
    const ffmpeg = spawn('ffmpeg', args);
    
    let stderr = '';
    ffmpeg.stderr.on('data', (data) => {
      stderr += data.toString();
    });
    
    ffmpeg.on('close', (code) => {
      if (code === 0) {
        logger.info('Audio added to video successfully');
        resolve(outputPath);
      } else {
        logger.error('Failed to add audio', { code, stderr: stderr.slice(-300) });
        reject(new Error(`Audio merge failed with code ${code}`));
      }
    });
    
    ffmpeg.on('error', reject);
  });
};

/**
 * Generate narration script from user description
 * Creates ONE combined narration for the entire video (to avoid TTS rate limits)
 */
const generateNarrationScript = async (description, mediaCount, language = 'en') => {
  const langInstruction = language === 'sw' 
    ? 'Write the narration in KISWAHILI (Swahili). Use natural, flowing Swahili.'
    : 'Write the narration in ENGLISH. Use natural, flowing English.';
  
  // Calculate target duration (6-8 seconds per media)
  const targetDuration = mediaCount * 7;
  const wordCount = Math.round(targetDuration * 2.5); // ~2.5 words per second for natural speech
  
  const prompt = `You are a professional video narrator. Write a SINGLE continuous narration for a video with ${mediaCount} scenes.

DESCRIPTION:
"${description}"

REQUIREMENTS:
1. Write ONE continuous narration (NOT separate segments)
2. Target length: approximately ${wordCount} words (${targetDuration} seconds when spoken)
3. ${langInstruction}
4. Make it engaging and storytelling style
5. Use natural pauses and transitions between ideas
6. Start with an engaging hook
7. End with a memorable conclusion

Respond with ONLY the narration text, no quotes, no JSON:`;

  const text = await generateText(prompt, { temperature: 0.7, maxTokens: 2048 });
  
  // Clean up response
  let cleaned = text.trim();
  if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
    cleaned = cleaned.slice(1, -1);
  }
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/```\w*\n?/g, '').trim();
  }
  
  return cleaned;
};

/**
 * Generate video from user's own media + voiceover
 * This is VERY CHEAP - only TTS costs, no image generation!
 * 
 * @param {object} params - Generation parameters
 * @returns {Promise<object>} Result with video path
 */
export const generateUserMediaVideo = async ({
  media, // Array of { type, path, filename }
  description,
  userId,
  aspectRatio = '9:16',
  language = 'en',
  onProgress = null,
}) => {
  const jobId = generateJobId();
  const startTime = Date.now();
  
  logger.info('Starting user media video generation', {
    jobId,
    userId,
    mediaCount: media.length,
    aspectRatio,
    language,
  });
  
  const tempDir = path.join(config.paths.temp, jobId);
  await fs.mkdir(tempDir, { recursive: true });
  
  try {
    // ========================================
    // STEP 1: Generate narration script (ONE narration)
    // ========================================
    if (onProgress) {
      await onProgress({
        stage: 'narration',
        message: '📝 Creating narration script...',
      });
    }
    
    const narrationText = await generateNarrationScript(description, media.length, language);
    logger.info('Narration script generated', { jobId, length: narrationText.length });
    
    // ========================================
    // STEP 2: Generate ONE voiceover for entire narration
    // ========================================
    if (onProgress) {
      await onProgress({
        stage: 'voiceover',
        message: '🎤 Generating voiceover...',
      });
    }
    
    const fullAudioPath = path.join(tempDir, 'full_narration.wav');
    let hasVoiceover = false;
    let audioDuration = 0;
    let voiceoverError = null;
    
    try {
      // Select voice based on language
      const voice = language === 'sw' ? 'Charon' : 'Kore';
      
      // Generate voiceover - returns { buffer, mimeType }
      const { buffer } = await generateVoiceover(narrationText, { voice, language });
      
      // Save audio buffer to file
      await fs.writeFile(fullAudioPath, buffer);
      
      // Get duration
      audioDuration = await getMediaDuration(fullAudioPath);
      hasVoiceover = true;
      logger.info('Full voiceover generated', { jobId, duration: audioDuration, fileSize: buffer.length });
    } catch (error) {
      voiceoverError = error.message;
      const isQuotaError = error.message.includes('429') || error.message.includes('quota');
      logger.warn('Voiceover generation failed, continuing without audio', { 
        jobId, 
        error: error.message,
        isQuotaError,
      });
      
      // Notify user about voiceover failure
      if (onProgress) {
        const errorMsg = isQuotaError 
          ? '⚠️ TTS quota imekwisha kwa leo. Video itaendelea bila voiceover.'
          : '⚠️ Voiceover imeshindwa. Video itaendelea bila sauti.';
        await onProgress({
          stage: 'warning',
          message: errorMsg,
        });
      }
    }
    
    // ========================================
    // STEP 3: Process each media file (without individual audio)
    // ========================================
    if (onProgress) {
      await onProgress({
        stage: 'processing',
        message: `🎬 Processing ${media.length} media files...`,
      });
    }
    
    // Calculate duration per clip based on audio or default
    const durationPerClip = hasVoiceover 
      ? Math.max(4, audioDuration / media.length) // Divide audio evenly
      : 6; // Default 6 seconds per clip
    
    const clipPaths = [];
    
    for (let i = 0; i < media.length; i++) {
      const mediaItem = media[i];
      const clipPath = path.join(tempDir, `clip_${String(i + 1).padStart(2, '0')}.mp4`);
      
      if (onProgress && (i === 0 || i % 3 === 0)) {
        await onProgress({
          stage: 'processing',
          message: `🎬 Processing media ${i + 1}/${media.length}...`,
        });
      }
      
      try {
        const mediaType = await getMediaType(mediaItem.path);
        
        if (mediaType === 'image') {
          // Create Ken Burns effect video from image (no audio yet)
          await createKenBurnsFromImage(
            mediaItem.path, 
            durationPerClip, 
            clipPath, 
            i % 4, 
            aspectRatio
          );
        } else {
          // It's a video - prepare it (resize/pad) and trim to duration
          await prepareVideoClip(mediaItem.path, clipPath, aspectRatio, durationPerClip);
        }
        
        clipPaths.push(clipPath);
        logger.info('Media processed', { jobId, mediaIndex: i + 1, type: mediaType, duration: durationPerClip });
        
      } catch (error) {
        logger.error('Failed to process media', { 
          jobId, 
          mediaIndex: i + 1, 
          error: error.message 
        });
      }
    }
    
    if (clipPaths.length === 0) {
      throw new Error('No clips created from media');
    }
    
    // ========================================
    // STEP 4: Concatenate all clips (silent video)
    // ========================================
    if (onProgress) {
      await onProgress({
        stage: 'assembling',
        message: '🎞️ Assembling video...',
      });
    }
    
    const silentVideoPath = path.join(tempDir, 'silent_video.mp4');
    await concatenateClips(clipPaths, silentVideoPath);
    
    // ========================================
    // STEP 5: Add voiceover to final video
    // ========================================
    const outputPath = path.join(config.paths.output, `${jobId}_usermedia.mp4`);
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    
    if (hasVoiceover) {
      if (onProgress) {
        await onProgress({
          stage: 'finalizing',
          message: '🔊 Adding voiceover...',
        });
      }
      
      // Merge video with full audio
      await addFullAudioToVideo(silentVideoPath, fullAudioPath, outputPath);
    } else {
      // Just copy the silent video
      await fs.rename(silentVideoPath, outputPath);
    }
    
    // Cleanup temp files
    for (const clip of clipPaths) {
      await fs.unlink(clip).catch(() => {});
    }
    if (hasVoiceover) {
      await fs.unlink(fullAudioPath).catch(() => {});
    }
    try {
      await fs.access(silentVideoPath);
      await fs.unlink(silentVideoPath).catch(() => {});
    } catch (e) {}
    
    // ========================================
    // STEP 6: Finalize
    // ========================================
    const stats = await fs.stat(outputPath);
    const elapsedTime = ((Date.now() - startTime) / 1000).toFixed(1);
    
    logger.info('User media video complete', {
      jobId,
      outputPath,
      fileSizeMB: (stats.size / 1024 / 1024).toFixed(2),
      elapsedTime: `${elapsedTime}s`,
      clipsUsed: clipPaths.length,
      hasVoiceover,
      voiceoverError: voiceoverError || null,
    });
    
    if (onProgress) {
      const completeMsg = hasVoiceover 
        ? '✅ Video complete!'
        : '✅ Video complete (bila voiceover)';
      await onProgress({
        stage: 'complete',
        message: completeMsg,
      });
    }
    
    return {
      success: true,
      jobId,
      videoPath: outputPath,
      duration: elapsedTime,
      clipCount: clipPaths.length,
      fileSize: stats.size,
      hasVoiceover,
      voiceoverError: voiceoverError || null,
    };
    
  } catch (error) {
    logger.error('User media video generation failed', {
      jobId,
      error: error.message,
    });
    
    // Cleanup
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch (e) {}
    
    throw error;
  }
};

export default {
  generateUserMediaVideo,
};
