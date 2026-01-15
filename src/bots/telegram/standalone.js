/**
 * Standalone Telegram bot runner
 * Run with: npm run telegram
 */
import { initializeTelegram, setMessageHandler, stopBot } from './client.js';
import { handleMessage } from './handlers.js';
import { startCleanupScheduler } from '../../services/storage/cleanupService.js';
import { checkFFmpegInstalled } from '../../services/video/ffmpegService.js';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('TelegramBot');

const main = async () => {
  console.log(`
╔═══════════════════════════════════════════╗
║     VIF Video Generator - Telegram Bot    ║
║                                           ║
║  Starting Telegram bot...                 ║
╚═══════════════════════════════════════════╝
`);
  
  // Check FFmpeg
  const ffmpegCheck = await checkFFmpegInstalled();
  if (!ffmpegCheck.installed) {
    logger.error('FFmpeg is not installed. Please install FFmpeg first.');
    process.exit(1);
  }
  logger.info('FFmpeg check passed', { version: ffmpegCheck.version });
  
  // Start cleanup scheduler
  startCleanupScheduler();
  
  // Set message handler
  setMessageHandler(handleMessage);
  
  // Initialize Telegram
  await initializeTelegram();
  
  logger.info('Telegram bot is running!');
  
  // Handle shutdown
  process.on('SIGINT', () => {
    logger.info('Shutting down...');
    stopBot();
    process.exit(0);
  });
  
  process.on('SIGTERM', () => {
    logger.info('Shutting down...');
    stopBot();
    process.exit(0);
  });
};

main().catch((error) => {
  logger.error('Fatal error', { error: error.message, stack: error.stack });
  process.exit(1);
});
