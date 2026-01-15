/**
 * Standalone WhatsApp bot runner
 * Run with: npm run whatsapp
 */
import { initializeWhatsApp, setMessageHandler } from './client.js';
import { handleMessage } from './handlers.js';
import { startCleanupScheduler } from '../../services/storage/cleanupService.js';
import { checkFFmpegInstalled } from '../../services/video/ffmpegService.js';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('WhatsAppBot');

const main = async () => {
  console.log(`
╔═══════════════════════════════════════════╗
║     VIF Video Generator - WhatsApp Bot    ║
║                                           ║
║  Scan QR code to connect WhatsApp         ║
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
  
  // Initialize WhatsApp
  await initializeWhatsApp();
  
  // Handle shutdown
  process.on('SIGINT', async () => {
    logger.info('Shutting down...');
    process.exit(0);
  });
  
  process.on('SIGTERM', async () => {
    logger.info('Shutting down...');
    process.exit(0);
  });
};

main().catch((error) => {
  logger.error('Fatal error', { error: error.message, stack: error.stack });
  process.exit(1);
});
