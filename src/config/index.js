import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

// Ensure directories exist
const ensureDir = (dir) => {
  const fullPath = path.isAbsolute(dir) ? dir : path.join(ROOT_DIR, dir);
  if (!fs.existsSync(fullPath)) {
    fs.mkdirSync(fullPath, { recursive: true });
  }
  return fullPath;
};

const config = {
  // Environment
  env: process.env.NODE_ENV || 'development',
  isDev: process.env.NODE_ENV !== 'production',
  
  // Server
  server: {
    port: parseInt(process.env.PORT, 10) || 3003,
    host: process.env.HOST || '0.0.0.0',
  },
  
  // Gemini API
  gemini: {
    apiKey: process.env.GEMINI_API_KEY,
    textModel: 'gemini-2.0-flash',
    videoModel: 'veo-3.0-generate-001', // Veo 3 video generation model
    maxRetries: 3,
    retryDelay: 2000,
  },
  
  // Bot Configuration
  bot: {
    mode: process.env.BOT_MODE || 'whatsapp', // whatsapp, telegram, both
    commandPrefix: '/',
  },
  
  // Telegram
  telegram: {
    token: process.env.TELEGRAM_BOT_TOKEN,
  },
  
  // Redis (for job queue)
  redis: {
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: parseInt(process.env.REDIS_PORT, 10) || 6379,
    password: process.env.REDIS_PASSWORD || undefined,
  },
  
  // Video Settings - 9:16 Portrait for WhatsApp/TikTok/Reels
  video: {
    sceneDuration: parseInt(process.env.VIDEO_SCENE_DURATION, 10) || 6,
    totalDuration: parseInt(process.env.VIDEO_TOTAL_DURATION, 10) || 60,
    fps: parseInt(process.env.VIDEO_FPS, 10) || 24,
    resolution: process.env.VIDEO_RESOLUTION || '720x1280',
    aspectRatio: process.env.VIDEO_ASPECT_RATIO || '9:16',
    bitrate: process.env.VIDEO_BITRATE || '2500k',
    format: 'mp4',
    codec: 'libx264',
    audioCodec: 'aac',
  },
  
  // Storage Paths
  paths: {
    root: ROOT_DIR,
    temp: ensureDir(process.env.TEMP_DIR || './temp'),
    output: ensureDir(process.env.OUTPUT_DIR || './output'),
    sessions: ensureDir(process.env.SESSION_DIR || './sessions'),
    logs: ensureDir('./logs'),
    music: ensureDir('./assets/music'),
  },
  
  // Cleanup Settings
  cleanup: {
    afterMinutes: parseInt(process.env.CLEANUP_AFTER_MINUTES, 10) || 30,
    intervalMinutes: 10,
  },
  
  // Rate Limiting
  limits: {
    maxConcurrentJobsPerUser: parseInt(process.env.MAX_CONCURRENT_JOBS_PER_USER, 10) || 1,
    maxQueueSize: parseInt(process.env.MAX_QUEUE_SIZE, 10) || 100,
    jobTimeoutMinutes: parseInt(process.env.JOB_TIMEOUT_MINUTES, 10) || 15,
    maxVideoSizeBytes: 50 * 1024 * 1024, // 50MB for WhatsApp
  },
  
  // Monetization
  payment: {
    enabled: process.env.ENABLE_PAYMENT_CHECK === 'true',
    apiUrl: process.env.PAYMENT_API_URL,
    apiKey: process.env.PAYMENT_API_KEY,
  },
  
  // Webhook
  webhook: {
    url: process.env.WEBHOOK_URL,
    secret: process.env.WEBHOOK_SECRET,
  },
  
  // Logging
  logging: {
    level: process.env.LOG_LEVEL || 'info',
    file: process.env.LOG_FILE || './logs/vif.log',
  },
  
  // Video Durations (for future scalability)
  videoDurations: {
    short: 30,   // 30 seconds
    medium: 60,  // 1 minute (default)
    long: 120,   // 2 minutes
  },
};

// Calculate number of scenes based on total duration and scene duration
config.video.getSceneCount = (totalDuration = config.video.totalDuration) => {
  return Math.ceil(totalDuration / config.video.sceneDuration);
};

// Validate configuration
const validateConfig = () => {
  const errors = [];
  
  if (!config.gemini.apiKey) {
    errors.push('GEMINI_API_KEY is required');
  }
  
  if (config.bot.mode === 'telegram' || config.bot.mode === 'both') {
    if (!config.telegram.token) {
      errors.push('TELEGRAM_BOT_TOKEN is required when using Telegram mode');
    }
  }
  
  if (errors.length > 0) {
    console.error('Configuration errors:');
    errors.forEach(err => console.error(`  - ${err}`));
    process.exit(1);
  }
};

// Run validation
validateConfig();

export default config;
