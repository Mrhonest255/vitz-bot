import axios from 'axios';
import fs from 'fs/promises';
import path from 'path';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';
import { retry, sleep, generateSceneId } from '../../utils/helpers.js';

const logger = createModuleLogger('GeminiVideo');

// ============================================================
// VEO 3 API CONFIGURATION - REST API Direct Calls
// ============================================================
const VEO3_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const VEO3_MODEL = 'veo-3.0-generate-001';

// Rate limiting - wait between API calls
// Veo 3 has 2 RPM limit, so we need at least 35 seconds between calls
const RATE_LIMIT_DELAY = 35000; // 35 seconds between video generation calls
let lastApiCall = 0;

const waitForRateLimit = async () => {
  const now = Date.now();
  const timeSinceLastCall = now - lastApiCall;
  if (timeSinceLastCall < RATE_LIMIT_DELAY && lastApiCall > 0) {
    const waitTime = RATE_LIMIT_DELAY - timeSinceLastCall;
    logger.info(`Rate limiting: waiting ${waitTime}ms before next API call`);
    await sleep(waitTime);
  }
  lastApiCall = Date.now();
};

/**
 * Start video generation with Veo 3 REST API
 * @param {string} prompt - The scene prompt
 * @param {object} options - Generation options
 * @returns {Promise<string>} Operation name for polling
 */
const startVideoGeneration = async (prompt, options = {}) => {
  const {
    aspectRatio = '9:16',
    durationSeconds = 6,
  } = options;
  
  const url = `${VEO3_API_BASE}/models/${VEO3_MODEL}:predictLongRunning?key=${config.gemini.apiKey}`;
  
  const requestBody = {
    instances: [
      {
        prompt: prompt
      }
    ],
    parameters: {
      aspectRatio: aspectRatio,
      durationSeconds: durationSeconds
    }
  };
  
  logger.info('Starting Veo 3 video generation', { 
    prompt: prompt.substring(0, 100) + '...',
    aspectRatio,
    durationSeconds 
  });
  
  const response = await axios.post(url, requestBody, {
    headers: {
      'Content-Type': 'application/json'
    },
    timeout: 60000
  });
  
  if (!response.data || !response.data.name) {
    throw new Error('Invalid response from Veo 3 API - no operation name returned');
  }
  
  logger.info('Video generation started', { operationName: response.data.name });
  
  return response.data.name;
};

/**
 * Poll for video generation completion
 * @param {string} operationName - The operation name to poll
 * @returns {Promise<object>} The completed operation with video data
 */
const pollForCompletion = async (operationName) => {
  const url = `${VEO3_API_BASE}/${operationName}?key=${config.gemini.apiKey}`;
  
  const maxAttempts = 180; // 15 minutes max (5s intervals)
  let attempts = 0;
  
  while (attempts < maxAttempts) {
    await sleep(5000); // Wait 5 seconds between polls
    attempts++;
    
    try {
      const response = await axios.get(url, { timeout: 30000 });
      const operation = response.data;
      
      if (operation.done) {
        if (operation.error) {
          throw new Error(`Video generation failed: ${JSON.stringify(operation.error)}`);
        }
        
        logger.info('Video generation completed', { operationName, attempts });
        return operation;
      }
      
      if (attempts % 12 === 0) {
        logger.info('Video generation in progress', { 
          operationName, 
          attempts, 
          elapsed: `${attempts * 5}s` 
        });
      }
      
    } catch (error) {
      if (error.response?.status === 404) {
        logger.warn('Operation not found yet, continuing to poll', { operationName, attempts });
      } else {
        throw error;
      }
    }
  }
  
  throw new Error('Video generation timed out after 15 minutes');
};

/**
 * Download video from URI
 * @param {string} videoUri - The video URI to download
 * @param {string} outputPath - The local path to save the video
 */
const downloadVideo = async (videoUri, outputPath) => {
  logger.info('Downloading video', { videoUri: videoUri.substring(0, 100), outputPath });
  
  // Add API key to download URL
  const downloadUrl = videoUri.includes('?') 
    ? `${videoUri}&key=${config.gemini.apiKey}` 
    : `${videoUri}?key=${config.gemini.apiKey}`;
  
  const response = await axios.get(downloadUrl, {
    responseType: 'arraybuffer',
    timeout: 300000
  });
  
  await fs.writeFile(outputPath, Buffer.from(response.data));
  
  const stats = await fs.stat(outputPath);
  logger.info('Video downloaded successfully', { outputPath, size: stats.size });
};

/**
 * Generate a video scene using Veo 3 REST API
 * @param {string} prompt - The scene prompt
 * @param {string} jobId - The job ID for file naming
 * @param {number} sceneNumber - The scene number
 * @param {object} options - Generation options
 * @returns {Promise<string>} Path to generated video file
 */
export const generateVideoScene = async (prompt, jobId, sceneNumber, options = {}) => {
  const {
    aspectRatio = config.video.aspectRatio || '9:16',
    duration = config.video.sceneDuration,
  } = options;
  
  const sceneId = generateSceneId(jobId, sceneNumber);
  const outputPath = path.join(config.paths.temp, jobId, `${sceneId}.mp4`);
  
  logger.info('Starting video scene generation with Veo 3', { 
    sceneId, 
    promptLength: prompt.length,
    aspectRatio,
    duration,
  });
  
  try {
    // Ensure job directory exists
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    
    // Apply rate limiting
    await waitForRateLimit();
    
    // Generate video using Veo 3 REST API with retry logic
    const result = await retry(async () => {
      // Step 1: Start video generation
      const operationName = await startVideoGeneration(prompt, {
        aspectRatio,
        durationSeconds: duration,
      });
      
      // Step 2: Poll for completion
      const completedOperation = await pollForCompletion(operationName);
      
      return completedOperation;
    }, config.gemini.maxRetries, config.gemini.retryDelay);
    
    // Step 3: Extract and download video - Veo 3 uses generateVideoResponse.generatedSamples
    const generatedSamples = result.response?.generateVideoResponse?.generatedSamples ||
                             result.response?.generatedVideos || 
                             result.response?.predictions?.[0]?.generatedVideos ||
                             result.predictions?.[0]?.generatedVideos;
    
    if (!generatedSamples || generatedSamples.length === 0) {
      logger.error('No videos in response', { response: JSON.stringify(result).substring(0, 500) });
      throw new Error('No video generated in response');
    }
    
    const video = generatedSamples[0];
    const videoUri = video.video?.uri || video.uri || video.videoUri;
    
    if (!videoUri) {
      // Check if video is base64 encoded
      const videoBytes = video.video?.videoBytes || video.videoBytes;
      if (videoBytes) {
        await fs.writeFile(outputPath, Buffer.from(videoBytes, 'base64'));
        logger.info('Video saved from base64', { outputPath });
      } else {
        logger.error('No video URI or bytes found', { video: JSON.stringify(video).substring(0, 500) });
        throw new Error('No video data in response');
      }
    } else {
      // Download video from URI
      await downloadVideo(videoUri, outputPath);
    }
    
    logger.info('Video scene generated successfully', { 
      sceneId, 
      outputPath,
      size: (await fs.stat(outputPath)).size,
    });
    
    return outputPath;
    
  } catch (error) {
    logger.error('Video generation failed', { 
      sceneId, 
      error: error.message,
      response: error.response?.data ? JSON.stringify(error.response.data).substring(0, 500) : undefined,
      stack: error.stack,
    });
    throw error;
  }
};

/**
 * Generate multiple video scenes in sequence with Veo 3
 * @param {Array} scenes - Array of scene objects with prompts
 * @param {string} jobId - The job ID
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Array<string>>} Array of video file paths
 */
export const generateAllScenes = async (scenes, jobId, onProgress = null) => {
  const videoPaths = [];
  const totalScenes = scenes.length;
  
  logger.info('Starting batch video generation with Veo 3', { jobId, totalScenes });
  
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const sceneNumber = i + 1;
    
    try {
      // Report progress
      if (onProgress) {
        await onProgress({
          stage: 'generating',
          current: sceneNumber,
          total: totalScenes,
          message: `🎬 Generating scene ${sceneNumber}/${totalScenes} with Veo 3...`,
        });
      }
      
      // Generate the video
      const videoPath = await generateVideoScene(
        scene.video_prompt || scene.prompt,
        jobId,
        sceneNumber
      );
      
      videoPaths.push(videoPath);
      
      logger.info('Scene completed', { 
        jobId, 
        sceneNumber, 
        totalScenes,
        progress: `${sceneNumber}/${totalScenes}`,
      });
      
    } catch (error) {
      logger.error('Scene generation failed', { 
        jobId, 
        sceneNumber, 
        error: error.message 
      });
      
      // Report error but continue with other scenes
      if (onProgress) {
        await onProgress({
          stage: 'error',
          current: sceneNumber,
          total: totalScenes,
          message: `⚠️ Scene ${sceneNumber} failed: ${error.message.substring(0, 50)}`,
        });
      }
      
      // Push null for failed scene
      videoPaths.push(null);
    }
  }
  
  // Filter out failed scenes
  const successfulPaths = videoPaths.filter(p => p !== null);
  
  if (successfulPaths.length === 0) {
    throw new Error('All scene generations failed');
  }
  
  logger.info('Batch video generation completed', { 
    jobId, 
    total: totalScenes,
    successful: successfulPaths.length,
    failed: totalScenes - successfulPaths.length,
  });
  
  return successfulPaths;
};

/**
 * Check Veo 3 API availability
 */
export const checkApiStatus = async () => {
  try {
    const url = `${VEO3_API_BASE}/models/${VEO3_MODEL}?key=${config.gemini.apiKey}`;
    const response = await axios.get(url, { timeout: 10000 });
    return { available: true, model: VEO3_MODEL, data: response.data };
  } catch (error) {
    logger.error('Veo 3 API status check failed', { error: error.message });
    return { available: false, error: error.message };
  }
};

export default {
  generateVideoScene,
  generateAllScenes,
  checkApiStatus,
};
