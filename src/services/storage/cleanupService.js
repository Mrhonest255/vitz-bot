import fs from 'fs/promises';
import path from 'path';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('Cleanup');

/**
 * Delete files older than specified minutes
 */
export const cleanupOldFiles = async (directory, maxAgeMinutes) => {
  const now = Date.now();
  const maxAge = maxAgeMinutes * 60 * 1000;
  let deletedCount = 0;
  let deletedSize = 0;
  
  try {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(directory, entry.name);
      
      try {
        const stats = await fs.stat(fullPath);
        const age = now - stats.mtimeMs;
        
        if (age > maxAge) {
          if (entry.isDirectory()) {
            await fs.rm(fullPath, { recursive: true, force: true });
            logger.info('Deleted old directory', { path: fullPath, ageMinutes: Math.round(age / 60000) });
          } else {
            deletedSize += stats.size;
            await fs.unlink(fullPath);
            logger.info('Deleted old file', { path: fullPath, ageMinutes: Math.round(age / 60000) });
          }
          deletedCount++;
        }
      } catch (error) {
        logger.warn('Failed to process file for cleanup', { path: fullPath, error: error.message });
      }
    }
    
    return { deletedCount, deletedSize };
  } catch (error) {
    logger.error('Cleanup failed', { directory, error: error.message });
    return { deletedCount: 0, deletedSize: 0, error: error.message };
  }
};

/**
 * Run cleanup on all temp and output directories
 */
export const runCleanup = async () => {
  logger.info('Starting scheduled cleanup');
  
  const results = {
    temp: await cleanupOldFiles(config.paths.temp, config.cleanup.afterMinutes),
    output: await cleanupOldFiles(config.paths.output, config.cleanup.afterMinutes),
  };
  
  const totalDeleted = results.temp.deletedCount + results.output.deletedCount;
  const totalSize = results.temp.deletedSize + results.output.deletedSize;
  
  if (totalDeleted > 0) {
    logger.info('Cleanup completed', {
      deletedFiles: totalDeleted,
      freedSpace: `${(totalSize / (1024 * 1024)).toFixed(2)} MB`,
    });
  }
  
  return results;
};

/**
 * Start cleanup interval
 */
let cleanupInterval = null;

export const startCleanupScheduler = () => {
  if (cleanupInterval) {
    return;
  }
  
  const intervalMs = config.cleanup.intervalMinutes * 60 * 1000;
  
  cleanupInterval = setInterval(async () => {
    await runCleanup();
  }, intervalMs);
  
  logger.info('Cleanup scheduler started', { intervalMinutes: config.cleanup.intervalMinutes });
  
  // Run initial cleanup
  runCleanup();
};

export const stopCleanupScheduler = () => {
  if (cleanupInterval) {
    clearInterval(cleanupInterval);
    cleanupInterval = null;
    logger.info('Cleanup scheduler stopped');
  }
};

/**
 * Clean up a specific job
 */
export const cleanupJob = async (jobId) => {
  const tempDir = path.join(config.paths.temp, jobId);
  const outputDir = path.join(config.paths.output, jobId);
  
  try {
    await fs.rm(tempDir, { recursive: true, force: true });
    await fs.rm(outputDir, { recursive: true, force: true });
    logger.info('Job cleaned up', { jobId });
    return true;
  } catch (error) {
    logger.warn('Job cleanup failed', { jobId, error: error.message });
    return false;
  }
};

export default {
  cleanupOldFiles,
  runCleanup,
  startCleanupScheduler,
  stopCleanupScheduler,
  cleanupJob,
};
