import path from 'path';
import fs from 'fs/promises';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';
import { splitPromptIntoScenes, validatePrompt } from '../prompt/splitterService.js';
import { generateAllScenes } from '../gemini/videoService.js';
import { 
  stitchVideos, 
  addBackgroundMusic, 
  compressVideo,
  generateThumbnail,
  getVideoMetadata,
} from './ffmpegService.js';
import { 
  generateJobId, 
  fileExists, 
  getFileSize, 
  formatFileSize,
  formatDuration,
  ensureDirectory,
  deleteDirectory,
} from '../../utils/helpers.js';

const logger = createModuleLogger('VideoGenerator');

/**
 * Video generation job status
 */
export const JobStatus = {
  PENDING: 'pending',
  SPLITTING: 'splitting',
  GENERATING: 'generating',
  STITCHING: 'stitching',
  FINALIZING: 'finalizing',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
};

/**
 * Generate a complete video from a story prompt
 * This is the main orchestration function that handles the entire pipeline
 */
export const generateVideo = async (storyPrompt, options = {}) => {
  const {
    duration = config.video.totalDuration,
    style = 'cinematic realism',
    addMusic = false,
    musicPath = null,
    userId = 'anonymous',
    onProgress = null,
  } = options;
  
  const jobId = generateJobId();
  const jobDir = path.join(config.paths.temp, jobId);
  const outputDir = path.join(config.paths.output, jobId);
  
  logger.info('Starting video generation job', { 
    jobId, 
    userId,
    duration,
    style,
    promptLength: storyPrompt.length,
  });
  
  const job = {
    id: jobId,
    userId,
    status: JobStatus.PENDING,
    prompt: storyPrompt,
    duration,
    style,
    progress: { stage: 'initializing', current: 0, total: 0 },
    createdAt: new Date(),
    updatedAt: new Date(),
    result: null,
    error: null,
  };
  
  const updateProgress = async (stage, current, total, message) => {
    job.progress = { stage, current, total, message };
    job.updatedAt = new Date();
    
    if (onProgress) {
      await onProgress(job);
    }
    
    logger.info('Job progress', { jobId, stage, current, total, message });
  };
  
  try {
    // Ensure directories exist
    await ensureDirectory(jobDir);
    await ensureDirectory(outputDir);
    
    // Step 1: Validate prompt
    const validation = validatePrompt(storyPrompt);
    if (!validation.valid) {
      throw new Error(`Invalid prompt: ${validation.errors.join(', ')}`);
    }
    
    // Step 2: Split prompt into scenes
    job.status = JobStatus.SPLITTING;
    await updateProgress('splitting', 0, 1, '📝 Analyzing your story and creating scene breakdown...');
    
    const sceneData = await splitPromptIntoScenes(validation.sanitized, duration, { style });
    
    await updateProgress('splitting', 1, 1, `✅ Created ${sceneData.scenes.length} scenes`);
    
    job.scenes = sceneData.scenes;
    job.sceneCount = sceneData.scenes.length;
    
    // Step 3: Generate video for each scene
    job.status = JobStatus.GENERATING;
    const totalScenes = sceneData.scenes.length;
    
    await updateProgress('generating', 0, totalScenes, `🎬 Starting video generation (${totalScenes} scenes)...`);
    
    const scenePaths = await generateAllScenes(
      sceneData.scenes,
      jobId,
      async (progress) => {
        await updateProgress(
          'generating',
          progress.current,
          progress.total,
          progress.message
        );
      }
    );
    
    if (scenePaths.length === 0) {
      throw new Error('No scenes were generated successfully');
    }
    
    // Step 4: Stitch videos together
    job.status = JobStatus.STITCHING;
    await updateProgress('stitching', 0, 1, '🎞️ Stitching scenes together...');
    
    const rawOutputPath = path.join(outputDir, 'raw_output.mp4');
    await stitchVideos(scenePaths, rawOutputPath, {
      normalize: true,
      fps: config.video.fps,
      resolution: config.video.resolution,
    });
    
    await updateProgress('stitching', 1, 1, '✅ Scenes stitched successfully');
    
    // Step 5: Add background music (optional)
    let processedPath = rawOutputPath;
    
    if (addMusic && musicPath) {
      await updateProgress('finalizing', 0, 2, '🎵 Adding background music...');
      
      const withMusicPath = path.join(outputDir, 'with_music.mp4');
      processedPath = await addBackgroundMusic(rawOutputPath, musicPath, withMusicPath);
      
      await updateProgress('finalizing', 1, 2, '✅ Music added');
    }
    
    // Step 6: Compress if needed for platform limits
    await updateProgress('finalizing', 1, 2, '📦 Optimizing video for delivery...');
    
    const finalPath = path.join(outputDir, 'final_video.mp4');
    const maxSizeMB = config.limits.maxVideoSizeBytes / (1024 * 1024);
    
    await compressVideo(processedPath, finalPath, maxSizeMB);
    
    // Step 7: Generate thumbnail
    const thumbnailPath = path.join(outputDir, 'thumbnail.jpg');
    try {
      await generateThumbnail(finalPath, thumbnailPath, 3);
    } catch (e) {
      logger.warn('Thumbnail generation failed', { error: e.message });
    }
    
    // Step 8: Get final video metadata
    const metadata = await getVideoMetadata(finalPath);
    const fileSize = await getFileSize(finalPath);
    
    // Step 9: Clean up temp files
    await deleteDirectory(jobDir);
    
    // Update job with result
    job.status = JobStatus.COMPLETED;
    job.result = {
      videoPath: finalPath,
      thumbnailPath: await fileExists(thumbnailPath) ? thumbnailPath : null,
      duration: metadata.duration,
      fileSize,
      fileSizeFormatted: formatFileSize(fileSize),
      durationFormatted: formatDuration(Math.round(metadata.duration)),
      resolution: `${metadata.video.width}x${metadata.video.height}`,
      sceneCount: scenePaths.length,
    };
    
    await updateProgress(
      'completed',
      1,
      1,
      `✅ Your ${formatDuration(Math.round(metadata.duration))} video is ready! (${formatFileSize(fileSize)})`
    );
    
    logger.info('Video generation completed', {
      jobId,
      duration: metadata.duration,
      fileSize: formatFileSize(fileSize),
      sceneCount: scenePaths.length,
    });
    
    return job;
    
  } catch (error) {
    job.status = JobStatus.FAILED;
    job.error = error.message;
    job.updatedAt = new Date();
    
    logger.error('Video generation failed', {
      jobId,
      error: error.message,
      stack: error.stack,
    });
    
    // Clean up on failure
    try {
      await deleteDirectory(jobDir);
      await deleteDirectory(outputDir);
    } catch (e) {
      // Ignore cleanup errors
    }
    
    if (onProgress) {
      await onProgress({
        ...job,
        progress: {
          stage: 'failed',
          current: 0,
          total: 0,
          message: `❌ Video generation failed: ${error.message}`,
        },
      });
    }
    
    throw error;
  }
};

/**
 * Cancel a video generation job
 */
export const cancelJob = async (jobId) => {
  logger.info('Cancelling job', { jobId });
  
  // Clean up directories
  const jobDir = path.join(config.paths.temp, jobId);
  const outputDir = path.join(config.paths.output, jobId);
  
  await deleteDirectory(jobDir);
  await deleteDirectory(outputDir);
  
  return true;
};

/**
 * Get job output path
 */
export const getJobOutputPath = (jobId) => {
  return path.join(config.paths.output, jobId, 'final_video.mp4');
};

/**
 * Check if job output exists
 */
export const jobOutputExists = async (jobId) => {
  const outputPath = getJobOutputPath(jobId);
  return await fileExists(outputPath);
};

export default {
  generateVideo,
  cancelJob,
  getJobOutputPath,
  jobOutputExists,
  JobStatus,
};
