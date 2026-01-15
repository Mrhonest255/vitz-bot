import config from '../../config/index.js';
import { splitStoryIntoScenes, enhanceScenePrompt } from '../gemini/textService.js';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('PromptSplitter');

/**
 * Scene duration presets
 * For longer videos, we use longer scene durations to keep scene count manageable
 * Reduced scene counts to avoid JSON truncation from Gemini
 */
const DURATION_PRESETS = {
  short: { totalSeconds: 30, sceneSeconds: 6, sceneCount: 5 },      // 30 sec = 5 scenes
  medium: { totalSeconds: 60, sceneSeconds: 6, sceneCount: 10 },    // 1 min = 10 scenes
  long: { totalSeconds: 120, sceneSeconds: 8, sceneCount: 15 },     // 2 min = 15 scenes
  youtube3: { totalSeconds: 180, sceneSeconds: 12, sceneCount: 15 }, // 3 min = 15 scenes @ 12s
  youtube5: { totalSeconds: 300, sceneSeconds: 15, sceneCount: 20 }, // 5 min = 20 scenes @ 15s
  youtube10: { totalSeconds: 600, sceneSeconds: 20, sceneCount: 30 }, // 10 min = 30 scenes @ 20s
};

/**
 * Get scene configuration based on total duration
 */
export const getSceneConfig = (totalDurationSeconds) => {
  if (totalDurationSeconds <= 30) {
    return DURATION_PRESETS.short;
  } else if (totalDurationSeconds <= 60) {
    return DURATION_PRESETS.medium;
  } else if (totalDurationSeconds <= 120) {
    return DURATION_PRESETS.long;
  } else if (totalDurationSeconds <= 180) {
    return DURATION_PRESETS.youtube3;
  } else if (totalDurationSeconds <= 300) {
    return DURATION_PRESETS.youtube5;
  } else {
    return DURATION_PRESETS.youtube10;
  }
};

/**
 * Calculate optimal scene count for a given duration
 * For very long videos (10+ min), we split into batches
 */
export const calculateSceneCount = (totalDurationSeconds, sceneDurationSeconds = 6) => {
  const sceneCount = Math.ceil(totalDurationSeconds / sceneDurationSeconds);
  // Ensure minimum 3 scenes and maximum 25 scenes per batch
  // Videos longer than 5 min should use longer scene durations
  return Math.max(3, Math.min(25, sceneCount));
};

/**
 * Split a story prompt into detailed scene prompts
 * @param {string} storyPrompt - The user's story prompt
 * @param {number} totalDuration - Total video duration in seconds
 * @param {object} options - Additional options
 * @returns {Promise<object>} Scene configuration and prompts
 */
export const splitPromptIntoScenes = async (storyPrompt, totalDuration = 60, options = {}) => {
  const {
    style = 'cinematic realism',
    enhancePrompts = true,
    mode = 'video', // 'video' or 'image'
    language = 'en', // 'en' or 'sw' for Swahili
  } = options;
  
  logger.info('Splitting prompt into scenes', { 
    promptLength: storyPrompt.length, 
    totalDuration,
    style,
    mode,
    language,
  });
  
  // Calculate scene configuration
  const sceneConfig = getSceneConfig(totalDuration);
  const sceneCount = calculateSceneCount(totalDuration, sceneConfig.sceneSeconds);
  
  logger.info('Scene configuration calculated', { 
    sceneCount, 
    sceneDuration: sceneConfig.sceneSeconds 
  });
  
  // Split story into scenes using Gemini, pass mode, language, and sceneDuration
  const scenes = await splitStoryIntoScenes(storyPrompt, sceneCount, { 
    mode, 
    language,
    sceneDuration: sceneConfig.sceneSeconds 
  });
  
  // Add duration to each scene so assembler knows how long each should be
  for (const scene of scenes) {
    scene.duration = sceneConfig.sceneSeconds;
  }
  
  // Optionally enhance each scene prompt
  if (enhancePrompts && mode === 'video') {
    logger.info('Enhancing scene prompts');
    
    for (let i = 0; i < scenes.length; i++) {
      const scene = scenes[i];
      const previousScene = i > 0 ? (scenes[i - 1].video_prompt || scenes[i - 1].prompt) : null;
      const nextSceneHint = i < scenes.length - 1 ? scenes[i + 1].visual_description : null;
      
      try {
        const enhanced = await enhanceScenePrompt(
          scene.video_prompt || scene.prompt,
          { previousScene, nextSceneHint, style }
        );
        
        // Keep original and add enhanced version
        scene.original_prompt = scene.video_prompt;
        scene.video_prompt = enhanced.trim();
      } catch (error) {
        logger.warn('Failed to enhance scene prompt', { 
          sceneNumber: i + 1, 
          error: error.message 
        });
        // Keep original prompt if enhancement fails
      }
    }
  }
  
  const result = {
    originalPrompt: storyPrompt,
    totalDuration,
    sceneCount,
    sceneDuration: sceneConfig.sceneSeconds,
    style,
    scenes,
  };
  
  logger.info('Prompt splitting completed', { 
    sceneCount: scenes.length,
    totalDuration,
  });
  
  return result;
};

/**
 * Validate a story prompt
 */
export const validatePrompt = (prompt) => {
  const errors = [];
  
  if (!prompt || typeof prompt !== 'string') {
    errors.push('Prompt is required and must be a string');
    return { valid: false, errors };
  }
  
  const trimmed = prompt.trim();
  
  if (trimmed.length < 10) {
    errors.push('Prompt is too short. Please provide more detail (at least 10 characters)');
  }
  
  if (trimmed.length > 10000) {
    errors.push('Prompt is too long. Please keep it under 10000 characters');
  }
  
  // Check for potentially problematic content (basic check)
  const blockedPatterns = [
    /\b(nude|naked|nsfw|porn|xxx)\b/i,
    /\b(kill|murder|gore|violence)\b/i,
    /\b(hate|racist|sexist)\b/i,
  ];
  
  for (const pattern of blockedPatterns) {
    if (pattern.test(trimmed)) {
      errors.push('Prompt contains content that cannot be processed');
      break;
    }
  }
  
  return {
    valid: errors.length === 0,
    errors,
    sanitized: trimmed,
  };
};

/**
 * Create a summary of scenes for user preview
 */
export const createSceneSummary = (scenes) => {
  return scenes.map((scene, index) => {
    return `Scene ${index + 1}: ${scene.visual_description.substring(0, 80)}...`;
  }).join('\n');
};

/**
 * Pre-defined story templates for quick video generation
 */
export const STORY_TEMPLATES = {
  dayInLife: {
    name: 'A Day in the Life',
    template: 'A cinematic story following {subject} through their day, starting with {morning_activity}, then {afternoon_activity}, and ending with {evening_activity}.',
    variables: ['subject', 'morning_activity', 'afternoon_activity', 'evening_activity'],
  },
  journey: {
    name: 'The Journey',
    template: 'A visual journey of {traveler} traveling from {start_location} to {destination}, experiencing {experiences} along the way.',
    variables: ['traveler', 'start_location', 'destination', 'experiences'],
  },
  transformation: {
    name: 'Transformation',
    template: 'A story showing the transformation of {subject} from {initial_state} to {final_state}, capturing the process of {process}.',
    variables: ['subject', 'initial_state', 'final_state', 'process'],
  },
  nature: {
    name: 'Nature Documentary',
    template: 'A nature documentary showcasing {environment}, featuring {wildlife} in their natural habitat during {time_of_day}.',
    variables: ['environment', 'wildlife', 'time_of_day'],
  },
};

/**
 * Fill a template with provided values
 */
export const fillTemplate = (templateKey, values) => {
  const template = STORY_TEMPLATES[templateKey];
  if (!template) {
    throw new Error(`Template "${templateKey}" not found`);
  }
  
  let filled = template.template;
  for (const [key, value] of Object.entries(values)) {
    filled = filled.replace(`{${key}}`, value);
  }
  
  // Check for unfilled variables
  const unfilled = filled.match(/\{[^}]+\}/g);
  if (unfilled) {
    throw new Error(`Missing template values: ${unfilled.join(', ')}`);
  }
  
  return filled;
};

export default {
  splitPromptIntoScenes,
  validatePrompt,
  createSceneSummary,
  getSceneConfig,
  calculateSceneCount,
  fillTemplate,
  STORY_TEMPLATES,
};
