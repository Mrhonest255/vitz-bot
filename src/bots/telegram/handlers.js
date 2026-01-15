import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';
import { getFileSize, formatFileSize } from '../../utils/helpers.js';
import { addJob, canUserSubmitJob, cancelUserJob, getQueueStats } from '../../queue/jobQueue.js';
import { cleanupJob } from '../../services/storage/cleanupService.js';
import {
  sendMessage,
  sendVideo,
  sendDocument,
  sendChatAction,
  editMessage,
} from './client.js';

const logger = createModuleLogger('TelegramHandler');

// Store for tracking message IDs for edits
const userProgressMessages = new Map();

/**
 * Help message
 */
const HELP_MESSAGE = `🎬 *VIF Video Generator Bot*

Welcome! I can generate AI-powered videos from your story prompts.

*Commands:*
• /video <prompt> - Generate a 1-minute video
• /video30 <prompt> - Generate a 30-second video
• /video2min <prompt> - Generate a 2-minute video
• /status - Check your current job status
• /cancel - Cancel your current job
• /help - Show this help message

*Example:*
\`/video A cinematic story of a woman leaving her house, walking to the market, buying vegetables, and returning home.\`

*Tips:*
• Be descriptive with your prompts
• Include mood, setting, and actions
• One video at a time per user

Made with ❤️ by VIF Team`;

/**
 * Check if user is allowed (monetization hook)
 */
const checkUserAllowed = async (userId) => {
  if (!config.payment.enabled) {
    return { allowed: true };
  }
  
  // Placeholder for payment verification
  return { allowed: true };
};

/**
 * Handle incoming message/command
 */
export const handleMessage = async (data) => {
  const { command, userId, chatId, ctx, prompt, duration, text } = data;
  
  logger.info('Processing command', { userId, command });
  
  switch (command) {
    case 'start':
    case 'help':
      await handleHelp(chatId);
      break;
      
    case 'status':
      await handleStatus(chatId, userId);
      break;
      
    case 'cancel':
      await handleCancel(chatId, userId);
      break;
      
    case 'video':
      await handleVideoGeneration(chatId, userId, prompt, duration, ctx);
      break;
      
    default:
      // Handle as potential video prompt if text provided
      if (text && text.length > 10) {
        await sendMessage(chatId, 
          '💡 To generate a video, use the /video command:\n\n' +
          `/video ${text.substring(0, 50)}...`
        );
      }
  }
};

/**
 * Handle /help command
 */
const handleHelp = async (chatId) => {
  await sendMessage(chatId, HELP_MESSAGE);
};

/**
 * Handle /status command
 */
const handleStatus = async (chatId, userId) => {
  const stats = getQueueStats();
  
  if (!canUserSubmitJob(userId)) {
    await sendMessage(chatId, 
      `📊 *Your Job Status*\n\n` +
      `🔄 You have a video being generated.\n` +
      `Please wait for it to complete or use /cancel.\n\n` +
      `*Queue Stats:*\n` +
      `• Jobs in queue: ${stats.queueLength}\n` +
      `• Active users: ${stats.activeUsers}`
    );
  } else {
    await sendMessage(chatId, 
      `📊 *Status*\n\n` +
      `✅ You can submit a new video.\n\n` +
      `*Queue Stats:*\n` +
      `• Jobs in queue: ${stats.queueLength}\n` +
      `• Active users: ${stats.activeUsers}`
    );
  }
};

/**
 * Handle /cancel command
 */
const handleCancel = async (chatId, userId) => {
  const cancelled = await cancelUserJob(userId);
  
  if (cancelled) {
    await sendMessage(chatId, '❌ Your video generation has been cancelled.');
    userProgressMessages.delete(userId);
  } else {
    await sendMessage(chatId, '❓ You don\'t have any active jobs to cancel.');
  }
};

/**
 * Handle video generation
 */
const handleVideoGeneration = async (chatId, userId, prompt, duration, ctx) => {
  // Validate prompt
  if (!prompt || prompt.length < 10) {
    await sendMessage(chatId, 
      '❌ Please provide a detailed prompt.\n\n' +
      '*Example:*\n' +
      `/video A cinematic story of a sunset over the ocean with waves crashing on the beach.`
    );
    return;
  }
  
  // Check user allowed (monetization)
  const allowed = await checkUserAllowed(userId);
  if (!allowed.allowed) {
    await sendMessage(chatId, 
      `🔒 *Access Restricted*\n\n${allowed.message || 'Please subscribe to use this service.'}`
    );
    return;
  }
  
  // Check if user can submit
  if (!canUserSubmitJob(userId)) {
    await sendMessage(chatId, 
      '⚠️ You already have a video being generated.\n' +
      'Please wait for it to complete or use /cancel.'
    );
    return;
  }
  
  // Send initial status
  await sendChatAction(chatId, 'typing');
  const statusMsg = await ctx.reply(
    `⏳ *Starting Video Generation*\n\n` +
    `📝 Prompt: "${prompt.substring(0, 100)}${prompt.length > 100 ? '...' : ''}"\n` +
    `⏱️ Duration: ${duration} seconds\n\n` +
    `This may take several minutes. I'll keep you updated!`,
    { parse_mode: 'Markdown' }
  );
  
  const statusMessageId = statusMsg.message_id;
  userProgressMessages.set(userId, { chatId, messageId: statusMessageId });
  
  let lastProgressText = '';
  
  try {
    // Add job to queue
    const queueInfo = await addJob(userId, prompt, {
      duration,
      style: 'cinematic realism',
      
      // Progress callback
      onProgress: async (job) => {
        const progressText = formatProgressUpdate(job);
        
        // Only edit if message changed
        if (progressText && progressText !== lastProgressText) {
          lastProgressText = progressText;
          
          try {
            await editMessage(chatId, statusMessageId, progressText);
          } catch (error) {
            // Message might be too old to edit
            logger.debug('Failed to edit message', { error: error.message });
          }
        }
      },
      
      // Completion callback
      onComplete: async (job) => {
        try {
          const videoPath = job.result.videoPath;
          const fileSize = await getFileSize(videoPath);
          
          // Telegram video limit is 50MB
          const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
          
          await sendChatAction(chatId, 'upload_video');
          
          if (fileSize <= MAX_VIDEO_SIZE) {
            // Send as video
            await sendVideo(chatId, videoPath, 
              `✅ *Your Video is Ready!*\n\n` +
              `⏱️ Duration: ${job.result.durationFormatted}\n` +
              `📦 Size: ${job.result.fileSizeFormatted}\n` +
              `🎬 Scenes: ${job.result.sceneCount}`
            );
          } else {
            // Send as document
            await sendDocument(chatId, videoPath, 
              `vif_video_${Date.now()}.mp4`,
              `✅ *Your Video is Ready!*\n\n` +
              `⏱️ Duration: ${job.result.durationFormatted}\n` +
              `📦 Size: ${job.result.fileSizeFormatted}\n` +
              `🎬 Scenes: ${job.result.sceneCount}\n\n` +
              `_Sent as document due to large file size._`
            );
          }
          
          // Delete progress message
          try {
            await ctx.telegram.deleteMessage(chatId, statusMessageId);
          } catch (e) {
            // Ignore
          }
          
          // Schedule cleanup
          setTimeout(async () => {
            await cleanupJob(job.id);
          }, config.cleanup.afterMinutes * 60 * 1000);
          
        } catch (error) {
          logger.error('Failed to send video', { error: error.message });
          await sendMessage(chatId, 
            `✅ Video generated but failed to send.\n\n` +
            `Error: ${error.message}\n\n` +
            `Please try again or contact support.`
          );
        }
        
        userProgressMessages.delete(userId);
      },
      
      // Error callback
      onError: async (error, job) => {
        await sendMessage(chatId, 
          `❌ *Video Generation Failed*\n\n` +
          `Error: ${error.message}\n\n` +
          `Please try again with a different prompt or contact support.`
        );
        
        userProgressMessages.delete(userId);
      },
    });
    
    // Send queue position if not immediate
    if (queueInfo.queuePosition > 1) {
      await sendMessage(chatId, 
        `📋 *Queued*\n\n` +
        `Position in queue: ${queueInfo.queuePosition}\n` +
        `Estimated wait: ~${queueInfo.estimatedWait} minutes`
      );
    }
    
  } catch (error) {
    logger.error('Failed to add job', { error: error.message });
    await sendMessage(chatId, `❌ *Error*\n\n${error.message}`);
  }
};

/**
 * Format progress update message
 */
const formatProgressUpdate = (job) => {
  const { stage, current, total, message } = job.progress || {};
  
  if (!stage) return '';
  
  let statusText = '';
  
  switch (stage) {
    case 'splitting':
      statusText = '📝 *Analyzing your story...*';
      break;
      
    case 'generating':
      const percent = total > 0 ? Math.round((current / total) * 100) : 0;
      const progressBar = createProgressBar(current, total);
      statusText = 
        `🎬 *Generating Scenes*\n\n` +
        `${progressBar}\n` +
        `Scene ${current}/${total} (${percent}%)\n\n` +
        `${getSceneEmojis(current, total)}`;
      break;
      
    case 'stitching':
      statusText = '🎞️ *Stitching scenes together...*';
      break;
      
    case 'finalizing':
      statusText = '📦 *Finalizing your video...*';
      break;
      
    case 'completed':
      statusText = '✅ *Video complete!*';
      break;
      
    case 'failed':
      statusText = `❌ ${message || 'Generation failed'}`;
      break;
      
    default:
      statusText = message || '⏳ *Processing...*';
  }
  
  return statusText;
};

/**
 * Create ASCII progress bar
 */
const createProgressBar = (current, total) => {
  const width = 10;
  const filled = Math.round((current / total) * width);
  const empty = width - filled;
  
  return `\`[${'█'.repeat(filled)}${'░'.repeat(empty)}]\``;
};

/**
 * Get scene completion emojis
 */
const getSceneEmojis = (current, total) => {
  let emojis = '';
  for (let i = 1; i <= total; i++) {
    if (i <= current) {
      emojis += '🟢';
    } else if (i === current + 1) {
      emojis += '🔵';
    } else {
      emojis += '⚪';
    }
  }
  return emojis;
};

export default {
  handleMessage,
};
