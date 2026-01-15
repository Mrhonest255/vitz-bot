import { GoogleGenerativeAI } from '@google/generative-ai';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';
import { retry } from '../../utils/helpers.js';

const logger = createModuleLogger('GeminiText');

// Initialize Gemini client
const genAI = new GoogleGenerativeAI(config.gemini.apiKey);

/**
 * Generate text using Gemini API
 */
export const generateText = async (prompt, options = {}) => {
  const {
    model = config.gemini.textModel,
    temperature = 0.7,
    maxTokens = 8192, // Increased for longer videos
  } = options;
  
  logger.info('Generating text with Gemini', { model, promptLength: prompt.length, maxTokens });
  
  try {
    const geminiModel = genAI.getGenerativeModel({ model });
    
    const result = await retry(async () => {
      const response = await geminiModel.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature,
          maxOutputTokens: maxTokens,
        },
      });
      
      return response;
    }, config.gemini.maxRetries, config.gemini.retryDelay);
    
    const text = result.response.text();
    logger.info('Text generation successful', { responseLength: text.length });
    
    return text;
  } catch (error) {
    logger.error('Text generation failed', { error: error.message });
    throw error;
  }
};

/**
 * Generate structured JSON response using Gemini
 */
export const generateJSON = async (prompt, schema = null, options = {}) => {
  const { maxTokens = 16384 } = options; // Increased for large scene counts
  
  const jsonPrompt = `${prompt}

CRITICAL: Respond ONLY with valid, COMPLETE JSON. No markdown, no code blocks, no explanations.
Make absolutely sure the JSON is COMPLETE - close all brackets and braces properly.
Do NOT truncate the response - include ALL scenes fully.
${schema ? `The JSON should follow this structure: ${JSON.stringify(schema)}` : ''}`;
  
  const text = await generateText(jsonPrompt, { temperature: 0.5, maxTokens });
  
  try {
    // Clean up potential markdown code blocks
    let cleaned = text.trim();
    if (cleaned.startsWith('```json')) {
      cleaned = cleaned.slice(7);
    }
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.slice(3);
    }
    if (cleaned.endsWith('```')) {
      cleaned = cleaned.slice(0, -3);
    }
    cleaned = cleaned.trim();
    
    // Try to parse directly first
    try {
      return JSON.parse(cleaned);
    } catch (parseError) {
      // If JSON is truncated, try to fix it
      logger.warn('JSON parse failed, attempting to fix truncated response', { error: parseError.message });
      
      // Try to close incomplete JSON
      let fixed = cleaned;
      
      // Remove any incomplete scene at the end
      // Find all complete scenes (scenes that have all closing braces)
      const scenesArrayMatch = fixed.match(/"scenes"\s*:\s*\[/);
      if (scenesArrayMatch) {
        const scenesStart = scenesArrayMatch.index + scenesArrayMatch[0].length;
        const beforeScenes = fixed.substring(0, scenesStart);
        let scenesContent = fixed.substring(scenesStart);
        
        // Find all complete scene objects (those with matching braces)
        const completeScenes = [];
        let depth = 0;
        let currentScene = '';
        let inString = false;
        let escape = false;
        
        for (let i = 0; i < scenesContent.length; i++) {
          const char = scenesContent[i];
          currentScene += char;
          
          if (escape) {
            escape = false;
            continue;
          }
          
          if (char === '\\') {
            escape = true;
            continue;
          }
          
          if (char === '"' && !escape) {
            inString = !inString;
            continue;
          }
          
          if (inString) continue;
          
          if (char === '{') depth++;
          if (char === '}') {
            depth--;
            if (depth === 0) {
              // Complete scene object found
              completeScenes.push(currentScene.trim());
              currentScene = '';
              // Skip comma if present
              if (scenesContent[i + 1] === ',') i++;
            }
          }
        }
        
        if (completeScenes.length > 0) {
          logger.info('Recovered truncated JSON', { completeScenes: completeScenes.length });
          fixed = beforeScenes + completeScenes.join(',\n') + ']}';
          
          try {
            return JSON.parse(fixed);
          } catch (e2) {
            logger.warn('Scene recovery failed, trying simple bracket closing', { error: e2.message });
          }
        }
      }
      
      // Fallback: simple bracket closing
      // Count brackets to find what's missing
      const openBraces = (fixed.match(/{/g) || []).length;
      const closeBraces = (fixed.match(/}/g) || []).length;
      const openBrackets = (fixed.match(/\[/g) || []).length;
      const closeBrackets = (fixed.match(/\]/g) || []).length;
      
      // Remove trailing incomplete content
      fixed = fixed.replace(/,\s*"[^"]*$/, ''); // Remove incomplete key
      fixed = fixed.replace(/,\s*$/, ''); // Remove trailing comma
      
      // Close any open strings (find unmatched quotes)
      const quoteCount = (fixed.match(/"/g) || []).length;
      if (quoteCount % 2 !== 0) {
        fixed += '"';
      }
      
      // Close arrays and objects
      const newOpenBrackets = (fixed.match(/\[/g) || []).length;
      const newCloseBrackets = (fixed.match(/\]/g) || []).length;
      const newOpenBraces = (fixed.match(/{/g) || []).length;
      const newCloseBraces = (fixed.match(/}/g) || []).length;
      
      for (let i = 0; i < (newOpenBrackets - newCloseBrackets); i++) {
        fixed += ']';
      }
      for (let i = 0; i < (newOpenBraces - newCloseBraces); i++) {
        fixed += '}';
      }
      
      try {
        return JSON.parse(fixed);
      } catch (e) {
        logger.error('Failed to fix truncated JSON', { text: text.slice(-500), error: e.message });
        throw new Error('Failed to parse AI response as JSON');
      }
    }
  } catch (error) {
    logger.error('Failed to parse JSON response', { text: text.slice(-500), error: error.message });
    throw new Error('Failed to parse AI response as JSON');
  }
};

/**
 * Split a story into cinematic scene prompts with CHARACTER CONSISTENCY
 */
export const splitStoryIntoScenes = async (storyPrompt, sceneCount, options = {}) => {
  const { mode = 'video', language = 'en', sceneDuration = 6 } = options; // 'video' or 'image', 'en' or 'sw'
  
  logger.info('Splitting story into scenes', { storyPrompt, sceneCount, mode, language, sceneDuration });
  
  // Determine narration language instruction
  const languageInstruction = language === 'sw' 
    ? 'Write the narration in SWAHILI (Kiswahili). Use natural, flowing Swahili suitable for voice narration.'
    : 'Write the narration in ENGLISH. Use natural, flowing English suitable for voice narration.';
  
  // Calculate narration length based on scene duration
  // Average speaking rate: 150 words per minute = 2.5 words per second
  const wordsPerScene = Math.ceil(sceneDuration * 2.5);
  const sentencesPerScene = Math.max(3, Math.ceil(sceneDuration / 2)); // At least 3 sentences, or 1 sentence per 2 seconds
  
  const narrationInstructions = mode === 'image' ? `
- narration: Voiceover narration text for this scene (${sentencesPerScene}-${sentencesPerScene + 2} sentences, approximately ${wordsPerScene}-${wordsPerScene + 10} words). The narration should take about ${sceneDuration} seconds to speak. ${languageInstruction}
  ` : '';
  
  const prompt = `You are a professional cinematographer and screenwriter. Your task is to split a story into exactly ${sceneCount} cinematic scenes for AI ${mode === 'image' ? 'image-to-video' : 'video'} generation.

CRITICAL RULE FOR CHARACTER CONSISTENCY:
- First, identify ALL characters in the story
- Create a DETAILED physical description for each character (age, skin tone, hair color/style, clothing, body type, facial features)
- EVERY scene prompt MUST include the EXACT SAME character description when that character appears
- This ensures the AI generates the SAME looking character across all scenes

STORY TO SPLIT:
"${storyPrompt}"

REQUIREMENTS:
1. Create exactly ${sceneCount} scenes
2. Each scene should be 6-7 seconds when visualized
3. Scenes should flow smoothly from one to the next
4. MAINTAIN VISUAL CONSISTENCY - same characters must look identical in every scene
5. Format for PORTRAIT 9:16 vertical video (like TikTok/Instagram Reels)

For each scene, provide:
- scene_number: The scene number (1 to ${sceneCount})
- characters_present: List of character names in this scene
- character_descriptions: Object with detailed physical descriptions for each character (MUST be identical across all scenes)
- visual_description: Detailed visual description (2-3 sentences)
- camera_movement: Specific camera movement for vertical video
- lighting: Lighting description
- mood: Emotional mood
- ${mode === 'image' ? 'image_prompt' : 'video_prompt'}: A complete AI ${mode === 'image' ? 'image' : 'video'} prompt that MUST include the full character physical descriptions to ensure consistency${narrationInstructions}

EXAMPLE of character_descriptions:
{
  "Maria": "young African woman, mid-20s, dark brown skin, short curly black hair, wearing a red dress with gold jewelry, slender build, warm smile",
  "John": "middle-aged Caucasian man, late 40s, light skin, grey beard, bald head, wearing a blue suit, muscular build"
}

The ${mode === 'image' ? 'image_prompt' : 'video_prompt'} MUST start with the exact character description like:
"A young African woman with dark brown skin, short curly black hair, wearing a red dress with gold jewelry..."

Respond with a JSON object with this structure:
{
  "characters": {
    "CharacterName": "full physical description..."
  },
  "scenes": [
    {
      "scene_number": 1,
      "characters_present": ["CharacterName"],
      "visual_description": "...",
      "camera_movement": "...",
      "lighting": "...",
      "mood": "...",
      "${mode === 'image' ? 'image_prompt' : 'video_prompt'}": "Full detailed prompt starting with character description..."${mode === 'image' ? ',\n      "narration": "Voiceover text for this scene..."' : ''}
    }
  ]
}`;

  const result = await generateJSON(prompt);
  
  // Extract scenes and attach character info
  let scenes = result.scenes || result;
  const characters = result.characters || {};
  
  // Validate scenes
  if (!Array.isArray(scenes) || scenes.length !== sceneCount) {
    logger.warn('Scene count mismatch, adjusting', { 
      expected: sceneCount, 
      got: scenes?.length 
    });
    
    if (Array.isArray(scenes)) {
      if (scenes.length > sceneCount) {
        scenes = scenes.slice(0, sceneCount);
      }
    } else {
      throw new Error(`Expected ${sceneCount} scenes but got ${scenes?.length}`);
    }
  }
  
  // Ensure each scene has character descriptions embedded in prompt
  scenes = scenes.map((scene, idx) => {
    // Attach character reference for consistency
    scene.character_reference = characters;
    
    // Normalize field names - both video_prompt and image_prompt should work
    if (mode === 'image' && scene.image_prompt && !scene.prompt) {
      scene.prompt = scene.image_prompt;
    } else if (scene.video_prompt && !scene.prompt) {
      scene.prompt = scene.video_prompt;
    }
    
    return scene;
  });
  
  logger.info('Story split into scenes successfully with character consistency', { 
    sceneCount: scenes.length,
    characters: Object.keys(characters)
  });
  
  return scenes;
};

/**
 * Enhance a single scene prompt for better video generation
 */
export const enhanceScenePrompt = async (scenePrompt, context = {}) => {
  const { previousScene, nextSceneHint, style } = context;
  
  const prompt = `Enhance this video generation prompt for maximum visual quality and coherence.

ORIGINAL PROMPT:
"${scenePrompt}"

${previousScene ? `PREVIOUS SCENE (for continuity): "${previousScene}"` : ''}
${nextSceneHint ? `NEXT SCENE HINT (for transition): "${nextSceneHint}"` : ''}
${style ? `DESIRED STYLE: ${style}` : ''}

Create an enhanced, detailed prompt that:
1. Maintains visual consistency with the story
2. Includes specific details about lighting, camera, and mood
3. Is optimized for AI video generation
4. Is under 500 characters

Respond with ONLY the enhanced prompt text, no JSON or formatting.`;

  return await generateText(prompt, { temperature: 0.6, maxTokens: 600 });
};

export default {
  generateText,
  generateJSON,
  splitStoryIntoScenes,
  enhanceScenePrompt,
};
