import { nanoid } from 'nanoid';
import fs from 'fs/promises';
import path from 'path';

/**
 * Generate a unique job ID
 */
export const generateJobId = () => {
  return `job_${nanoid(12)}`;
};

/**
 * Generate a unique scene ID
 */
export const generateSceneId = (jobId, sceneNumber) => {
  return `${jobId}_scene_${String(sceneNumber).padStart(2, '0')}`;
};

/**
 * Sleep for specified milliseconds
 */
export const sleep = (ms) => {
  return new Promise(resolve => setTimeout(resolve, ms));
};

/**
 * Retry a function with exponential backoff
 */
export const retry = async (fn, maxRetries = 3, baseDelay = 1000) => {
  let lastError;
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      
      if (attempt === maxRetries) {
        throw error;
      }
      
      const delay = baseDelay * Math.pow(2, attempt - 1);
      await sleep(delay);
    }
  }
  
  throw lastError;
};

/**
 * Format duration from seconds to MM:SS
 */
export const formatDuration = (seconds) => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
};

/**
 * Format file size to human readable
 */
export const formatFileSize = (bytes) => {
  const units = ['B', 'KB', 'MB', 'GB'];
  let unitIndex = 0;
  let size = bytes;
  
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }
  
  return `${size.toFixed(2)} ${units[unitIndex]}`;
};

/**
 * Check if file exists
 */
export const fileExists = async (filePath) => {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
};

/**
 * Get file size in bytes
 */
export const getFileSize = async (filePath) => {
  try {
    const stats = await fs.stat(filePath);
    return stats.size;
  } catch {
    return 0;
  }
};

/**
 * Delete file if exists
 */
export const deleteFile = async (filePath) => {
  try {
    await fs.unlink(filePath);
    return true;
  } catch {
    return false;
  }
};

/**
 * Delete directory recursively
 */
export const deleteDirectory = async (dirPath) => {
  try {
    await fs.rm(dirPath, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
};

/**
 * Ensure directory exists
 */
export const ensureDirectory = async (dirPath) => {
  try {
    await fs.mkdir(dirPath, { recursive: true });
    return true;
  } catch {
    return false;
  }
};

/**
 * List files in directory with extension filter
 */
export const listFiles = async (dirPath, extension = null) => {
  try {
    const files = await fs.readdir(dirPath);
    
    if (extension) {
      return files.filter(f => f.endsWith(extension));
    }
    
    return files;
  } catch {
    return [];
  }
};

/**
 * Sanitize filename
 */
export const sanitizeFilename = (filename) => {
  return filename
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .substring(0, 100);
};

/**
 * Parse video command from message
 */
export const parseVideoCommand = (message) => {
  const trimmed = message.trim();
  
  // ==========================================
  // SIMPLIFIED COMMANDS (NEW - User Friendly)
  // ==========================================
  
  // /short - 30-45 sec English short (alias for /imagevideo30)
  const shortMatch = trimmed.match(/^\/short\s+(.+)$/is);
  if (shortMatch) {
    return {
      command: 'imagevideo',
      prompt: shortMatch[1].trim(),
      duration: 30,
      mode: 'imagevideo',
      language: 'en',
    };
  }
  
  // /short60 - 60 sec English short (alias for /imagevideo)
  const short60Match = trimmed.match(/^\/short60\s+(.+)$/is);
  if (short60Match) {
    return {
      command: 'imagevideo',
      prompt: short60Match[1].trim(),
      duration: 60,
      mode: 'imagevideo',
      language: 'en',
    };
  }
  
  // /shortsw - 30-45 sec Swahili short (alias for /imagevideosw30)
  const shortSwMatch = trimmed.match(/^\/shortsw\s+(.+)$/is);
  if (shortSwMatch) {
    return {
      command: 'imagevideo',
      prompt: shortSwMatch[1].trim(),
      duration: 30,
      mode: 'imagevideo',
      language: 'sw',
    };
  }
  
  // /shortsw60 - 60 sec Swahili short (alias for /imagevideosw)
  const shortSw60Match = trimmed.match(/^\/shortsw60\s+(.+)$/is);
  if (shortSw60Match) {
    return {
      command: 'imagevideo',
      prompt: shortSw60Match[1].trim(),
      duration: 60,
      mode: 'imagevideo',
      language: 'sw',
    };
  }
  
  // /faceless - 2-3 min faceless video (16:9 YouTube)
  const facelessMatch = trimmed.match(/^\/faceless\s+(.+)$/is);
  if (facelessMatch) {
    return {
      command: 'imagevideo',
      prompt: facelessMatch[1].trim(),
      duration: 180, // 3 minutes
      mode: 'imagevideo',
      language: 'en',
      aspectRatio: '16:9',
    };
  }
  
  // /faceless5 - 5 min faceless video (16:9 YouTube)
  const faceless5Match = trimmed.match(/^\/faceless5\s+(.+)$/is);
  if (faceless5Match) {
    return {
      command: 'imagevideo',
      prompt: faceless5Match[1].trim(),
      duration: 300, // 5 minutes
      mode: 'imagevideo',
      language: 'en',
      aspectRatio: '16:9',
    };
  }
  
  // /myshort - Use own media, 30 sec English (alias for /myvideo)
  const myShortMatch = trimmed.match(/^\/myshort\s+(.+)$/is);
  if (myShortMatch) {
    return {
      command: 'myvideo',
      prompt: myShortMatch[1].trim(),
      language: 'en',
      aspectRatio: '9:16',
    };
  }
  
  // /myshort60 - Use own media, 60 sec English
  const myShort60Match = trimmed.match(/^\/myshort60\s+(.+)$/is);
  if (myShort60Match) {
    return {
      command: 'myvideo',
      prompt: myShort60Match[1].trim(),
      language: 'en',
      aspectRatio: '9:16',
    };
  }
  
  // ==========================================
  // VEO 3 DISABLED - Too expensive ($24/minute!)
  // ==========================================
  const veo3Match = trimmed.match(/^\/video(30|2min)?\s+(.+)$/is);
  if (veo3Match) {
    return {
      command: 'veo3_disabled',
      prompt: veo3Match[2]?.trim() || '',
    };
  }
  
  // ==========================================
  // ORIGINAL COMMANDS (Still work for backward compatibility)
  // ==========================================
  
  // Match /imagevideo command (Image + Voiceover mode)
  const imageVideoMatch = trimmed.match(/^\/imagevideo\s+(.+)$/is);
  if (imageVideoMatch) {
    return {
      command: 'imagevideo',
      prompt: imageVideoMatch[1].trim(),
      duration: 60,
      mode: 'imagevideo',
      language: 'en',
    };
  }
  
  // Match /imagevideo30 for 30 seconds
  const imageVideo30Match = trimmed.match(/^\/imagevideo30\s+(.+)$/is);
  if (imageVideo30Match) {
    return {
      command: 'imagevideo',
      prompt: imageVideo30Match[1].trim(),
      duration: 30,
      mode: 'imagevideo',
      language: 'en',
    };
  }
  
  // Match /imagevideo2min for 2 minutes
  const imageVideo2Match = trimmed.match(/^\/imagevideo2min\s+(.+)$/is);
  if (imageVideo2Match) {
    return {
      command: 'imagevideo',
      prompt: imageVideo2Match[1].trim(),
      duration: 120,
      mode: 'imagevideo',
      language: 'en',
    };
  }
  
  // Match /imagevideo5min for 5 minutes
  const imageVideo5Match = trimmed.match(/^\/imagevideo5min\s+(.+)$/is);
  if (imageVideo5Match) {
    return {
      command: 'imagevideo',
      prompt: imageVideo5Match[1].trim(),
      duration: 300,
      mode: 'imagevideo',
      language: 'en',
    };
  }
  
  // Match /imagevideosw command (Swahili voiceover)
  const imageVideoSwMatch = trimmed.match(/^\/imagevideosw\s+(.+)$/is);
  if (imageVideoSwMatch) {
    return {
      command: 'imagevideo',
      prompt: imageVideoSwMatch[1].trim(),
      duration: 60,
      mode: 'imagevideo',
      language: 'sw',
    };
  }
  
  // Match /imagevideosw30 for 30 seconds Swahili
  const imageVideoSw30Match = trimmed.match(/^\/imagevideosw30\s+(.+)$/is);
  if (imageVideoSw30Match) {
    return {
      command: 'imagevideo',
      prompt: imageVideoSw30Match[1].trim(),
      duration: 30,
      mode: 'imagevideo',
      language: 'sw',
    };
  }
  
  // Match /imagevideosw2min for 2 minutes Swahili
  const imageVideoSw2Match = trimmed.match(/^\/imagevideosw2min\s+(.+)$/is);
  if (imageVideoSw2Match) {
    return {
      command: 'imagevideo',
      prompt: imageVideoSw2Match[1].trim(),
      duration: 120,
      mode: 'imagevideo',
      language: 'sw',
    };
  }
  
  // Match /imagevideosw5min for 5 minutes Swahili
  const imageVideoSw5Match = trimmed.match(/^\/imagevideosw5min\s+(.+)$/is);
  if (imageVideoSw5Match) {
    return {
      command: 'imagevideo',
      prompt: imageVideoSw5Match[1].trim(),
      duration: 300,
      mode: 'imagevideo',
      language: 'sw',
    };
  }
  
  // ==========================================
  // YOUTUBE MODE - 16:9 Landscape Videos
  // ==========================================
  
  // Match /youtube command (3 minutes, 16:9, English)
  const youtubeMatch = trimmed.match(/^\/youtube\s+(.+)$/is);
  if (youtubeMatch) {
    return {
      command: 'imagevideo',
      prompt: youtubeMatch[1].trim(),
      duration: 180, // 3 minutes
      mode: 'imagevideo',
      language: 'en',
      aspectRatio: '16:9',
    };
  }
  
  // Match /youtube5min for 5 minutes
  const youtube5Match = trimmed.match(/^\/youtube5min\s+(.+)$/is);
  if (youtube5Match) {
    return {
      command: 'imagevideo',
      prompt: youtube5Match[1].trim(),
      duration: 300, // 5 minutes
      mode: 'imagevideo',
      language: 'en',
      aspectRatio: '16:9',
    };
  }
  
  // Match /youtube10min for 10 minutes
  const youtube10Match = trimmed.match(/^\/youtube10min\s+(.+)$/is);
  if (youtube10Match) {
    return {
      command: 'imagevideo',
      prompt: youtube10Match[1].trim(),
      duration: 600, // 10 minutes
      mode: 'imagevideo',
      language: 'en',
      aspectRatio: '16:9',
    };
  }
  
  // Match /youtubesw command (3 minutes, 16:9, Swahili)
  const youtubeSwMatch = trimmed.match(/^\/youtubesw\s+(.+)$/is);
  if (youtubeSwMatch) {
    return {
      command: 'imagevideo',
      prompt: youtubeSwMatch[1].trim(),
      duration: 180, // 3 minutes
      mode: 'imagevideo',
      language: 'sw',
      aspectRatio: '16:9',
    };
  }
  
  // Match /youtubesw5min for 5 minutes Swahili
  const youtubeSw5Match = trimmed.match(/^\/youtubesw5min\s+(.+)$/is);
  if (youtubeSw5Match) {
    return {
      command: 'imagevideo',
      prompt: youtubeSw5Match[1].trim(),
      duration: 300, // 5 minutes
      mode: 'imagevideo',
      language: 'sw',
      aspectRatio: '16:9',
    };
  }
  
  // Match /youtubesw10min for 10 minutes Swahili
  const youtubeSw10Match = trimmed.match(/^\/youtubesw10min\s+(.+)$/is);
  if (youtubeSw10Match) {
    return {
      command: 'imagevideo',
      prompt: youtubeSw10Match[1].trim(),
      duration: 600, // 10 minutes
      mode: 'imagevideo',
      language: 'sw',
      aspectRatio: '16:9',
    };
  }
  
  // ==========================================
  // USER MEDIA MODE - /myvideo (cheapest!)
  // ==========================================
  
  // Match /myvideo command (English, 9:16)
  const myVideoMatch = trimmed.match(/^\/myvideo\s+(.+)$/is);
  if (myVideoMatch) {
    return {
      command: 'myvideo',
      prompt: myVideoMatch[1].trim(),
      language: 'en',
      aspectRatio: '9:16',
    };
  }
  
  // Match /myvideosw (Swahili, 9:16)
  const myVideoSwMatch = trimmed.match(/^\/myvideosw\s+(.+)$/is);
  if (myVideoSwMatch) {
    return {
      command: 'myvideo',
      prompt: myVideoSwMatch[1].trim(),
      language: 'sw',
      aspectRatio: '9:16',
    };
  }
  
  // Match /myvideo16 (English, 16:9 YouTube)
  const myVideo16Match = trimmed.match(/^\/myvideo16\s+(.+)$/is);
  if (myVideo16Match) {
    return {
      command: 'myvideo',
      prompt: myVideo16Match[1].trim(),
      language: 'en',
      aspectRatio: '16:9',
    };
  }
  
  // Match /myvideo16sw (Swahili, 16:9 YouTube)
  const myVideo16SwMatch = trimmed.match(/^\/myvideo16sw\s+(.+)$/is);
  if (myVideo16SwMatch) {
    return {
      command: 'myvideo',
      prompt: myVideo16SwMatch[1].trim(),
      language: 'sw',
      aspectRatio: '16:9',
    };
  }
  
  // Match /myclear command
  if (trimmed === '/myclear') {
    return { command: 'myclear' };
  }
  
  // Match /mycount command
  if (trimmed === '/mycount') {
    return { command: 'mycount' };
  }
  
  // Match /status command
  if (trimmed === '/status') {
    return { command: 'status' };
  }
  
  // Match /help command
  if (trimmed === '/help' || trimmed === '/start') {
    return { command: 'help' };
  }
  
  // Match /cancel command
  if (trimmed === '/cancel') {
    return { command: 'cancel' };
  }
  
  // Match /abort command (alias for cancel)
  if (trimmed === '/abort' || trimmed === '/stop') {
    return { command: 'cancel' };
  }
  
  // ==========================================
  // PAYMENT COMMANDS
  // ==========================================
  
  // Match /pricing command
  if (trimmed === '/pricing') {
    return { command: 'pricing' };
  }
  
  // Match /balance command
  if (trimmed === '/balance') {
    return { command: 'balance' };
  }
  
  // Match /buy command with plan and phone number
  // Usage: /buy <plan> <phone>
  // Example: /buy creator 0712345678
  const buyMatch = trimmed.match(/^\/buy\s+(\w+)\s+([\d\+]+)$/i);
  if (buyMatch) {
    return { 
      command: 'buy', 
      planId: buyMatch[1].toLowerCase(),
      phoneNumber: buyMatch[2],
    };
  }
  
  // Match /buy command with just plan (show usage)
  const buyPlanOnlyMatch = trimmed.match(/^\/buy\s*(\w*)$/i);
  if (buyPlanOnlyMatch) {
    return { 
      command: 'buy', 
      planId: buyPlanOnlyMatch[1] || null,
      phoneNumber: null,
    };
  }
  
  // Match /verify command - check payment status
  // Usage: /verify <order_id>
  const verifyMatch = trimmed.match(/^\/verify\s+(.+)$/i);
  if (verifyMatch) {
    return { 
      command: 'verify', 
      orderId: verifyMatch[1].trim(),
    };
  }
  
  // Match /buycard command with plan and email (for international card payments)
  // Usage: /buycard <plan> <email>
  // Example: /buycard creator user@email.com
  const buyCardMatch = trimmed.match(/^\/buycard\s+(\w+)\s+(\S+@\S+\.\S+)$/i);
  if (buyCardMatch) {
    return { 
      command: 'buycard', 
      planId: buyCardMatch[1].toLowerCase(),
      email: buyCardMatch[2].toLowerCase(),
    };
  }
  
  // Match /buycard with just plan (show usage)
  const buyCardPlanOnlyMatch = trimmed.match(/^\/buycard\s*(\w*)$/i);
  if (buyCardPlanOnlyMatch) {
    return { 
      command: 'buycard', 
      planId: buyCardPlanOnlyMatch[1] || null,
      email: null,
    };
  }
  
  // ==========================================
  // AD VIDEO COMMANDS - Tanzania Business Ads
  // ==========================================
  
  // Match /ad command - start ad conversation
  if (trimmed === '/ad' || trimmed === '/tangazo') {
    return { command: 'ad' };
  }
  
  // Match /adpricing command
  if (trimmed === '/adpricing' || trimmed === '/adprice') {
    return { command: 'adpricing' };
  }
  
  // Match /testcard command - test card payment with $0.50
  // Usage: /testcard <email>
  const testCardMatch = trimmed.match(/^\/testcard\s+(\S+@\S+\.\S+)$/i);
  if (testCardMatch) {
    return { 
      command: 'testcard', 
      email: testCardMatch[1].toLowerCase(),
    };
  }
  
  // Match /testcard without email (show usage)
  if (trimmed === '/testcard') {
    return { 
      command: 'testcard', 
      email: null,
    };
  }
  
  // ==========================================
  // MUSIC VIDEO MODE - AI Music + AI Images
  // ==========================================
  
  // Match /music command (1 minute music video)
  const musicMatch = trimmed.match(/^\/music\s+(.+)$/is);
  if (musicMatch) {
    return {
      command: 'musicvideo',
      prompt: musicMatch[1].trim(),
      duration: 60,
      genre: 'cinematic',
      aspectRatio: '9:16',
    };
  }
  
  // Match /music2min command (2 minutes)
  const music2Match = trimmed.match(/^\/music2min\s+(.+)$/is);
  if (music2Match) {
    return {
      command: 'musicvideo',
      prompt: music2Match[1].trim(),
      duration: 120,
      genre: 'cinematic',
      aspectRatio: '9:16',
    };
  }
  
  // Match /music3min command (3 minutes)
  const music3Match = trimmed.match(/^\/music3min\s+(.+)$/is);
  if (music3Match) {
    return {
      command: 'musicvideo',
      prompt: music3Match[1].trim(),
      duration: 180,
      genre: 'cinematic',
      aspectRatio: '9:16',
    };
  }
  
  // Match /musicyt command (YouTube 16:9)
  const musicYtMatch = trimmed.match(/^\/musicyt\s+(.+)$/is);
  if (musicYtMatch) {
    return {
      command: 'musicvideo',
      prompt: musicYtMatch[1].trim(),
      duration: 180,
      genre: 'cinematic',
      aspectRatio: '16:9',
    };
  }
  
  // Match /musicgenres command
  if (trimmed === '/musicgenres') {
    return { command: 'musicgenres' };
  }
  
  // ==========================================
  // ADMIN COMMANDS
  // ==========================================
  
  // /admin or /admin help
  if (trimmed === '/admin' || trimmed === '/admin help') {
    return { command: 'admin', subCommand: 'help', args: [] };
  }
  
  // /admin <subcommand> [args...]
  const adminMatch = trimmed.match(/^\/admin\s+(\S+)(?:\s+(.*))?$/is);
  if (adminMatch) {
    const subCommand = adminMatch[1].toLowerCase();
    const argsStr = adminMatch[2] || '';
    const args = argsStr.trim().split(/\s+/).filter(a => a.length > 0);
    return {
      command: 'admin',
      subCommand,
      args,
    };
  }
  
  return null;
};

/**
 * Get progress emoji
 */
export const getProgressEmoji = (current, total) => {
  const percentage = (current / total) * 100;
  
  if (percentage === 100) return '✅';
  if (percentage >= 75) return '🟢';
  if (percentage >= 50) return '🟡';
  if (percentage >= 25) return '🟠';
  return '🔴';
};

/**
 * Format progress message
 */
export const formatProgressMessage = (current, total, stage = 'scene') => {
  const emoji = getProgressEmoji(current, total);
  const percentage = Math.round((current / total) * 100);
  
  return `${emoji} ${stage} ${current}/${total} (${percentage}%)`;
};

/**
 * Calculate estimated time remaining
 */
export const estimateTimeRemaining = (startTime, current, total) => {
  if (current === 0) return 'Calculating...';
  
  const elapsed = Date.now() - startTime;
  const avgTimePerItem = elapsed / current;
  const remaining = (total - current) * avgTimePerItem;
  
  const minutes = Math.floor(remaining / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);
  
  if (minutes > 0) {
    return `~${minutes}m ${seconds}s remaining`;
  }
  return `~${seconds}s remaining`;
};

/**
 * Validate user ID format
 */
export const isValidUserId = (userId) => {
  // WhatsApp format: 1234567890@s.whatsapp.net
  // Telegram format: numeric ID
  return typeof userId === 'string' && userId.length > 0;
};

/**
 * Extract phone number from WhatsApp JID
 */
export const extractPhoneFromJid = (jid) => {
  if (!jid) return null;
  return jid.split('@')[0];
};

/**
 * Create error response object
 */
export const createErrorResponse = (message, code = 'ERROR') => {
  return {
    success: false,
    error: {
      code,
      message,
    },
  };
};

/**
 * Create success response object
 */
export const createSuccessResponse = (data = {}, message = 'Success') => {
  return {
    success: true,
    message,
    data,
  };
};
