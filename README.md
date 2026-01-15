# VIF - AI Video Generator Bot

A production-ready AI video generation bot that creates full 1-minute videos from text prompts using Google Gemini API. Supports WhatsApp and Telegram.

## Features

- 🎬 Generate 30s, 1min, or 2min AI videos from text prompts
- 🤖 Support for WhatsApp (Baileys MD) and Telegram (Telegraf)
- 📝 Automatic story-to-scenes splitting using AI
- 🎞️ FFmpeg-powered video stitching and processing
- 📊 Real-time progress updates
- 🔒 Rate limiting and user job management
- 🧹 Automatic file cleanup
- 💰 Monetization hooks ready
- 📈 Scalable architecture

## System Requirements

- **OS**: Linux (Ubuntu 20.04+ recommended) / Windows / macOS
- **Node.js**: 18.0.0 or higher
- **FFmpeg**: Latest version
- **RAM**: 4GB minimum (8GB recommended)
- **Storage**: 20GB+ for temp video files

## Quick Start

### 1. Clone and Install

```bash
cd /path/to/vif
npm install
```

### 2. Install FFmpeg

**Ubuntu/Debian:**
```bash
sudo apt update
sudo apt install ffmpeg
```

**CentOS/RHEL:**
```bash
sudo yum install epel-release
sudo yum install ffmpeg
```

**macOS:**
```bash
brew install ffmpeg
```

**Windows:**
Download from https://ffmpeg.org/download.html and add to PATH.

### 3. Configure Environment

```bash
cp .env.example .env
nano .env
```

Edit the `.env` file:

```env
# Required
GEMINI_API_KEY=your_gemini_api_key

# Bot mode (whatsapp, telegram, both)
BOT_MODE=whatsapp

# For Telegram (if using)
TELEGRAM_BOT_TOKEN=your_telegram_bot_token
```

### 4. Start the Bot

**WhatsApp Only:**
```bash
npm run whatsapp
```

**Telegram Only:**
```bash
npm run telegram
```

**Both Bots:**
```bash
npm start
```

### 5. Connect WhatsApp

When running WhatsApp mode, a QR code will appear in the terminal. Scan it with WhatsApp to connect.

## Commands

| Command | Description |
|---------|-------------|
| `/video <prompt>` | Generate a 1-minute video |
| `/video30 <prompt>` | Generate a 30-second video |
| `/video2min <prompt>` | Generate a 2-minute video |
| `/status` | Check current job status |
| `/cancel` | Cancel current job |
| `/help` | Show help message |

## Example Prompts

**Cinematic Story:**
```
/video A cinematic silent story of a woman leaving her house at dawn, walking through misty streets to the local market, carefully selecting fresh vegetables, and returning home as the sun rises fully.
```

**Nature Documentary:**
```
/video A breathtaking nature documentary showing the African savanna at sunset, with elephants walking towards a watering hole, birds flying overhead, and the golden sun setting behind acacia trees.
```

**Urban Timelapse:**
```
/video30 A dynamic timelapse of a busy city intersection from sunrise to sunset, showing the flow of cars, pedestrians, and changing light throughout the day.
```

## Project Structure

```
vif/
├── src/
│   ├── config/
│   │   └── index.js          # Configuration management
│   ├── services/
│   │   ├── gemini/
│   │   │   ├── textService.js    # Text generation (scene splitting)
│   │   │   └── videoService.js   # Video generation
│   │   ├── video/
│   │   │   ├── ffmpegService.js  # FFmpeg operations
│   │   │   └── generatorService.js # Main video pipeline
│   │   ├── prompt/
│   │   │   └── splitterService.js # Story to scenes
│   │   └── storage/
│   │       └── cleanupService.js  # File cleanup
│   ├── bots/
│   │   ├── whatsapp/
│   │   │   ├── client.js     # WhatsApp connection
│   │   │   ├── handlers.js   # Message handlers
│   │   │   └── standalone.js # Standalone runner
│   │   └── telegram/
│   │       ├── client.js     # Telegram connection
│   │       ├── handlers.js   # Message handlers
│   │       └── standalone.js # Standalone runner
│   ├── queue/
│   │   └── jobQueue.js       # Job queue management
│   ├── utils/
│   │   ├── logger.js         # Logging
│   │   └── helpers.js        # Utility functions
│   └── index.js              # Main entry point
├── temp/                     # Temporary files
├── output/                   # Generated videos
├── sessions/                 # WhatsApp sessions
├── logs/                     # Log files
├── .env                      # Environment config
├── .env.example              # Example config
├── package.json
└── README.md
```

## Configuration Options

| Variable | Description | Default |
|----------|-------------|---------|
| `NODE_ENV` | Environment | production |
| `PORT` | Server port | 3003 |
| `GEMINI_API_KEY` | Google Gemini API key | Required |
| `BOT_MODE` | Bot mode | whatsapp |
| `TELEGRAM_BOT_TOKEN` | Telegram bot token | - |
| `VIDEO_SCENE_DURATION` | Scene duration (seconds) | 6 |
| `VIDEO_TOTAL_DURATION` | Total video duration | 60 |
| `VIDEO_FPS` | Output FPS | 24 |
| `VIDEO_RESOLUTION` | Output resolution | 1280x720 |
| `CLEANUP_AFTER_MINUTES` | File cleanup delay | 30 |
| `MAX_CONCURRENT_JOBS_PER_USER` | Jobs per user | 1 |

## Video Generation Flow

1. **User sends prompt** → `/video A story about...`
2. **Prompt validation** → Check length and content
3. **Scene splitting** → AI splits story into 9-10 scenes
4. **Video generation** → Each scene → AI video (6-7 seconds)
5. **Normalization** → Standardize FPS, resolution, codec
6. **Stitching** → Combine all scenes with FFmpeg
7. **Compression** → Optimize for platform limits
8. **Delivery** → Send video to user
9. **Cleanup** → Delete files after delay

## Production Deployment

### Using PM2

```bash
# Install PM2
npm install -g pm2

# Start application
pm2 start src/index.js --name vif

# View logs
pm2 logs vif

# Auto-start on reboot
pm2 startup
pm2 save
```

### Using systemd

Create `/etc/systemd/system/vif.service`:

```ini
[Unit]
Description=VIF Video Generator Bot
After=network.target

[Service]
Type=simple
User=your-user
WorkingDirectory=/path/to/vif
ExecStart=/usr/bin/node src/index.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable vif
sudo systemctl start vif
```

## Monetization Integration

The bot includes hooks for payment verification. To enable:

1. Set `ENABLE_PAYMENT_CHECK=true` in `.env`
2. Configure `PAYMENT_API_URL` and `PAYMENT_API_KEY`
3. Implement verification logic in `handlers.js` → `checkUserAllowed()`

Example integration:
```javascript
const checkUserAllowed = async (userId) => {
  if (!config.payment.enabled) return { allowed: true };
  
  const response = await axios.post(config.payment.apiUrl, {
    userId,
    action: 'check_subscription'
  }, {
    headers: { 'Authorization': `Bearer ${config.payment.apiKey}` }
  });
  
  return {
    allowed: response.data.active,
    message: response.data.message
  };
};
```

## Scaling

### For Higher Load

1. **Use Redis** for job queue (replace in-memory queue)
2. **Multiple workers** for video generation
3. **CDN** for video delivery
4. **Object storage** (S3, GCS) for video files

### Redis Queue Setup

```env
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=your_password
```

## Troubleshooting

### WhatsApp not connecting
- Delete `sessions/whatsapp` folder and restart
- Check if another instance is running
- Verify network connectivity

### FFmpeg errors
- Ensure FFmpeg is installed: `ffmpeg -version`
- Check temp folder permissions
- Verify disk space

### Video generation fails
- Check Gemini API key and quotas
- Verify prompt doesn't violate content policies
- Check logs: `tail -f logs/vif.log`

### Large file issues
- Increase `VIDEO_BITRATE` for quality vs size
- Use compression settings
- Consider external hosting for large files

## API Reference

### Video Generation Service

```javascript
import { generateVideo } from './services/video/generatorService.js';

const result = await generateVideo('Your story prompt', {
  duration: 60,
  style: 'cinematic realism',
  userId: 'user123',
  onProgress: (job) => console.log(job.progress),
});
```

### Prompt Splitter

```javascript
import { splitPromptIntoScenes } from './services/prompt/splitterService.js';

const scenes = await splitPromptIntoScenes(
  'A story about...',
  60, // duration
  { style: 'cinematic' }
);
```

## License

MIT License - See LICENSE file for details.

## Support

For issues and feature requests, please open an issue on GitHub.

---

Made with ❤️ by VIF Team
