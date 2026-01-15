import { Telegraf } from 'telegraf';
import fs from 'fs/promises';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('TelegramClient');

let bot = null;
let messageHandler = null;

/**
 * Set message handler
 */
export const setMessageHandler = (handler) => {
  messageHandler = handler;
};

/**
 * Initialize Telegram bot
 */
export const initializeTelegram = async () => {
  if (!config.telegram.token) {
    throw new Error('TELEGRAM_BOT_TOKEN is not configured');
  }
  
  bot = new Telegraf(config.telegram.token);
  
  // Handle /start command
  bot.start(async (ctx) => {
    logger.info('User started bot', { userId: ctx.from.id, username: ctx.from.username });
    
    if (messageHandler) {
      await messageHandler({
        type: 'command',
        command: 'start',
        userId: String(ctx.from.id),
        username: ctx.from.username,
        chatId: ctx.chat.id,
        ctx,
      });
    }
  });
  
  // Handle /help command
  bot.help(async (ctx) => {
    if (messageHandler) {
      await messageHandler({
        type: 'command',
        command: 'help',
        userId: String(ctx.from.id),
        username: ctx.from.username,
        chatId: ctx.chat.id,
        ctx,
      });
    }
  });
  
  // Handle /video command
  bot.command('video', async (ctx) => {
    const prompt = ctx.message.text.replace(/^\/video\s*/, '').trim();
    
    if (messageHandler) {
      await messageHandler({
        type: 'command',
        command: 'video',
        prompt,
        duration: 60,
        userId: String(ctx.from.id),
        username: ctx.from.username,
        chatId: ctx.chat.id,
        ctx,
      });
    }
  });
  
  // Handle /video30 command
  bot.command('video30', async (ctx) => {
    const prompt = ctx.message.text.replace(/^\/video30\s*/, '').trim();
    
    if (messageHandler) {
      await messageHandler({
        type: 'command',
        command: 'video',
        prompt,
        duration: 30,
        userId: String(ctx.from.id),
        username: ctx.from.username,
        chatId: ctx.chat.id,
        ctx,
      });
    }
  });
  
  // Handle /video2min command
  bot.command('video2min', async (ctx) => {
    const prompt = ctx.message.text.replace(/^\/video2min\s*/, '').trim();
    
    if (messageHandler) {
      await messageHandler({
        type: 'command',
        command: 'video',
        prompt,
        duration: 120,
        userId: String(ctx.from.id),
        username: ctx.from.username,
        chatId: ctx.chat.id,
        ctx,
      });
    }
  });
  
  // Handle /status command
  bot.command('status', async (ctx) => {
    if (messageHandler) {
      await messageHandler({
        type: 'command',
        command: 'status',
        userId: String(ctx.from.id),
        username: ctx.from.username,
        chatId: ctx.chat.id,
        ctx,
      });
    }
  });
  
  // Handle /cancel command
  bot.command('cancel', async (ctx) => {
    if (messageHandler) {
      await messageHandler({
        type: 'command',
        command: 'cancel',
        userId: String(ctx.from.id),
        username: ctx.from.username,
        chatId: ctx.chat.id,
        ctx,
      });
    }
  });
  
  // Handle text messages
  bot.on('text', async (ctx) => {
    const text = ctx.message.text;
    
    // Ignore commands (already handled above)
    if (text.startsWith('/')) return;
    
    if (messageHandler) {
      await messageHandler({
        type: 'text',
        text,
        userId: String(ctx.from.id),
        username: ctx.from.username,
        chatId: ctx.chat.id,
        ctx,
      });
    }
  });
  
  // Error handling
  bot.catch((err, ctx) => {
    logger.error('Telegram bot error', { 
      error: err.message,
      userId: ctx?.from?.id,
    });
  });
  
  // Launch bot
  await bot.launch();
  logger.info('Telegram bot started');
  
  return bot;
};

/**
 * Send text message
 */
export const sendMessage = async (chatId, text, options = {}) => {
  if (!bot) {
    throw new Error('Telegram bot not initialized');
  }
  
  await bot.telegram.sendMessage(chatId, text, {
    parse_mode: 'Markdown',
    ...options,
  });
};

/**
 * Send video
 */
export const sendVideo = async (chatId, videoPath, caption = '') => {
  if (!bot) {
    throw new Error('Telegram bot not initialized');
  }
  
  const videoBuffer = await fs.readFile(videoPath);
  
  await bot.telegram.sendVideo(chatId, {
    source: videoBuffer,
    filename: 'video.mp4',
  }, {
    caption,
    parse_mode: 'Markdown',
  });
};

/**
 * Send document
 */
export const sendDocument = async (chatId, filePath, filename, caption = '') => {
  if (!bot) {
    throw new Error('Telegram bot not initialized');
  }
  
  const fileBuffer = await fs.readFile(filePath);
  
  await bot.telegram.sendDocument(chatId, {
    source: fileBuffer,
    filename,
  }, {
    caption,
    parse_mode: 'Markdown',
  });
};

/**
 * Send chat action (typing, uploading, etc.)
 */
export const sendChatAction = async (chatId, action = 'typing') => {
  if (!bot) return;
  
  await bot.telegram.sendChatAction(chatId, action);
};

/**
 * Edit message
 */
export const editMessage = async (chatId, messageId, text, options = {}) => {
  if (!bot) {
    throw new Error('Telegram bot not initialized');
  }
  
  await bot.telegram.editMessageText(chatId, messageId, null, text, {
    parse_mode: 'Markdown',
    ...options,
  });
};

/**
 * Get bot instance
 */
export const getBot = () => bot;

/**
 * Stop bot
 */
export const stopBot = () => {
  if (bot) {
    bot.stop('SIGINT');
    bot = null;
    logger.info('Telegram bot stopped');
  }
};

export default {
  initializeTelegram,
  setMessageHandler,
  sendMessage,
  sendVideo,
  sendDocument,
  sendChatAction,
  editMessage,
  getBot,
  stopBot,
};
