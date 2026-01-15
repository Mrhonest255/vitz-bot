# VIF API Documentation

This document describes the internal API and services for the VIF Video Generator Bot.

## Services Overview

### 1. Gemini Services

#### Text Service (`services/gemini/textService.js`)

**generateText(prompt, options)**
Generate text using Gemini API.

```javascript
import { generateText } from './services/gemini/textService.js';

const response = await generateText('Describe a sunset scene', {
  model: 'gemini-2.0-flash',
  temperature: 0.7,
  maxTokens: 4096,
});
```

**generateJSON(prompt, schema)**
Generate structured JSON response.

```javascript
import { generateJSON } from './services/gemini/textService.js';

const data = await generateJSON('List 5 colors', {
  colors: ['string'],
});
// Returns: { colors: ['red', 'blue', ...] }
```

**splitStoryIntoScenes(storyPrompt, sceneCount)**
Split a story into cinematic scene prompts.

```javascript
import { splitStoryIntoScenes } from './services/gemini/textService.js';

const scenes = await splitStoryIntoScenes(
  'A woman walks through a garden',
  10
);
// Returns array of scene objects with prompts
```

#### Video Service (`services/gemini/videoService.js`)

**generateVideoScene(prompt, jobId, sceneNumber, options)**
Generate a single video scene.

```javascript
import { generateVideoScene } from './services/gemini/videoService.js';

const videoPath = await generateVideoScene(
  'A sunset over the ocean',
  'job_abc123',
  1,
  { aspectRatio: '16:9', duration: 6 }
);
```

**generateAllScenes(scenes, jobId, onProgress)**
Generate all video scenes with progress callback.

```javascript
import { generateAllScenes } from './services/gemini/videoService.js';

const videoPaths = await generateAllScenes(scenes, jobId, (progress) => {
  console.log(`Scene ${progress.current}/${progress.total}`);
});
```

---

### 2. Prompt Service

#### Splitter Service (`services/prompt/splitterService.js`)

**splitPromptIntoScenes(storyPrompt, totalDuration, options)**

```javascript
import { splitPromptIntoScenes } from './services/prompt/splitterService.js';

const result = await splitPromptIntoScenes(
  'A day in the life of a baker',
  60,
  { style: 'documentary', enhancePrompts: true }
);

// Returns:
// {
//   originalPrompt: '...',
//   totalDuration: 60,
//   sceneCount: 10,
//   sceneDuration: 6,
//   style: 'documentary',
//   scenes: [...]
// }
```

**validatePrompt(prompt)**

```javascript
import { validatePrompt } from './services/prompt/splitterService.js';

const validation = validatePrompt('My story...');
// { valid: true, errors: [], sanitized: 'My story...' }
```

---

### 3. Video Services

#### FFmpeg Service (`services/video/ffmpegService.js`)

**stitchVideos(videoPaths, outputPath, options)**

```javascript
import { stitchVideos } from './services/video/ffmpegService.js';

await stitchVideos(
  ['scene1.mp4', 'scene2.mp4', 'scene3.mp4'],
  'output/final.mp4',
  { normalize: true, fps: 24, resolution: '1280x720' }
);
```

**addBackgroundMusic(videoPath, musicPath, outputPath, options)**

```javascript
import { addBackgroundMusic } from './services/video/ffmpegService.js';

await addBackgroundMusic(
  'video.mp4',
  'music.mp3',
  'output.mp4',
  { musicVolume: 0.3, fadeIn: 2, fadeOut: 2 }
);
```

**compressVideo(inputPath, outputPath, maxSizeMB)**

```javascript
import { compressVideo } from './services/video/ffmpegService.js';

await compressVideo('input.mp4', 'output.mp4', 50); // 50MB max
```

#### Generator Service (`services/video/generatorService.js`)

**generateVideo(storyPrompt, options)**
Main orchestration function for complete video generation.

```javascript
import { generateVideo } from './services/video/generatorService.js';

const job = await generateVideo('A beautiful sunset story', {
  duration: 60,
  style: 'cinematic realism',
  addMusic: false,
  userId: 'user123',
  onProgress: (job) => {
    console.log(job.progress.message);
  },
});

// Returns job object with result
```

---

### 4. Job Queue

#### Job Queue (`queue/jobQueue.js`)

**addJob(userId, prompt, options)**

```javascript
import { addJob } from './queue/jobQueue.js';

const queueInfo = await addJob('user123', 'My story', {
  duration: 60,
  onProgress: (job) => { /* update UI */ },
  onComplete: (job) => { /* send video */ },
  onError: (error, job) => { /* handle error */ },
});

// { queuePosition: 1, estimatedWait: 5 }
```

**canUserSubmitJob(userId)**

```javascript
import { canUserSubmitJob } from './queue/jobQueue.js';

if (canUserSubmitJob('user123')) {
  // User can submit
}
```

**cancelUserJob(userId)**

```javascript
import { cancelUserJob } from './queue/jobQueue.js';

const cancelled = await cancelUserJob('user123');
```

**getQueueStats()**

```javascript
import { getQueueStats } from './queue/jobQueue.js';

const stats = getQueueStats();
// { queueLength: 5, isProcessing: true, activeUsers: 3 }
```

---

### 5. Storage Service

#### Cleanup Service (`services/storage/cleanupService.js`)

**startCleanupScheduler()**

```javascript
import { startCleanupScheduler } from './services/storage/cleanupService.js';

startCleanupScheduler(); // Runs cleanup every X minutes
```

**cleanupJob(jobId)**

```javascript
import { cleanupJob } from './services/storage/cleanupService.js';

await cleanupJob('job_abc123'); // Delete all files for this job
```

---

## Data Structures

### Job Object

```typescript
interface Job {
  id: string;
  userId: string;
  status: 'pending' | 'splitting' | 'generating' | 'stitching' | 'finalizing' | 'completed' | 'failed' | 'cancelled';
  prompt: string;
  duration: number;
  style: string;
  progress: {
    stage: string;
    current: number;
    total: number;
    message: string;
  };
  scenes?: Scene[];
  result?: {
    videoPath: string;
    thumbnailPath: string;
    duration: number;
    fileSize: number;
    fileSizeFormatted: string;
    durationFormatted: string;
    resolution: string;
    sceneCount: number;
  };
  error?: string;
  createdAt: Date;
  updatedAt: Date;
}
```

### Scene Object

```typescript
interface Scene {
  scene_number: number;
  visual_description: string;
  camera_movement: string;
  lighting: string;
  mood: string;
  style: string;
  video_prompt: string;
  original_prompt?: string;
}
```

---

## Configuration Reference

### Environment Variables

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `NODE_ENV` | string | development | Environment mode |
| `PORT` | number | 3003 | Server port |
| `GEMINI_API_KEY` | string | required | Google Gemini API key |
| `BOT_MODE` | string | whatsapp | Bot mode (whatsapp/telegram/both) |
| `TELEGRAM_BOT_TOKEN` | string | - | Telegram bot token |
| `VIDEO_SCENE_DURATION` | number | 6 | Scene duration in seconds |
| `VIDEO_TOTAL_DURATION` | number | 60 | Default video duration |
| `VIDEO_FPS` | number | 24 | Output video FPS |
| `VIDEO_RESOLUTION` | string | 1280x720 | Output resolution |
| `CLEANUP_AFTER_MINUTES` | number | 30 | Auto-cleanup delay |
| `MAX_CONCURRENT_JOBS_PER_USER` | number | 1 | Jobs per user limit |

### Config Object

Access configuration via:

```javascript
import config from './config/index.js';

console.log(config.video.fps);
console.log(config.paths.temp);
console.log(config.limits.maxVideoSizeBytes);
```

---

## Error Handling

All services throw errors that should be caught:

```javascript
try {
  await generateVideo(prompt, options);
} catch (error) {
  if (error.message.includes('prompt')) {
    // Prompt validation error
  } else if (error.message.includes('API')) {
    // API error
  } else if (error.message.includes('FFmpeg')) {
    // Video processing error
  }
}
```

## Extending the Bot

### Adding New Commands

1. Edit `bots/whatsapp/handlers.js` or `bots/telegram/handlers.js`
2. Add command parsing in `utils/helpers.js` → `parseVideoCommand()`
3. Create handler function
4. Update help message

### Adding Payment Integration

1. Set `ENABLE_PAYMENT_CHECK=true` in `.env`
2. Implement `checkUserAllowed()` in handlers.js
3. Integrate with your payment provider's API

### Adding New Video Styles

1. Edit prompt templates in `services/prompt/splitterService.js`
2. Add style keywords to the splitting prompt
3. Update `STORY_TEMPLATES` for predefined options
