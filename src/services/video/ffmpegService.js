import ffmpeg from 'fluent-ffmpeg';
import fs from 'fs/promises';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';
import { fileExists, getFileSize, formatFileSize } from '../../utils/helpers.js';

const execAsync = promisify(exec);
const logger = createModuleLogger('FFmpeg');

/**
 * Check if FFmpeg is installed and available
 */
export const checkFFmpegInstalled = async () => {
  try {
    const { stdout } = await execAsync('ffmpeg -version');
    const version = stdout.split('\n')[0];
    logger.info('FFmpeg found', { version });
    return { installed: true, version };
  } catch (error) {
    logger.error('FFmpeg not found', { error: error.message });
    return { installed: false, error: error.message };
  }
};

/**
 * Get video metadata
 */
export const getVideoMetadata = (videoPath) => {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(videoPath, (err, metadata) => {
      if (err) {
        reject(err);
        return;
      }
      
      const videoStream = metadata.streams.find(s => s.codec_type === 'video');
      const audioStream = metadata.streams.find(s => s.codec_type === 'audio');
      
      resolve({
        duration: metadata.format.duration,
        size: metadata.format.size,
        bitrate: metadata.format.bit_rate,
        video: videoStream ? {
          codec: videoStream.codec_name,
          width: videoStream.width,
          height: videoStream.height,
          fps: eval(videoStream.r_frame_rate),
        } : null,
        audio: audioStream ? {
          codec: audioStream.codec_name,
          sampleRate: audioStream.sample_rate,
          channels: audioStream.channels,
        } : null,
      });
    });
  });
};

/**
 * Normalize a video file to standard format
 */
export const normalizeVideo = async (inputPath, outputPath, options = {}) => {
  const {
    fps = config.video.fps,
    resolution = config.video.resolution,
    bitrate = config.video.bitrate,
  } = options;
  
  const [width, height] = resolution.split('x').map(Number);
  
  logger.info('Normalizing video', { inputPath, outputPath, fps, resolution });
  
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .outputOptions([
        `-r ${fps}`,
        `-s ${width}x${height}`,
        `-b:v ${bitrate}`,
        '-c:v libx264',
        '-preset medium',
        '-pix_fmt yuv420p',
        '-movflags +faststart',
      ])
      .output(outputPath)
      .on('start', (cmd) => {
        logger.debug('FFmpeg command', { cmd });
      })
      .on('progress', (progress) => {
        if (progress.percent) {
          logger.debug('Normalization progress', { percent: progress.percent.toFixed(1) });
        }
      })
      .on('end', () => {
        logger.info('Video normalized successfully', { outputPath });
        resolve(outputPath);
      })
      .on('error', (err) => {
        logger.error('Video normalization failed', { error: err.message });
        reject(err);
      })
      .run();
  });
};

/**
 * Create concat list file for FFmpeg
 */
export const createConcatList = async (videoPaths, listPath) => {
  const content = videoPaths
    .map(p => `file '${p.replace(/'/g, "'\\''")}'`)
    .join('\n');
  
  await fs.writeFile(listPath, content);
  logger.info('Concat list created', { listPath, fileCount: videoPaths.length });
  
  return listPath;
};

/**
 * Stitch multiple videos into one
 */
export const stitchVideos = async (videoPaths, outputPath, options = {}) => {
  const {
    normalize = true,
    fps = config.video.fps,
    resolution = config.video.resolution,
    bitrate = config.video.bitrate,
  } = options;
  
  logger.info('Starting video stitching', { 
    inputCount: videoPaths.length, 
    outputPath,
    normalize,
  });
  
  // Validate all input files exist
  for (const videoPath of videoPaths) {
    if (!await fileExists(videoPath)) {
      throw new Error(`Input video not found: ${videoPath}`);
    }
  }
  
  const outputDir = path.dirname(outputPath);
  await fs.mkdir(outputDir, { recursive: true });
  
  // Create temp directory for normalized videos
  const tempDir = path.join(outputDir, 'temp_stitch');
  await fs.mkdir(tempDir, { recursive: true });
  
  let videosToConcat = videoPaths;
  
  // Normalize videos if needed
  if (normalize) {
    logger.info('Normalizing videos before stitching');
    const normalizedPaths = [];
    
    for (let i = 0; i < videoPaths.length; i++) {
      const normalizedPath = path.join(tempDir, `normalized_${i}.mp4`);
      await normalizeVideo(videoPaths[i], normalizedPath, { fps, resolution, bitrate });
      normalizedPaths.push(normalizedPath);
    }
    
    videosToConcat = normalizedPaths;
  }
  
  // Create concat list
  const listPath = path.join(tempDir, 'concat_list.txt');
  await createConcatList(videosToConcat, listPath);
  
  // Concatenate videos
  return new Promise((resolve, reject) => {
    ffmpeg()
      .input(listPath)
      .inputOptions(['-f concat', '-safe 0'])
      .outputOptions([
        '-c copy',
        '-movflags +faststart',
      ])
      .output(outputPath)
      .on('start', (cmd) => {
        logger.debug('Concat command', { cmd });
      })
      .on('end', async () => {
        logger.info('Video stitching completed', { outputPath });
        
        // Clean up temp files
        try {
          await fs.rm(tempDir, { recursive: true, force: true });
        } catch (e) {
          logger.warn('Failed to clean up temp stitch directory', { error: e.message });
        }
        
        resolve(outputPath);
      })
      .on('error', async (err) => {
        logger.error('Video stitching failed', { error: err.message });
        
        // Clean up temp files
        try {
          await fs.rm(tempDir, { recursive: true, force: true });
        } catch (e) {
          // Ignore cleanup errors
        }
        
        reject(err);
      })
      .run();
  });
};

/**
 * Add background music to video
 */
export const addBackgroundMusic = async (videoPath, musicPath, outputPath, options = {}) => {
  const {
    musicVolume = 0.3,
    fadeIn = 2,
    fadeOut = 2,
  } = options;
  
  logger.info('Adding background music', { videoPath, musicPath, outputPath });
  
  if (!await fileExists(musicPath)) {
    logger.warn('Music file not found, skipping', { musicPath });
    // Copy video without music
    await fs.copyFile(videoPath, outputPath);
    return outputPath;
  }
  
  // Get video duration for music loop/trim
  const metadata = await getVideoMetadata(videoPath);
  const duration = metadata.duration;
  
  return new Promise((resolve, reject) => {
    ffmpeg()
      .input(videoPath)
      .input(musicPath)
      .complexFilter([
        // Loop music if needed and trim to video length
        `[1:a]aloop=loop=-1:size=2e+09,atrim=0:${duration},afade=t=in:st=0:d=${fadeIn},afade=t=out:st=${duration - fadeOut}:d=${fadeOut},volume=${musicVolume}[music]`,
        // Mix original audio (if any) with music
        `[0:a][music]amix=inputs=2:duration=first[aout]`,
      ])
      .outputOptions([
        '-map 0:v',
        '-map [aout]',
        '-c:v copy',
        '-c:a aac',
        '-shortest',
      ])
      .output(outputPath)
      .on('end', () => {
        logger.info('Background music added', { outputPath });
        resolve(outputPath);
      })
      .on('error', (err) => {
        logger.error('Failed to add background music', { error: err.message });
        // Fallback: copy video without music
        fs.copyFile(videoPath, outputPath)
          .then(() => resolve(outputPath))
          .catch(reject);
      })
      .run();
  });
};

/**
 * Compress video to meet size limits
 */
export const compressVideo = async (inputPath, outputPath, maxSizeMB = 50) => {
  const currentSize = await getFileSize(inputPath);
  const targetSize = maxSizeMB * 1024 * 1024;
  
  if (currentSize <= targetSize) {
    logger.info('Video already within size limit', { 
      currentSize: formatFileSize(currentSize),
      limit: formatFileSize(targetSize),
    });
    await fs.copyFile(inputPath, outputPath);
    return outputPath;
  }
  
  logger.info('Compressing video', {
    currentSize: formatFileSize(currentSize),
    targetSize: formatFileSize(targetSize),
  });
  
  // Get duration to calculate target bitrate
  const metadata = await getVideoMetadata(inputPath);
  const duration = metadata.duration;
  
  // Calculate target bitrate (with 10% margin)
  const targetBitrate = Math.floor((targetSize * 8 * 0.9) / duration);
  const videoBitrate = Math.floor(targetBitrate * 0.9); // 90% for video
  const audioBitrate = Math.floor(targetBitrate * 0.1); // 10% for audio
  
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .outputOptions([
        `-b:v ${videoBitrate}`,
        `-b:a ${Math.min(audioBitrate, 128000)}`,
        '-c:v libx264',
        '-preset slow',
        '-c:a aac',
        '-movflags +faststart',
      ])
      .output(outputPath)
      .on('end', async () => {
        const newSize = await getFileSize(outputPath);
        logger.info('Video compressed', {
          originalSize: formatFileSize(currentSize),
          newSize: formatFileSize(newSize),
          reduction: `${((1 - newSize / currentSize) * 100).toFixed(1)}%`,
        });
        resolve(outputPath);
      })
      .on('error', (err) => {
        logger.error('Video compression failed', { error: err.message });
        reject(err);
      })
      .run();
  });
};

/**
 * Generate thumbnail from video
 */
export const generateThumbnail = async (videoPath, outputPath, timeSeconds = 0) => {
  logger.info('Generating thumbnail', { videoPath, timeSeconds });
  
  return new Promise((resolve, reject) => {
    ffmpeg(videoPath)
      .screenshots({
        timestamps: [timeSeconds],
        filename: path.basename(outputPath),
        folder: path.dirname(outputPath),
        size: '640x360',
      })
      .on('end', () => {
        logger.info('Thumbnail generated', { outputPath });
        resolve(outputPath);
      })
      .on('error', (err) => {
        logger.error('Thumbnail generation failed', { error: err.message });
        reject(err);
      });
  });
};

export default {
  checkFFmpegInstalled,
  getVideoMetadata,
  normalizeVideo,
  stitchVideos,
  addBackgroundMusic,
  compressVideo,
  generateThumbnail,
  createConcatList,
};
