/**
 * VIF Video Generator Bot - Main Entry Point
 * 
 * This is the unified entry point that can run:
 * - WhatsApp bot only (BOT_MODE=whatsapp)
 * - Telegram bot only (BOT_MODE=telegram)
 * - Both bots (BOT_MODE=both)
 */
import config from './config/index.js';
import { createModuleLogger } from './utils/logger.js';
import { checkFFmpegInstalled } from './services/video/ffmpegService.js';
import { startCleanupScheduler, stopCleanupScheduler } from './services/storage/cleanupService.js';

// WhatsApp imports
import { initializeWhatsApp, setMessageHandler as setWhatsAppHandler, closeConnection } from './bots/whatsapp/client.js';
import { handleMessage as handleWhatsAppMessage } from './bots/whatsapp/handlers.js';

// Telegram imports
import { initializeTelegram, setMessageHandler as setTelegramHandler, stopBot } from './bots/telegram/client.js';
import { handleMessage as handleTelegramMessage } from './bots/telegram/handlers.js';

// Webhook server for payment callbacks
import { startWebhookServer } from './api/webhookServer.js';

const logger = createModuleLogger('Main');

/**
 * Print banner
 */
const printBanner = () => {
  console.log(`
╔═══════════════════════════════════════════════════════════════╗
║                                                               ║
║     ██╗   ██╗██╗███████╗                                      ║
║     ██║   ██║██║██╔════╝                                      ║
║     ██║   ██║██║█████╗                                        ║
║     ╚██╗ ██╔╝██║██╔══╝                                        ║
║      ╚████╔╝ ██║██║                                           ║
║       ╚═══╝  ╚═╝╚═╝                                           ║
║                                                               ║
║     AI Video Generator Bot                                    ║
║     Version 1.0.0                                             ║
║                                                               ║
║     Bot Mode: ${config.bot.mode.toUpperCase().padEnd(44)}║
║     Port: ${String(config.server.port).padEnd(49)}║
║                                                               ║
╚═══════════════════════════════════════════════════════════════╝
`);
};

/**
 * Initialize system checks
 */
const runSystemChecks = async () => {
  logger.info('Running system checks...');
  
  // Check FFmpeg
  const ffmpegCheck = await checkFFmpegInstalled();
  if (!ffmpegCheck.installed) {
    logger.error('FFmpeg is not installed!');
    logger.error('Please install FFmpeg: sudo apt install ffmpeg');
    throw new Error('FFmpeg not found');
  }
  logger.info('✓ FFmpeg installed', { version: ffmpegCheck.version?.split('\n')[0] });
  
  // Check Gemini API key
  if (!config.gemini.apiKey) {
    throw new Error('GEMINI_API_KEY not configured');
  }
  logger.info('✓ Gemini API key configured');
  
  // Check bot configuration
  if (config.bot.mode === 'telegram' || config.bot.mode === 'both') {
    if (!config.telegram.token) {
      throw new Error('TELEGRAM_BOT_TOKEN not configured but Telegram mode selected');
    }
    logger.info('✓ Telegram token configured');
  }
  
  logger.info('All system checks passed!');
};

/**
 * Start WhatsApp bot
 */
const startWhatsApp = async () => {
  logger.info('Starting WhatsApp bot...');
  setWhatsAppHandler(handleWhatsAppMessage);
  await initializeWhatsApp();
};

/**
 * Start Telegram bot
 */
const startTelegram = async () => {
  logger.info('Starting Telegram bot...');
  setTelegramHandler(handleTelegramMessage);
  await initializeTelegram();
};

/**
 * Graceful shutdown
 */
const shutdown = async (signal) => {
  logger.info(`Received ${signal}, shutting down gracefully...`);
  
  // Stop cleanup scheduler
  stopCleanupScheduler();
  
  // Close bot connections
  if (config.bot.mode === 'whatsapp' || config.bot.mode === 'both') {
    await closeConnection();
  }
  
  if (config.bot.mode === 'telegram' || config.bot.mode === 'both') {
    stopBot();
  }
  
  logger.info('Shutdown complete');
  process.exit(0);
};

/**
 * Main entry point
 */
const main = async () => {
  printBanner();
  
  try {
    // Run system checks
    await runSystemChecks();
    
    // Start cleanup scheduler
    startCleanupScheduler();
    logger.info('Cleanup scheduler started');
    
    // Start webhook server for payment callbacks
    startWebhookServer();
    logger.info('Webhook server started');
    
    // Start bots based on mode
    switch (config.bot.mode) {
      case 'whatsapp':
        await startWhatsApp();
        break;
        
      case 'telegram':
        await startTelegram();
        break;
        
      case 'both':
        await Promise.all([
          startWhatsApp(),
          startTelegram(),
        ]);
        break;
        
      default:
        throw new Error(`Unknown bot mode: ${config.bot.mode}`);
    }
    
    logger.info('Bot(s) started successfully!');
    logger.info(`Mode: ${config.bot.mode}`);
    
    // Setup graceful shutdown
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    
    // Keep process alive
    process.on('uncaughtException', (error) => {
      logger.error('Uncaught exception', { error: error.message, stack: error.stack });
    });
    
    process.on('unhandledRejection', (reason, promise) => {
      logger.error('Unhandled rejection', { reason, promise });
    });
    
  } catch (error) {
    logger.error('Failed to start', { error: error.message, stack: error.stack });
    process.exit(1);
  }
};

// Run
main();
