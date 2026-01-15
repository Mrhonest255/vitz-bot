import axios from 'axios';
import fs from 'fs/promises';
import path from 'path';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';
import { retry, sleep, generateSceneId } from '../../utils/helpers.js';

const logger = createModuleLogger('GeminiImage');

// ============================================================
// GEMINI 2.5 FLASH IMAGE GENERATION
// Much higher quota: 2,000 RPD vs Imagen's 70 RPD
// Uses native Gemini multimodal for image generation
// ============================================================
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const IMAGE_MODEL = 'gemini-2.0-flash-exp'; // Supports image generation

// Rate limiting - Gemini Flash has 500+ RPM
const RATE_LIMIT_DELAY = 2000; // 2 seconds between calls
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
 * Generate an image with Gemini Flash
 * @param {string} prompt - The image prompt
 * @param {object} options - Generation options
 * @returns {Promise<Buffer>} Image buffer
 */
export const generateImage = async (prompt, options = {}) => {
  const {
    aspectRatio = '9:16',
  } = options;
  
  const url = `${GEMINI_API_BASE}/models/${IMAGE_MODEL}:generateContent?key=${config.gemini.apiKey}`;
  
  // Gemini image generation request
  const requestBody = {
    contents: [
      {
        parts: [
          {
            text: `Generate a high-quality, photorealistic image in ${aspectRatio} portrait aspect ratio.

IMPORTANT: Create a detailed, cinematic image. The image should be suitable for a professional video production.

IMAGE DESCRIPTION:
${prompt}

Style: Cinematic, professional photography, high resolution, dramatic lighting`
          }
        ]
      }
    ],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
    }
  };
  
  logger.info('Generating image with Gemini Flash', { 
    prompt: prompt.substring(0, 100) + '...',
    aspectRatio
  });
  
  await waitForRateLimit();
  
  const response = await axios.post(url, requestBody, {
    headers: {
      'Content-Type': 'application/json'
    },
    timeout: 60000
  });
  
  // Extract image from response
  const candidates = response.data?.candidates;
  if (!candidates || candidates.length === 0) {
    logger.error('No candidates in response', { response: JSON.stringify(response.data).substring(0, 500) });
    throw new Error('No image generated in response');
  }
  
  const parts = candidates[0]?.content?.parts;
  if (!parts || parts.length === 0) {
    throw new Error('No parts in response');
  }
  
  // Find inline_data with image
  const imagePart = parts.find(p => p.inlineData?.mimeType?.startsWith('image/'));
  
  if (!imagePart) {
    // Maybe the model returned text instead of image, log it
    const textPart = parts.find(p => p.text);
    logger.error('No image in response, got text instead', { 
      text: textPart?.text?.substring(0, 200) 
    });
    throw new Error('Model did not generate an image');
  }
  
  const imageBuffer = Buffer.from(imagePart.inlineData.data, 'base64');
  logger.info('Image generated successfully', { 
    size: imageBuffer.length,
    mimeType: imagePart.inlineData.mimeType
  });
  
  return imageBuffer;
};

/**
 * Generate image for a scene and save to file
 * @param {string} prompt - Scene prompt
 * @param {string} jobId - Job ID
 * @param {number} sceneNumber - Scene number
 * @param {object} options - Options
 * @returns {Promise<string>} Path to saved image
 */
export const generateSceneImage = async (prompt, jobId, sceneNumber = 1, options = {}) => {
  const {
    aspectRatio = config.video.aspectRatio || '9:16',
  } = options;
  
  const sceneId = generateSceneId(jobId, sceneNumber);
  const outputPath = path.join(config.paths.temp, jobId, `${sceneId}.png`);
  
  logger.info('Generating scene image', { 
    sceneId, 
    promptLength: prompt.length,
    aspectRatio
  });
  
  try {
    // Ensure directory exists
    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    
    // Generate image with retry
    const imageBuffer = await retry(async () => {
      return await generateImage(prompt, { aspectRatio });
    }, config.gemini.maxRetries, config.gemini.retryDelay);
    
    // Save to file
    await fs.writeFile(outputPath, imageBuffer);
    
    logger.info('Scene image saved', { 
      sceneId, 
      outputPath,
      size: imageBuffer.length
    });
    
    return outputPath;
    
  } catch (error) {
    logger.error('Scene image generation failed', { 
      sceneId, 
      error: error.message,
      response: error.response?.data ? JSON.stringify(error.response.data) : undefined
    });
    throw error;
  }
};

/**
 * Generate all scene images
 * @param {Array} scenes - Array of scene objects
 * @param {string} jobId - Job ID
 * @param {Function} onProgress - Progress callback
 * @param {object} options - Options
 * @returns {Promise<Array<string>>} Array of image paths
 */
export const generateAllSceneImages = async (scenes, jobId, onProgress = null, options = {}) => {
  const imagePaths = [];
  const totalScenes = scenes.length;
  
  logger.info('Starting batch image generation', { jobId, totalScenes, options });
  
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const sceneNumber = i + 1;
    
    try {
      if (onProgress) {
        await onProgress({
          stage: 'generating_images',
          current: sceneNumber,
          total: totalScenes,
          message: `🖼️ Generating image ${sceneNumber}/${totalScenes}...`,
        });
      }
      
      const imagePath = await generateSceneImage(
        scene.image_prompt || scene.video_prompt || scene.prompt,
        jobId,
        sceneNumber,
        options
      );
      
      imagePaths.push(imagePath);
      
      logger.info('Scene image completed', { 
        jobId, 
        sceneNumber, 
        progress: `${sceneNumber}/${totalScenes}`,
      });
      
    } catch (error) {
      logger.error('Scene image failed', { 
        jobId, 
        sceneNumber, 
        error: error.message 
      });
      
      // Continue with other scenes
      imagePaths.push(null);
      
      if (onProgress) {
        await onProgress({
          stage: 'generating_images',
          current: sceneNumber,
          total: totalScenes,
          message: `⚠️ Image ${sceneNumber} failed: ${error.message}`,
        });
      }
    }
  }
  
  // Filter out failed scenes
  const successfulImages = imagePaths.filter(p => p !== null);
  
  if (successfulImages.length === 0) {
    throw new Error('All image generations failed');
  }
  
  logger.info('Batch image generation completed', { 
    jobId, 
    successful: successfulImages.length,
    failed: totalScenes - successfulImages.length
  });
  
  return imagePaths;
};

export default {
  generateImage,
  generateSceneImage,
  generateAllSceneImages,
};
