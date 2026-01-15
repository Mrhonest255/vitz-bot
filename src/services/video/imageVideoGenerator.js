import path from 'path';
import fs from 'fs/promises';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';
import { generateJobId } from '../../utils/helpers.js';
import { splitPromptIntoScenes } from '../prompt/splitterService.js';
import { generateAllSceneImages } from '../gemini/imageService.js';
import { generateAllVoiceovers } from '../gemini/ttsService.js';
import { assembleImageVideo } from './imageVideoAssembler.js';
import { generateBackgroundMusic, detectMoodFromStory } from '../music/freeMusicService.js';

const logger = createModuleLogger('ImageVideoGenerator');

/**
 * Generate video from images with voiceover
 * This is an alternative to Veo 3 that uses:
 * - Imagen 4.0 for images (70 RPD quota)
 * - Google TTS for voiceover
 * - FFmpeg for Ken Burns effect video assembly
 * 
 * @param {object} params - Generation parameters
 * @returns {Promise<object>} Result with video path
 */
export const generateImageVideo = async ({
  prompt,
  userId,
  duration = 60,
  style = 'cinematic realism',
  language = 'en', // 'en' for English, 'sw' for Swahili
  aspectRatio = '9:16', // '9:16' for portrait (TikTok/Reels), '16:9' for landscape (YouTube)
  onProgress = null,
}) => {
  const jobId = generateJobId();
  const startTime = Date.now();
  
  logger.info('Starting image video generation', { 
    jobId, 
    userId, 
    duration, 
    style,
    language,
    aspectRatio,
    promptLength: prompt.length
  });
  
  try {
    // ========================================
    // STEP 1: Split prompt into scenes
    // ========================================
    if (onProgress) {
      await onProgress({
        stage: 'splitting',
        current: 0,
        total: 1,
        message: '📝 Analyzing your story and creating scene breakdown...',
      });
    }
    
    const sceneResult = await splitPromptIntoScenes(prompt, duration, {
      style,
      mode: 'image', // Special mode for image generation
      enhancePrompts: false, // Skip enhancement for image mode
      language, // Pass language for narration generation
    });
    
    // Extract scenes array from result
    const scenes = sceneResult.scenes || sceneResult;
    
    logger.info('Scene breakdown complete', { 
      jobId, 
      sceneCount: scenes.length 
    });
    
    if (onProgress) {
      await onProgress({
        stage: 'splitting',
        current: 1,
        total: 1,
        message: `✅ Created ${scenes.length} scenes`,
      });
    }
    
    // ========================================
    // STEP 2: Generate images for each scene
    // ========================================
    if (onProgress) {
      await onProgress({
        stage: 'generating_images',
        current: 0,
        total: scenes.length,
        message: `🖼️ Starting image generation (${scenes.length} images)...`,
      });
    }
    
    const imagePaths = await generateAllSceneImages(scenes, jobId, onProgress, { aspectRatio });
    
    const successfulImages = imagePaths.filter(p => p !== null);
    logger.info('Image generation complete', { 
      jobId, 
      successful: successfulImages.length,
      failed: imagePaths.length - successfulImages.length
    });
    
    if (successfulImages.length === 0) {
      throw new Error('All image generations failed');
    }
    
    // ========================================
    // STEP 3: Generate voiceovers (optional)
    // ========================================
    let audioPaths = [];
    const hasNarration = scenes.some(s => s.narration || s.voiceover);
    
    if (hasNarration) {
      if (onProgress) {
        await onProgress({
          stage: 'generating_voiceover',
          current: 0,
          total: scenes.length,
          message: '🎤 Generating voiceover narration...',
        });
      }
      
      try {
        audioPaths = await generateAllVoiceovers(scenes, jobId, onProgress, { language });
        logger.info('Voiceover generation complete', { 
          jobId, 
          successful: audioPaths.filter(p => p !== null).length
        });
      } catch (error) {
        logger.warn('Voiceover generation failed, continuing without audio', { 
          jobId, 
          error: error.message 
        });
      }
    } else {
      logger.info('No narration in scenes, skipping voiceover', { jobId });
    }
    
    // ========================================
    // STEP 3.5: Generate Background Music
    // ========================================
    let bgMusicPath = null;
    try {
      if (onProgress) {
        await onProgress({
          stage: 'generating_music',
          current: 0,
          total: 1,
          message: '🎵 Generating background music...',
        });
      }
      
      // Calculate total video duration
      const totalDuration = scenes.reduce((sum, scene) => {
        return sum + (scene.duration || config.video.sceneDuration || 6);
      }, 0);
      
      // Generate mood-appropriate background music
      const musicResult = await generateBackgroundMusic({
        duration: totalDuration + 5, // Add 5 seconds buffer
        storyText: prompt,
        outputDir: path.join(config.paths.temp, jobId),
        jobId
      });
      
      bgMusicPath = musicResult.path;
      
      logger.info('Background music generated', { 
        jobId, 
        genre: musicResult.genre,
        duration: musicResult.duration
      });
      
      if (onProgress) {
        await onProgress({
          stage: 'generating_music',
          current: 1,
          total: 1,
          message: `🎵 Music ready (${musicResult.genre})`,
        });
      }
    } catch (musicError) {
      logger.warn('Background music generation failed, continuing without music', { 
        jobId, 
        error: musicError.message 
      });
    }
    
    // ========================================
    // STEP 4: Assemble final video
    // ========================================
    if (onProgress) {
      await onProgress({
        stage: 'assembling',
        current: 0,
        total: successfulImages.length,
        message: '🎬 Assembling video with Ken Burns effect...',
      });
    }
    
    const outputPath = path.join(config.paths.output, `${jobId}_imagevideo.mp4`);
    
    await assembleImageVideo({
      imagePaths,
      audioPaths,
      scenes,
      jobId,
      outputPath,
      aspectRatio, // Pass aspect ratio for 16:9 or 9:16
      bgMusicPath, // Background music
      onProgress,
    });
    
    // ========================================
    // STEP 5: Finalize and return
    // ========================================
    const stats = await fs.stat(outputPath);
    const elapsedTime = ((Date.now() - startTime) / 1000).toFixed(1);
    
    logger.info('Image video generation complete', { 
      jobId,
      outputPath,
      fileSizeBytes: stats.size,
      fileSizeMB: (stats.size / 1024 / 1024).toFixed(2),
      elapsedTime: `${elapsedTime}s`,
      scenesUsed: successfulImages.length
    });
    
    if (onProgress) {
      await onProgress({
        stage: 'complete',
        current: 1,
        total: 1,
        message: '✅ Video complete!',
      });
    }
    
    return {
      success: true,
      jobId,
      videoPath: outputPath,
      duration: elapsedTime,
      sceneCount: successfulImages.length,
      hasVoiceover: audioPaths.filter(p => p !== null).length > 0,
      fileSize: stats.size,
    };
    
  } catch (error) {
    logger.error('Image video generation failed', { 
      jobId, 
      error: error.message,
      stack: error.stack
    });
    
    // Cleanup temp files
    const tempDir = path.join(config.paths.temp, jobId);
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch (e) {}
    
    throw error;
  }
};

export default {
  generateImageVideo,
};
