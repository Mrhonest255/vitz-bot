import config from '../../config/index.js';
import path from 'path';
import fs from 'fs/promises';
import { createModuleLogger } from '../../utils/logger.js';
import { parseVideoCommand, extractPhoneFromJid, getFileSize, formatFileSize, generateJobId } from '../../utils/helpers.js';
import { addJob, canUserSubmitJob, cancelUserJob, getQueueStats } from '../../queue/jobQueue.js';
import { cleanupJob } from '../../services/storage/cleanupService.js';
import { generateImageVideo } from '../../services/video/imageVideoGenerator.js';
import { generateUserMediaVideo } from '../../services/video/userVideoGenerator.js';
import { generateMusicVideo } from '../../services/video/musicVideoGenerator.js';
import { getAvailableGenres, getAvailableMoods } from '../../services/music/musicGptService.js';
import { canGenerateVideo, deductCredits, getBalanceMessage, addCredits, checkAndWelcomeUser, getWelcomeMessage } from '../../services/payment/userCreditsService.js';
import { 
  getPricingMessage, 
  getAdPricingMessage,
  createPaymentRequest, 
  createAdPaymentRequest,
  createCardCheckout, 
  createTestCardPayment,
  checkPaymentStatus, 
  PRICING_PLANS,
  AD_PRICING,
} from '../../services/payment/zenoPayService.js';
import {
  startAdConversation,
  hasActiveAdConversation,
  processAdResponse,
  generateAdPrompt,
} from '../../services/ad/adConversationService.js';
import {
  addMediaToCollection,
  getMediaCount,
  getUserCollection,
  clearUserCollection,
  finalizeCollection,
  hasActiveCollection,
  setCollectionAspectRatio,
  setCollectionLanguage,
} from '../../services/media/userMediaService.js';
import {
  isAdmin,
  isUserBanned,
  getSystemStats,
  getAllUsers,
  getUserDetails,
  adminAddCredits,
  adminRemoveCredits,
  adminSetCredits,
  banUser,
  unbanUser,
  getRecentPayments,
  getTopUsers,
  getTopVideoUsers,
  searchUsers,
  deleteUser,
  resetUser,
  getAllUserIds,
  formatStatsMessage,
  formatUserMessage,
  getAdminHelpMessage,
} from '../../services/admin/adminService.js';
import {
  sendMessage,
  sendVideo,
  sendDocument,
  sendTyping,
  stopTyping,
  reactToMessage,
  downloadMedia,
} from './client.js';

const logger = createModuleLogger('WhatsAppHandler');

// Store for tracking message updates per user
const userProgressMessages = new Map();

/**
 * Help message
 */
const HELP_MESSAGE = `🎬 *VIF – Faceless Video Generator Bot*
Create viral Shorts & faceless videos in minutes (no editing skills).

VIF helps creators post DAILY without cameras, apps, or complex tools.
Perfect for TikTok, Instagram Reels & YouTube Shorts.

━━━━━━━━━━━━━━━━━━
🚀 *WHAT VIF DOES (SIMPLE)*
━━━━━━━━━━━━━━━━━━
• Turns text ideas into short vertical videos
• Auto images + AI voice + background music
• Optimized for faceless & automation channels
• No prompt engineering needed

You just send an idea.
VIF does the rest.

━━━━━━━━━━━━━━━━━━
🔥 *CORE COMMANDS (SIMPLIFIED)*
━━━━━━━━━━━━━━━━━━

▶️ *SHORT VIDEOS (9:16 – Vertical)*

• /short <idea>
  → 30–45 sec viral short (English)

• /short60 <idea>
  → 60 sec short (English)

• /shortsw <idea>
  → 30–45 sec Swahili short

• /shortsw60 <idea>
  → 60 sec Swahili short

Examples:
• /short dark psychology facts
• /short60 motivational success story
• /shortsw historia ya kushangaza

━━━━━━━━━━━━━━━━━━
🎭 *FACELESS YOUTUBE VIDEOS*
━━━━━━━━━━━━━━━━━━

• /faceless <idea>
  → 2–3 min faceless video (16:9)

• /faceless5 <idea>
  → 5 min faceless video

━━━━━━━━━━━━━━━━━━
🖼️ *USE YOUR OWN MEDIA (CHEAPEST)*
━━━━━━━━━━━━━━━━━━
1. Send your images or short clips
2. Then type:

• /myshort <description>
• /myshort60 <description>
• /myclear – clear uploaded media

━━━━━━━━━━━━━━━━━━
⚙️ *UTILITY COMMANDS*
━━━━━━━━━━━━━━━━━━
• /status – check progress
• /cancel – cancel job
• /help – show menu

━━━━━━━━━━━━━━━━━━
💡 *WHAT PEOPLE USE VIF FOR*
━━━━━━━━━━━━━━━━━━
• Faceless YouTube channels
• TikTok & Reels daily posting
• Motivation & quotes videos
• Facts / history / horror shorts
• AI music & background visuals

━━━━━━━━━━━━━━━━━━
Made with ❤️ by VIF Team`;

/**
 * Check if user is allowed (monetization hook)
 */
const checkUserAllowed = async (userId) => {
  if (!config.payment.enabled) {
    return { allowed: true };
  }
  
  // Placeholder for payment verification
  // Integrate with your payment system here
  try {
    // const response = await axios.post(config.payment.apiUrl, {
    //   userId,
    //   action: 'check_subscription'
    // }, {
    //   headers: { 'Authorization': `Bearer ${config.payment.apiKey}` }
    // });
    // return { allowed: response.data.active, message: response.data.message };
    
    return { allowed: true };
  } catch (error) {
    logger.error('Payment check failed', { error: error.message });
    return { allowed: true }; // Fail open for now
  }
};

/**
 * Handle incoming message
 */
export const handleMessage = async (message, sock, mediaInfo = {}) => {
  const jid = message.key.remoteJid;
  const userId = extractPhoneFromJid(jid);
  const { hasImage, hasVideo, hasMedia } = mediaInfo;
  
  // Check if this is a group message
  const isGroup = jid.endsWith('@g.us') || jid.includes('@g.us');
  
  // Get message text (including from captions)
  const text = message.message?.conversation 
    || message.message?.extendedTextMessage?.text
    || message.message?.imageMessage?.caption
    || message.message?.videoMessage?.caption
    || '';
  
  // ========================================
  // WELCOME MESSAGE FOR NEW USERS (Private chats only)
  // ========================================
  if (!isGroup) {
    try {
      const isNewUser = await checkAndWelcomeUser(userId);
      if (isNewUser) {
        await sendMessage(jid, getWelcomeMessage());
        logger.info('Welcome message sent to new user', { userId });
      }
    } catch (error) {
      logger.error('Failed to check/send welcome', { userId, error: error.message });
    }
  }
  
  // ========================================
  // BAN CHECK: Block banned users (except admins)
  // ========================================
  const banStatus = await isUserBanned(userId);
  if (!isAdmin(userId) && banStatus.banned) {
    if (!isGroup) {
      await sendMessage(jid, '🚫 *Umezuiliwa kutumia huduma hii.*\n\nWasiliana na admin kama una maswali.');
    }
    logger.warn('Banned user tried to use bot', { userId, reason: banStatus.reason });
    return;
  }
  
  // ========================================
  // GROUP FILTER: Only respond to commands in groups
  // ========================================
  if (isGroup) {
    // In groups, ONLY respond if message starts with /
    if (!text.startsWith('/')) {
      return; // Ignore all non-command messages in groups
    }
  }
  
  // ========================================
  // HANDLE MEDIA COLLECTION (for /myvideo)
  // Only in private chats OR if user has active collection
  // ========================================
  if (hasMedia && !isGroup) {
    // Only collect media in private chats
    try {
      // Save media to temp folder
      const tempDir = path.join(config.paths.temp, 'user_media', userId);
      await fs.mkdir(tempDir, { recursive: true });
      
      const mediaId = generateJobId();
      const basePath = path.join(tempDir, mediaId);
      
      const mediaResult = await downloadMedia(message, basePath);
      
      // Add to user's collection
      const count = addMediaToCollection(userId, {
        type: mediaResult.type,
        path: mediaResult.path,
        filename: path.basename(mediaResult.path),
        size: mediaResult.size,
      });
      
      // React to show we received it (silently)
      await reactToMessage(message, '📥');
      
      // Only send message on 1st and every 5th media (less spam)
      if (count === 1) {
        await sendMessage(jid, 
          `📥 *Media received!*\n\n` +
          `Send more, then use /myvideo <text>`
        );
      } else if (count % 5 === 0) {
        await sendMessage(jid, `📥 ${count} media collected`);
      }
      
      // If text is a command, continue processing
      if (!text.startsWith('/')) {
        return;
      }
    } catch (error) {
      logger.error('Failed to save media', { userId, error: error.message });
      // Continue to check for commands
    }
  }
  
  // Ignore non-command messages
  if (!text.startsWith('/')) {
    // Check if user is in an ad conversation
    if (hasActiveAdConversation(userId)) {
      const handled = await handleAdConversationResponse(jid, userId, text, message);
      if (handled) {
        return;
      }
    }
    return;
  }
  
  logger.info('Processing command', { userId, command: text.substring(0, 50) });
  
  // Parse command
  const parsed = parseVideoCommand(text);
  
  if (!parsed) {
    await sendMessage(jid, '❓ Unknown command. Use /help to see available commands.');
    return;
  }
  
  // Handle different commands
  switch (parsed.command) {
    case 'help':
      await handleHelp(jid);
      break;
      
    case 'status':
      await handleStatus(jid, userId);
      break;
      
    case 'cancel':
      await handleCancel(jid, userId);
      break;
      
    case 'video':
      await handleVideoGeneration(jid, userId, parsed.prompt, parsed.duration, message);
      break;
    
    case 'veo3_disabled':
      await sendMessage(jid, 
        `⚠️ *Veo 3 Imezimwa*\n\n` +
        `Veo 3 ni ghali sana ($24/dakika).\n\n` +
        `Tumia badala yake:\n` +
        `• /imagevideo - English voiceover\n` +
        `• /imagevideosw - Kiswahili voiceover\n` +
        `• /youtube - YouTube format (16:9)\n\n` +
        `Bei: ~$0.50 kwa dakika 1 ✅`
      );
      break;
      
    case 'imagevideo':
      await handleImageVideoGeneration(jid, userId, parsed.prompt, parsed.duration, parsed.language || 'en', parsed.aspectRatio || '9:16', message);
      break;
    
    case 'myvideo':
      await handleMyVideoGeneration(jid, userId, parsed.prompt, parsed.language || 'en', parsed.aspectRatio || '9:16', message);
      break;
    
    case 'myclear':
      await handleMyClear(jid, userId);
      break;
    
    case 'mycount':
      await handleMyCount(jid, userId);
      break;
    
    case 'musicvideo':
      await handleMusicVideoGeneration(jid, userId, parsed.prompt, parsed.duration, parsed.genre, parsed.aspectRatio || '9:16', message);
      break;
    
    case 'musicgenres':
      await handleMusicGenres(jid);
      break;
    
    // Payment commands
    case 'pricing':
      await handlePricing(jid);
      break;
    
    case 'balance':
      await handleBalance(jid, userId);
      break;
    
    case 'buy':
      await handleBuy(jid, userId, parsed.planId, parsed.phoneNumber);
      break;
    
    case 'buycard':
      await handleBuyCard(jid, userId, parsed.planId);
      break;
    
    case 'verify':
      await handleVerify(jid, userId, parsed.orderId);
      break;
    
    // Ad video commands
    case 'ad':
      await handleAdStart(jid, userId);
      break;
    
    case 'adpricing':
      await handleAdPricing(jid);
      break;
    
    case 'testcard':
      await handleTestCard(jid, userId, parsed.email);
      break;
    
    // Admin commands
    case 'admin':
      await handleAdminCommand(jid, userId, parsed.subCommand, parsed.args);
      break;
      
    default:
      await sendMessage(jid, '❓ Unknown command. Use /help to see available commands.');
  }
};

/**
 * Handle /help command
 */
const handleHelp = async (jid) => {
  await sendMessage(jid, HELP_MESSAGE);
};

/**
 * Handle /status command
 */
const handleStatus = async (jid, userId) => {
  const stats = getQueueStats();
  
  if (!canUserSubmitJob(userId)) {
    await sendMessage(jid, 
      `📊 *Your Job Status*\n\n` +
      `🔄 You have a video being generated.\n` +
      `Please wait for it to complete or use /cancel.\n\n` +
      `*Queue Stats:*\n` +
      `• Jobs in queue: ${stats.queueLength}\n` +
      `• Active users: ${stats.activeUsers}`
    );
  } else {
    await sendMessage(jid, 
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
const handleCancel = async (jid, userId) => {
  const cancelled = await cancelUserJob(userId);
  
  if (cancelled) {
    await sendMessage(jid, '❌ Your video generation has been cancelled.');
    userProgressMessages.delete(userId);
  } else {
    await sendMessage(jid, '❓ You don\'t have any active jobs to cancel.');
  }
};

/**
 * Handle video generation
 */
const handleVideoGeneration = async (jid, userId, prompt, duration, originalMessage) => {
  // Check user allowed (monetization)
  const allowed = await checkUserAllowed(userId);
  if (!allowed.allowed) {
    await sendMessage(jid, 
      `🔒 *Access Restricted*\n\n${allowed.message || 'Please subscribe to use this service.'}`
    );
    return;
  }
  
  // Check if user can submit
  if (!canUserSubmitJob(userId)) {
    await sendMessage(jid, 
      '⚠️ You already have a video being generated.\n' +
      'Please wait for it to complete or use /cancel.'
    );
    return;
  }
  
  // React to show we received the command
  await reactToMessage(originalMessage, '👍');
  
  // Send initial status
  await sendTyping(jid);
  await sendMessage(jid, 
    `⏳ *Starting Video Generation*\n\n` +
    `📝 Prompt: "${prompt.substring(0, 100)}${prompt.length > 100 ? '...' : ''}"\n` +
    `⏱️ Duration: ${duration} seconds\n\n` +
    `This may take several minutes. I'll keep you updated!`
  );
  
  let lastProgressMessage = null;
  
  try {
    // Add job to queue
    const queueInfo = await addJob(userId, prompt, {
      duration,
      style: 'cinematic realism',
      
      // Progress callback
      onProgress: async (job) => {
        const progressText = formatProgressUpdate(job);
        
        // Only send if message changed significantly
        if (progressText !== lastProgressMessage) {
          lastProgressMessage = progressText;
          await sendMessage(jid, progressText);
        }
      },
      
      // Completion callback
      onComplete: async (job) => {
        await stopTyping(jid);
        
        try {
          const videoPath = job.result.videoPath;
          const fileSize = await getFileSize(videoPath);
          
          // WhatsApp video limit is ~16MB for regular, ~100MB for document
          const MAX_VIDEO_SIZE = 16 * 1024 * 1024;
          const MAX_DOC_SIZE = 100 * 1024 * 1024;
          
          if (fileSize <= MAX_VIDEO_SIZE) {
            // Send as video
            await sendVideo(jid, videoPath, 
              `✅ *Your Video is Ready!*\n\n` +
              `⏱️ Duration: ${job.result.durationFormatted}\n` +
              `📦 Size: ${job.result.fileSizeFormatted}\n` +
              `🎬 Scenes: ${job.result.sceneCount}`
            );
          } else if (fileSize <= MAX_DOC_SIZE) {
            // Send as document
            await sendDocument(jid, videoPath, 
              `vif_video_${Date.now()}.mp4`,
              `✅ *Your Video is Ready!*\n\n` +
              `⏱️ Duration: ${job.result.durationFormatted}\n` +
              `📦 Size: ${job.result.fileSizeFormatted}\n` +
              `🎬 Scenes: ${job.result.sceneCount}\n\n` +
              `_Sent as document due to large file size._`
            );
          } else {
            // File too large - need to upload to external service
            await sendMessage(jid, 
              `✅ *Your Video is Ready!*\n\n` +
              `⚠️ The file is too large (${formatFileSize(fileSize)}) to send via WhatsApp.\n\n` +
              `Please contact support for alternative delivery.`
            );
          }
          
          // Schedule cleanup
          setTimeout(async () => {
            await cleanupJob(job.id);
          }, config.cleanup.afterMinutes * 60 * 1000);
          
        } catch (error) {
          logger.error('Failed to send video', { error: error.message });
          await sendMessage(jid, 
            `✅ Video generated but failed to send.\n\n` +
            `Error: ${error.message}\n\n` +
            `Please try again or contact support.`
          );
        }
        
        userProgressMessages.delete(userId);
      },
      
      // Error callback
      onError: async (error, job) => {
        await stopTyping(jid);
        await reactToMessage(originalMessage, '❌');
        await sendMessage(jid, 
          `❌ *Video Generation Failed*\n\n` +
          `Error: ${error.message}\n\n` +
          `Please try again with a different prompt or contact support.`
        );
        
        userProgressMessages.delete(userId);
      },
    });
    
    // Send queue position if not immediate
    if (queueInfo.queuePosition > 1) {
      await sendMessage(jid, 
        `📋 *Queued*\n\n` +
        `Position in queue: ${queueInfo.queuePosition}\n` +
        `Estimated wait: ~${queueInfo.estimatedWait} minutes`
      );
    }
    
  } catch (error) {
    logger.error('Failed to add job', { error: error.message });
    await sendMessage(jid, 
      `❌ *Error*\n\n${error.message}`
    );
  }
};

/**
 * Handle image video generation (Image + Voiceover mode)
 * This uses Imagen 4.0 + TTS instead of Veo 3
 */
const handleImageVideoGeneration = async (jid, userId, prompt, duration, language, aspectRatio, originalMessage) => {
  // ========================================
  // PAYMENT CHECK: Check if user has credits
  // ========================================
  const creditCheck = await canGenerateVideo(userId, duration, aspectRatio);
  
  if (!creditCheck.allowed) {
    await sendMessage(jid, creditCheck.message);
    return;
  }
  
  // Show free trial notice if applicable
  if (creditCheck.freeTrial) {
    await sendMessage(jid, 
      `🎁 *FREE TRIAL VIDEO!*\n\n` +
      `This is your free sample video.\n` +
      `Enjoy the quality - if you like it, check out /pricing for more!`
    );
  }
  
  // Check if user can submit
  if (!canUserSubmitJob(userId)) {
    await sendMessage(jid, 
      '⚠️ You already have a video being generated.\n' +
      'Please wait for it to complete or use /cancel.'
    );
    return;
  }
  
  // React to show we received the command
  await reactToMessage(originalMessage, '🖼️');
  
  // Language display name
  const langDisplay = language === 'sw' ? 'Kiswahili' : 'English';
  const formatDisplay = aspectRatio === '16:9' ? 'YouTube (16:9)' : 'WhatsApp/TikTok (9:16)';
  
  // Credit info
  const creditInfo = creditCheck.subscription 
    ? '♾️ Unlimited (Subscription)' 
    : `${creditCheck.cost} credits (${creditCheck.remaining} remaining)`;
  
  // Send initial status
  await sendTyping(jid);
  await sendMessage(jid, 
    `🖼️ *Starting Video Generation*\n\n` +
    `📝 Prompt: "${prompt.substring(0, 100)}${prompt.length > 100 ? '...' : ''}"\n` +
    `⏱️ Duration: ${duration} seconds\n` +
    `🎤 Voiceover: ${langDisplay}\n` +
    `📐 Format: ${formatDisplay}\n` +
    `💳 Cost: ${creditInfo}\n\n` +
    `Processing may take a few minutes...`
  );
  
  try {
    // Generate the image video directly (not through job queue)
    const result = await generateImageVideo({
      prompt,
      userId,
      duration,
      style: 'cinematic realism',
      language, // 'en' for English, 'sw' for Swahili
      aspectRatio, // '9:16' for TikTok/Reels, '16:9' for YouTube
      
      onProgress: async (progress) => {
        const { stage, current, total, message } = progress;
        
        let statusText = '';
        
        switch (stage) {
          case 'splitting':
            statusText = '📝 Breaking down your story into scenes...';
            break;
          
          case 'generating_images':
            const imgPercent = total > 0 ? Math.round((current / total) * 100) : 0;
            statusText = 
              `🖼️ *Generating Images*\n\n` +
              `${createProgressBar(current, total)}\n` +
              `Image ${current}/${total} (${imgPercent}%)`;
            break;
          
          case 'generating_voiceover':
            statusText = `🎤 Generating voiceover ${current}/${total}...`;
            break;
          
          case 'assembling':
            statusText = `🎬 Creating video clips with Ken Burns effect...`;
            break;
          
          case 'finalizing':
            statusText = '📦 Finalizing your video...';
            break;
          
          case 'complete':
            statusText = '✅ Video complete!';
            break;
          
          default:
            statusText = message || '⏳ Processing...';
        }
        
        if (statusText) {
          await sendMessage(jid, statusText);
        }
      },
    });
    
    await stopTyping(jid);
    
    // Send the video
    const videoPath = result.videoPath;
    const fileSize = result.fileSize;
    
    const MAX_VIDEO_SIZE = 16 * 1024 * 1024;  // 16MB for inline video
    const MAX_DOC_SIZE = 100 * 1024 * 1024;   // 100MB for document (WhatsApp limit)
    
    if (fileSize <= MAX_VIDEO_SIZE) {
      // ========================================
      // DEDUCT CREDITS after successful generation
      // ========================================
      const deductResult = await deductCredits(userId, duration, aspectRatio);
      
      let creditMessage = '';
      if (deductResult.freeTrial) {
        creditMessage = `\n🎁 *Free trial used!*\nType /pricing to get more videos.`;
      } else if (deductResult.subscription) {
        creditMessage = `\n♾️ Subscription active`;
      } else {
        creditMessage = `\n💳 Credits: ${deductResult.remaining} remaining`;
      }
      
      await sendVideo(jid, videoPath, 
        `✅ *Your Video is Ready!*\n\n` +
        `⏱️ Processing time: ${result.duration}s\n` +
        `🖼️ Scenes: ${result.sceneCount}\n` +
        `🎤 Voiceover: ${result.hasVoiceover ? 'Yes' : 'No'}\n` +
        `📦 Size: ${(fileSize / 1024 / 1024).toFixed(2)} MB` +
        creditMessage
      );
    } else if (fileSize <= MAX_DOC_SIZE) {
      // Deduct credits
      const deductResult = await deductCredits(userId, duration, aspectRatio);
      
      await sendDocument(jid, videoPath, 
        `vif_imagevideo_${Date.now()}.mp4`,
        `✅ *Your Video is Ready!*\n\n` +
        `⏱️ Processing time: ${result.duration}s\n` +
        `🖼️ Scenes: ${result.sceneCount}\n` +
        `🎤 Voiceover: ${result.hasVoiceover ? 'Yes' : 'No'}\n` +
        `💳 Credits: ${deductResult.remaining} remaining\n\n` +
        `_Sent as document due to large file size._`
      );
    } else {
      await sendMessage(jid, 
        `⚠️ Video generated but too large to send (${(fileSize / 1024 / 1024).toFixed(2)} MB).\n` +
        `Please try a shorter duration.`
      );
    }
    
    await reactToMessage(originalMessage, '✅');
    
  } catch (error) {
    logger.error('Image video generation failed', { userId, error: error.message });
    await stopTyping(jid);
    await reactToMessage(originalMessage, '❌');
    await sendMessage(jid, 
      `❌ *Image Video Generation Failed*\n\n` +
      `Error: ${error.message}\n\n` +
      `Please try again with a different prompt.`
    );
  }
};/**
 * Format progress update message
 */
const formatProgressUpdate = (job) => {
  const { stage, current, total, message } = job.progress || {};
  
  if (!stage) return '';
  
  let statusText = '';
  
  switch (stage) {
    case 'splitting':
      statusText = '📝 Analyzing your story...';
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
      statusText = '🎞️ Stitching scenes together...';
      break;
      
    case 'finalizing':
      statusText = '📦 Finalizing your video...';
      break;
      
    case 'completed':
      statusText = '✅ Video complete!';
      break;
      
    case 'failed':
      statusText = `❌ ${message || 'Generation failed'}`;
      break;
      
    default:
      statusText = message || '⏳ Processing...';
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
  
  return `[${'█'.repeat(filled)}${'░'.repeat(empty)}]`;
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

// ========================================
// PAYMENT HANDLERS
// ========================================

/**
 * Handle /pricing command - Show pricing plans
 */
const handlePricing = async (jid) => {
  const message = getPricingMessage();
  await sendMessage(jid, message);
};

/**
 * Handle /balance command - Show user's credit balance
 */
const handleBalance = async (jid, userId) => {
  const message = await getBalanceMessage(userId);
  await sendMessage(jid, message);
};

/**
 * Handle /buy command - Create mobile money payment request
 * Usage: /buy <plan> <phone>
 * Example: /buy creator 0712345678
 */
const handleBuy = async (jid, userId, planId, phoneNumber) => {
  // If no plan or phone specified, show usage
  if (!planId || !phoneNumber) {
    await sendMessage(jid, 
      `💳 *Nunua Credits*\n\n` +
      `Tumia: /buy <plan> <simu>\n\n` +
      `*Plans:*\n` +
      `• /buy starter 07XXXXXXXX - TZS 12,500 (10 videos)\n` +
      `• /buy creator 07XXXXXXXX - TZS 25,000 (35 videos) ⭐\n` +
      `• /buy pro 07XXXXXXXX - TZS 62,500 (120 videos)\n\n` +
      `*Mfano:*\n` +
      `/buy creator 0712345678`
    );
    return;
  }
  
  const plan = PRICING_PLANS[planId];
  if (!plan) {
    await sendMessage(jid, 
      `❌ Plan haijulikani: ${planId}\n\n` +
      `Plans zilizo available: starter, creator, pro\n` +
      `Mfano: /buy creator 0712345678`
    );
    return;
  }
  
  await sendMessage(jid, `🔄 Inatuma payment request kwa *${phoneNumber}*...`);
  
  try {
    const result = await createPaymentRequest(userId, planId, phoneNumber);
    
    if (result.success) {
      await sendMessage(jid, result.message);
    } else {
      await sendMessage(jid, result.message || `❌ Error: ${result.error}`);
    }
  } catch (error) {
    logger.error('Payment request failed', { userId, planId, phoneNumber, error: error.message });
    
    await sendMessage(jid, 
      `❌ *Payment Request Failed*\n\n` +
      `Error: ${error.message}\n\n` +
      `Tafadhali jaribu tena au wasiliana na support.`
    );
  }
};

/**
 * Handle /verify command - Check payment status
 * Usage: /verify <order_id>
 */
const handleVerify = async (jid, userId, orderId) => {
  if (!orderId) {
    await sendMessage(jid, 
      `❓ *Verify Payment*\n\n` +
      `Tumia: /verify <ORDER_ID>\n\n` +
      `Order ID uliipata baada ya ku-request payment.`
    );
    return;
  }
  
  await sendMessage(jid, `🔍 Inakagua payment status...`);
  
  try {
    const status = await checkPaymentStatus(orderId);
    
    if (status.paid) {
      // Add credits to user
      const plan = status.raw?.metadata?.plan_id;
      const credits = status.raw?.metadata?.credits || PRICING_PLANS[plan]?.credits || 0;
      
      if (credits > 0) {
        await addCredits(userId, credits, orderId);
      }
      
      await sendMessage(jid, 
        `✅ *Payment Confirmed!*\n\n` +
        `📝 Order: ${orderId}\n` +
        `💰 Amount: ${status.amount} TZS\n` +
        `📱 Channel: ${status.channel || 'Mobile Money'}\n` +
        `🔖 Reference: ${status.reference || 'N/A'}\n\n` +
        `🎬 Credits zimeongezwa kwenye account yako!\n` +
        `Tumia /balance kuangalia.`
      );
    } else if (status.status === 'PENDING') {
      await sendMessage(jid, 
        `⏳ *Payment Pending*\n\n` +
        `Order ${orderId} bado haijalipiwa.\n\n` +
        `Tafadhali:\n` +
        `1. Angalia simu yako kwa USSD prompt\n` +
        `2. Ingiza PIN yako ya M-Pesa/Tigo/Airtel\n\n` +
        `Kisha jaribu /verify ${orderId} tena.`
      );
    } else {
      await sendMessage(jid, 
        `❌ *Payment Not Found*\n\n` +
        `Order ${orderId}: ${status.status}\n\n` +
        `Kama umelipa na pesa zimekatwa, tafadhali wasiliana na support.`
      );
    }
  } catch (error) {
    logger.error('Payment verification failed', { userId, orderId, error: error.message });
    
    await sendMessage(jid, 
      `❌ *Verification Failed*\n\n` +
      `Error: ${error.message}\n\n` +
      `Tafadhali jaribu tena baadaye.`
    );
  }
};

/**
 * Handle /buycard command - Create card payment for international users
 * Usage: /buycard [plan]
 * Example: /buycard or /buycard creator
 * If no plan specified, defaults to 'starter' ($0.50 for testing)
 */
const handleBuyCard = async (jid, userId, planId) => {
  // Default to starter plan if no plan specified
  if (!planId) {
    planId = 'starter';
  }
  
  const plan = PRICING_PLANS[planId];
  if (!plan) {
    await sendMessage(jid, 
      `❌ Unknown plan: ${planId}\n\n` +
      `*Available plans:*\n` +
      `• /buycard - $0.50 (1 video) 🧪 TEST\n` +
      `• /buycard starter - $0.50 (1 video) 🧪\n` +
      `• /buycard creator - $10 (35 videos) ⭐\n` +
      `• /buycard pro - $25 (120 videos)\n\n` +
      `*Example:* /buycard`
    );
    return;
  }
  
  // Use userId as email (auto-generated)
  const email = `${userId}@vifbot.app`;
  
  await sendMessage(jid, `🔄 Creating payment link for *${plan.name}*...`);
  
  try {
    const result = await createCardCheckout(userId, planId, email);
    
    if (result.success) {
      await sendMessage(jid, result.message);
    } else {
      await sendMessage(jid, result.message || `❌ Error: ${result.error}`);
    }
  } catch (error) {
    logger.error('Card checkout failed', { userId, planId, error: error.message });
    
    await sendMessage(jid, 
      `❌ *Payment Link Failed*\n\n` +
      `Error: ${error.message}\n\n` +
      `Please try again or contact support.`
    );
  }
};

/**
 * Handle /ad command - Start ad video conversation
 */
const handleAdStart = async (jid, userId) => {
  const message = startAdConversation(userId);
  await sendMessage(jid, message);
};

/**
 * Handle /adpricing command - Show ad pricing
 */
const handleAdPricing = async (jid) => {
  const message = getAdPricingMessage();
  await sendMessage(jid, message);
};

/**
 * Handle /testcard command - Test card payment with $0.50
 * Usage: /testcard <email>
 */
const handleTestCard = async (jid, userId, email) => {
  if (!email) {
    await sendMessage(jid, 
      `🧪 *Test Card Payment*\n\n` +
      `Test card integration with $0.50\n\n` +
      `Usage: /testcard your@email.com\n\n` +
      `Example: /testcard john@gmail.com`
    );
    return;
  }
  
  // Validate email
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    await sendMessage(jid, `❌ Invalid email format.`);
    return;
  }
  
  await sendMessage(jid, `🔄 Creating test payment link...`);
  
  try {
    const result = await createTestCardPayment(userId, email);
    
    if (result.success) {
      await sendMessage(jid, result.message);
    } else {
      await sendMessage(jid, result.message || `❌ Error: ${result.error}`);
    }
  } catch (error) {
    logger.error('Test card payment failed', { userId, email, error: error.message });
    await sendMessage(jid, `❌ Test payment failed: ${error.message}`);
  }
};

/**
 * Handle ad conversation responses
 * Called when user is in an active ad conversation
 */
const handleAdConversationResponse = async (jid, userId, text, originalMessage) => {
  const response = processAdResponse(userId, text);
  
  if (!response) {
    return false; // Not in ad conversation
  }
  
  // Check if conversation completed (payment phase)
  if (response.completed && response.data) {
    const businessInfo = response.data;
    
    await sendMessage(jid, `🔄 Inatuma ombi la malipo...`);
    
    try {
      const paymentResult = await createAdPaymentRequest(
        userId,
        businessInfo.adType,
        businessInfo.paymentPhone,
        businessInfo
      );
      
      if (paymentResult.success) {
        // Store the business info for later video generation
        // When payment is confirmed via webhook or /verify, we'll generate the video
        await sendMessage(jid, paymentResult.message);
        
        // Add note about what happens next
        await sendMessage(jid, 
          `📋 *Hatua Zifuatazo:*\n\n` +
          `1️⃣ Lipa kupitia M-Pesa/Tigo/Airtel\n` +
          `2️⃣ Baada ya kulipa, tuma:\n` +
          `   /verify ${paymentResult.orderId}\n\n` +
          `3️⃣ Tutatengeneza tangazo lako!\n` +
          `4️⃣ Utapokea video ndani ya dakika 5-10`
        );
      } else {
        await sendMessage(jid, paymentResult.message);
      }
    } catch (error) {
      logger.error('Ad payment failed', { userId, error: error.message });
      await sendMessage(jid, `❌ Imeshindwa: ${error.message}`);
    }
    
    return true;
  }
  
  // Normal conversation response
  await sendMessage(jid, response);
  return true;
};

/**
 * Handle /myclear command - Clear user's media collection
 */
const handleMyClear = async (jid, userId) => {
  await clearUserCollection(userId);
  await sendMessage(jid, 
    `🗑️ *Media Collection Cleared*\n\n` +
    `Your collected media has been deleted.\n` +
    `Start fresh by sending new photos/videos.`
  );
};

/**
 * Handle /mycount command - Show user's media count
 */
const handleMyCount = async (jid, userId) => {
  const count = getMediaCount(userId);
  
  if (count === 0) {
    await sendMessage(jid, 
      `📭 *No Media Collected*\n\n` +
      `Send me photos or videos to start!\n` +
      `Then use /myvideo <description> to create video.`
    );
  } else {
    await sendMessage(jid, 
      `📊 *Your Media Collection*\n\n` +
      `📥 Total: ${count} files\n\n` +
      `Ready to create video?\n` +
      `• /myvideo <description> - English\n` +
      `• /myvideosw <description> - Kiswahili\n` +
      `• /myvideo16 <description> - YouTube 16:9\n\n` +
      `Or send more media to add to collection.`
    );
  }
};

/**
 * Handle /myvideo command - Create video from user's media
 * CHEAPEST MODE - Only TTS costs!
 */
const handleMyVideoGeneration = async (jid, userId, description, language, aspectRatio, originalMessage) => {
  // Check if user has collected media
  const collection = finalizeCollection(userId);
  
  if (!collection || collection.count === 0) {
    await sendMessage(jid, 
      `❌ *No Media Found*\n\n` +
      `You need to send photos/videos first!\n\n` +
      `*How to use:*\n` +
      `1. Send 3-20 photos or videos\n` +
      `2. Then type: /myvideo <description>\n\n` +
      `_Example: /myvideo My trip to Zanzibar beach_`
    );
    return;
  }
  
  // Check if user can submit
  if (!canUserSubmitJob(userId)) {
    await sendMessage(jid, 
      '⚠️ You already have a video being generated.\n' +
      'Please wait for it to complete or use /cancel.'
    );
    return;
  }
  
  // React to show we received the command
  await reactToMessage(originalMessage, '🎬');
  
  const langDisplay = language === 'sw' ? 'Kiswahili' : 'English';
  const formatDisplay = aspectRatio === '16:9' ? 'YouTube (16:9)' : 'WhatsApp/TikTok (9:16)';
  
  // Send initial status
  await sendTyping(jid);
  await sendMessage(jid, 
    `🎬 *Creating Video from Your Media*\n\n` +
    `📥 Media files: ${collection.count}\n` +
    `📝 Description: "${description.substring(0, 100)}${description.length > 100 ? '...' : ''}"\n` +
    `🎤 Voiceover: ${langDisplay}\n` +
    `📐 Format: ${formatDisplay}\n\n` +
    `💰 Cost: Only ~$0.05 (TTS only!)\n\n` +
    `Processing...`
  );
  
  try {
    const result = await generateUserMediaVideo({
      media: collection.media,
      description,
      userId,
      aspectRatio,
      language,
      
      onProgress: async (progress) => {
        const { stage, message } = progress;
        if (message) {
          await sendMessage(jid, message);
        }
      },
    });
    
    await stopTyping(jid);
    
    // Clear user's collection after successful generation
    await clearUserCollection(userId);
    
    // Send the video
    const videoPath = result.videoPath;
    const fileSize = result.fileSize;
    
    const MAX_VIDEO_SIZE = 16 * 1024 * 1024;  // 16MB for inline video
    const MAX_DOC_SIZE = 100 * 1024 * 1024;  // 100MB for document
    
    if (fileSize <= MAX_VIDEO_SIZE) {
      await sendVideo(jid, videoPath, 
        `✅ *Your Video is Ready!*\n\n` +
        `⏱️ Processing: ${result.duration}s\n` +
        `🎬 Clips: ${result.clipCount}\n` +
        `📦 Size: ${(fileSize / 1024 / 1024).toFixed(2)} MB\n\n` +
        `💰 Cost: ~$0.05 (TTS only!)`
      );
    } else if (fileSize <= MAX_DOC_SIZE) {
      await sendDocument(jid, videoPath, 
        `vif_myvideo_${Date.now()}.mp4`,
        `✅ *Your Video is Ready!*\n\n` +
        `⏱️ Processing: ${result.duration}s\n` +
        `🎬 Clips: ${result.clipCount}\n\n` +
        `💰 Cost: ~$0.05 (TTS only!)\n\n` +
        `_Sent as document due to large file size._`
      );
    } else {
      await sendMessage(jid, 
        `⚠️ Video generated but too large to send (${(fileSize / 1024 / 1024).toFixed(2)} MB).`
      );
    }
    
    await reactToMessage(originalMessage, '✅');
    
  } catch (error) {
    logger.error('My video generation failed', { userId, error: error.message });
    await stopTyping(jid);
    await reactToMessage(originalMessage, '❌');
    await sendMessage(jid, 
      `❌ *Video Generation Failed*\n\n` +
      `Error: ${error.message}\n\n` +
      `Your media is still saved. Try again with /myvideo`
    );
  }
};

/**
 * Handle music genres list
 */
const handleMusicGenres = async (jid) => {
  const genres = getAvailableGenres();
  const moods = getAvailableMoods();
  
  await sendMessage(jid,
    `🎵 *Available Music Genres:*\n\n` +
    genres.map(g => `• ${g}`).join('\n') +
    `\n\n🎭 *Available Moods:*\n\n` +
    moods.map(m => `• ${m}`).join('\n') +
    `\n\n*Example:*\n` +
    `/music cinematic dramatic - epic adventure theme`
  );
};

/**
 * Handle music video generation
 */
const handleMusicVideoGeneration = async (jid, userId, prompt, duration, genre, aspectRatio, originalMessage) => {
  // Check user allowed
  const allowed = await checkUserAllowed(userId);
  if (!allowed.allowed) {
    await sendMessage(jid, 
      `🔒 *Access Restricted*\n\n${allowed.message || 'Please subscribe to use this service.'}`
    );
    return;
  }
  
  // Check if user can submit
  if (!canUserSubmitJob(userId)) {
    await sendMessage(jid, 
      '⚠️ You already have a video being generated.\n' +
      'Please wait for it to complete or use /cancel.'
    );
    return;
  }
  
  // React to show we received the command
  await reactToMessage(originalMessage, '🎵');
  
  // Send ONE initial status only
  await sendTyping(jid);
  await sendMessage(jid, 
    `🎵 *Music Video Generation Started*\n\n` +
    `📝 Theme: "${prompt.substring(0, 60)}${prompt.length > 60 ? '...' : ''}"\n` +
    `⏱️ Duration: ${duration}s | 📐 ${aspectRatio}\n\n` +
    `⏳ Please wait 2-5 minutes...`
  );
  
  try {
    // Generate without sending progress messages
    const result = await generateMusicVideo(prompt, {
      duration,
      genre,
      aspectRatio,
      userId,
      // No onProgress - no spam messages
    });
    
    await stopTyping(jid);
    
    // Send the video
    const videoPath = result.videoPath;
    const fileSize = await getFileSize(videoPath);
    
    const MAX_VIDEO_SIZE = 16 * 1024 * 1024;  // 16MB for inline video
    const MAX_DOC_SIZE = 100 * 1024 * 1024;  // 100MB for document
    
    if (fileSize <= MAX_VIDEO_SIZE) {
      await sendVideo(jid, videoPath, 
        `🎵 *Your Music Video is Ready!*\n\n` +
        `⏱️ Duration: ${result.duration}s\n` +
        `🎸 Genre: ${result.genre}\n` +
        `🎭 Mood: ${result.mood}\n` +
        `🖼️ Images: ${result.imagesGenerated}\n` +
        `📦 Size: ${(fileSize / 1024 / 1024).toFixed(2)} MB\n\n` +
        `🎵 Music by MusicGPT AI\n` +
        `🖼️ Visuals by Gemini AI`
      );
    } else if (fileSize <= MAX_DOC_SIZE) {
      await sendDocument(jid, videoPath, 
        `vif_music_${Date.now()}.mp4`,
        `🎵 *Your Music Video is Ready!*\n\n` +
        `⏱️ Duration: ${result.duration}s\n` +
        `🎸 Genre: ${result.genre}\n\n` +
        `🎵 Music by MusicGPT AI\n` +
        `🖼️ Visuals by Gemini AI\n\n` +
        `_Sent as document due to large file size._`
      );
    } else {
      await sendMessage(jid, 
        `⚠️ Music video generated but too large to send (${(fileSize / 1024 / 1024).toFixed(2)} MB).`
      );
    }
    
    await reactToMessage(originalMessage, '✅');
    
  } catch (error) {
    logger.error('Music video generation failed', { userId, error: error.message });
    await stopTyping(jid);
    await reactToMessage(originalMessage, '❌');
    await sendMessage(jid, 
      `❌ *Music Video Generation Failed*\n\n` +
      `Error: ${error.message}\n\n` +
      `Please try again with /music <prompt>`
    );
  }
};

/**
 * Handle admin commands
 */
const handleAdminCommand = async (jid, userId, subCommand, args = []) => {
  // Check if user is admin
  if (!isAdmin(userId)) {
    await sendMessage(jid, '🔐 *Access Denied*\n\nThis command is for admins only.');
    return;
  }
  
  logger.info('Admin command', { userId, subCommand, args });
  
  try {
    switch (subCommand) {
      case 'help':
      case undefined:
        await sendMessage(jid, getAdminHelpMessage());
        break;
        
      case 'stats':
        const stats = await getSystemStats();
        await sendMessage(jid, formatStatsMessage(stats));
        break;
        
      case 'users':
        const page = parseInt(args[0]) || 1;
        const usersData = await getAllUsers(page, 10);
        let usersMsg = `👥 *USERS (Page ${page}/${usersData.totalPages})*\n\n`;
        usersMsg += `Total: ${usersData.total}\n\n`;
        usersData.users.forEach((u, i) => {
          usersMsg += `${(page-1)*10 + i + 1}. ${u.id.slice(-8)}\n`;
          usersMsg += `   💳 ${u.credits || 0} credits | 🎬 ${u.totalVideosGenerated || 0} videos\n`;
        });
        usersMsg += `\n_/admin users ${page + 1}_ for next page`;
        await sendMessage(jid, usersMsg);
        break;
        
      case 'user':
        if (!args[0]) {
          await sendMessage(jid, '❌ Usage: /admin user <userId>');
          return;
        }
        const user = await getUserDetails(args[0]);
        await sendMessage(jid, formatUserMessage(user));
        break;
        
      case 'addcredits':
        if (!args[0] || !args[1]) {
          await sendMessage(jid, '❌ Usage: /admin addcredits <userId> <amount>');
          return;
        }
        const addResult = await adminAddCredits(args[0], parseInt(args[1]), args.slice(2).join(' ') || 'Admin added');
        if (addResult.success) {
          await sendMessage(jid, 
            `✅ *Credits Added*\n\n` +
            `User: ${addResult.userId}\n` +
            `Before: ${addResult.oldCredits}\n` +
            `Added: +${args[1]}\n` +
            `After: *${addResult.newCredits}*`
          );
          // Notify user
          try {
            await sendMessage(`${addResult.userId}@s.whatsapp.net`,
              `🎁 *You received ${args[1]} credits!*\n\n` +
              `Your new balance: *${addResult.newCredits} credits*\n\n` +
              `_Gift from VIF Team_`
            );
          } catch (e) { /* ignore */ }
        } else {
          await sendMessage(jid, `❌ ${addResult.error}`);
        }
        break;
        
      case 'removecredits':
        if (!args[0] || !args[1]) {
          await sendMessage(jid, '❌ Usage: /admin removecredits <userId> <amount>');
          return;
        }
        const removeResult = await adminRemoveCredits(args[0], parseInt(args[1]));
        if (removeResult.success) {
          await sendMessage(jid, 
            `✅ *Credits Removed*\n\n` +
            `User: ${removeResult.userId}\n` +
            `Before: ${removeResult.oldCredits}\n` +
            `Removed: -${args[1]}\n` +
            `After: *${removeResult.newCredits}*`
          );
        } else {
          await sendMessage(jid, `❌ ${removeResult.error}`);
        }
        break;
        
      case 'setcredits':
        if (!args[0] || args[1] === undefined) {
          await sendMessage(jid, '❌ Usage: /admin setcredits <userId> <amount>');
          return;
        }
        const setResult = await adminSetCredits(args[0], parseInt(args[1]));
        if (setResult.success) {
          await sendMessage(jid, 
            `✅ *Credits Set*\n\n` +
            `User: ${setResult.userId}\n` +
            `Before: ${setResult.oldCredits}\n` +
            `After: *${setResult.newCredits}*`
          );
        } else {
          await sendMessage(jid, `❌ ${setResult.error}`);
        }
        break;
        
      case 'ban':
        if (!args[0]) {
          await sendMessage(jid, '❌ Usage: /admin ban <userId> [reason]');
          return;
        }
        const banResult = await banUser(args[0], args.slice(1).join(' ') || 'Banned by admin');
        if (banResult.success) {
          await sendMessage(jid, `🚫 *User Banned*\n\nUser: ${banResult.userId}`);
        } else {
          await sendMessage(jid, `❌ ${banResult.error}`);
        }
        break;
        
      case 'unban':
        if (!args[0]) {
          await sendMessage(jid, '❌ Usage: /admin unban <userId>');
          return;
        }
        const unbanResult = await unbanUser(args[0]);
        if (unbanResult.success) {
          await sendMessage(jid, `✅ *User Unbanned*\n\nUser: ${unbanResult.userId}`);
        } else {
          await sendMessage(jid, `❌ ${unbanResult.error}`);
        }
        break;
        
      case 'reset':
        if (!args[0]) {
          await sendMessage(jid, '❌ Usage: /admin reset <userId>');
          return;
        }
        const resetResult = await resetUser(args[0]);
        if (resetResult.success) {
          await sendMessage(jid, `🔄 *User Reset*\n\nUser: ${resetResult.userId}\nCredits kept, stats cleared.`);
        } else {
          await sendMessage(jid, `❌ ${resetResult.error}`);
        }
        break;
        
      case 'delete':
        if (!args[0]) {
          await sendMessage(jid, '❌ Usage: /admin delete <userId>');
          return;
        }
        const deleteResult = await deleteUser(args[0]);
        if (deleteResult.success) {
          await sendMessage(jid, `🗑️ *User Deleted*\n\nUser: ${deleteResult.userId}`);
        } else {
          await sendMessage(jid, `❌ ${deleteResult.error}`);
        }
        break;
        
      case 'top':
        const topUsers = await getTopUsers(10);
        let topMsg = `🏆 *TOP USERS BY CREDITS*\n\n`;
        topUsers.forEach((u, i) => {
          topMsg += `${i + 1}. ${u.id.slice(-8)} - *${u.credits || 0}* credits\n`;
        });
        await sendMessage(jid, topMsg);
        break;
        
      case 'topvideos':
        const topVideoUsers = await getTopVideoUsers(10);
        let topVidMsg = `🎬 *TOP USERS BY VIDEOS*\n\n`;
        topVideoUsers.forEach((u, i) => {
          topVidMsg += `${i + 1}. ${u.id.slice(-8)} - *${u.totalVideosGenerated || 0}* videos\n`;
        });
        await sendMessage(jid, topVidMsg);
        break;
        
      case 'payments':
        const payments = await getRecentPayments(10);
        let payMsg = `💰 *RECENT PAYMENTS*\n\n`;
        if (payments.length === 0) {
          payMsg += 'No payments yet.';
        } else {
          payments.forEach((p, i) => {
            const date = new Date(p.date).toLocaleDateString();
            payMsg += `${i + 1}. ${p.userId.slice(-8)} - ${p.type || 'purchase'}\n`;
            payMsg += `   ${p.amount || 'N/A'} credits | ${date}\n`;
          });
        }
        await sendMessage(jid, payMsg);
        break;
        
      case 'search':
        if (!args[0]) {
          await sendMessage(jid, '❌ Usage: /admin search <query>');
          return;
        }
        const searchResults = await searchUsers(args[0]);
        let searchMsg = `🔍 *SEARCH RESULTS*\n\nQuery: ${args[0]}\n\n`;
        if (searchResults.length === 0) {
          searchMsg += 'No users found.';
        } else {
          searchResults.forEach((u, i) => {
            searchMsg += `${i + 1}. ${u.id}\n`;
            searchMsg += `   💳 ${u.credits || 0} | 🎬 ${u.totalVideosGenerated || 0}\n`;
          });
        }
        await sendMessage(jid, searchMsg);
        break;
        
      case 'broadcast':
        if (!args[0]) {
          await sendMessage(jid, '❌ Usage: /admin broadcast <message>');
          return;
        }
        const broadcastMsg = args.join(' ');
        const allUserIds = await getAllUserIds();
        await sendMessage(jid, `📢 *Broadcasting to ${allUserIds.length} users...*`);
        
        let sent = 0;
        let failed = 0;
        for (const uid of allUserIds) {
          try {
            await sendMessage(`${uid}@s.whatsapp.net`, 
              `📢 *Announcement from VIF*\n\n${broadcastMsg}`
            );
            sent++;
            // Small delay to avoid rate limiting
            await new Promise(r => setTimeout(r, 100));
          } catch (e) {
            failed++;
          }
        }
        await sendMessage(jid, `✅ *Broadcast Complete*\n\nSent: ${sent}\nFailed: ${failed}`);
        break;
        
      case 'dm':
        if (!args[0] || !args[1]) {
          await sendMessage(jid, '❌ Usage: /admin dm <userId> <message>');
          return;
        }
        const dmUserId = args[0];
        const dmMessage = args.slice(1).join(' ');
        try {
          await sendMessage(`${dmUserId}@s.whatsapp.net`, dmMessage);
          await sendMessage(jid, `✅ Message sent to ${dmUserId}`);
        } catch (e) {
          await sendMessage(jid, `❌ Failed to send: ${e.message}`);
        }
        break;
        
      default:
        await sendMessage(jid, `❓ Unknown admin command: ${subCommand}\n\nUse /admin help for available commands.`);
    }
  } catch (error) {
    logger.error('Admin command error', { userId, subCommand, error: error.message });
    await sendMessage(jid, `❌ Error: ${error.message}`);
  }
};

export default {
  handleMessage,
};
