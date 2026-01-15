import NodeCache from 'node-cache';
import config from '../config/index.js';
import { createModuleLogger } from '../utils/logger.js';
import { generateVideo, cancelJob, JobStatus } from '../services/video/generatorService.js';
import { cleanupJob } from '../services/storage/cleanupService.js';

const logger = createModuleLogger('JobQueue');

/**
 * In-memory job queue using NodeCache
 * For production with high load, replace with Bull/Redis
 */
const jobCache = new NodeCache({
  stdTTL: config.limits.jobTimeoutMinutes * 60,
  checkperiod: 60,
});

// Track active jobs per user
const userActiveJobs = new Map();

// Job processing queue
const processingQueue = [];
let isProcessing = false;

/**
 * Job structure
 */
const createJobEntry = (userId, prompt, options = {}) => {
  return {
    id: null, // Will be set by generator
    userId,
    prompt,
    options,
    status: JobStatus.PENDING,
    progress: null,
    result: null,
    error: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
};

/**
 * Check if user can submit a new job
 */
export const canUserSubmitJob = (userId) => {
  const activeJobs = userActiveJobs.get(userId) || 0;
  return activeJobs < config.limits.maxConcurrentJobsPerUser;
};

/**
 * Get user's current active job count
 */
export const getUserActiveJobCount = (userId) => {
  return userActiveJobs.get(userId) || 0;
};

/**
 * Add a job to the queue
 */
export const addJob = async (userId, prompt, options = {}) => {
  // Check user limit
  if (!canUserSubmitJob(userId)) {
    throw new Error('You already have a video being generated. Please wait for it to complete.');
  }
  
  // Check queue size
  if (processingQueue.length >= config.limits.maxQueueSize) {
    throw new Error('The queue is full. Please try again later.');
  }
  
  const jobEntry = createJobEntry(userId, prompt, options);
  const queuePosition = processingQueue.length + 1;
  
  // Add to queue
  processingQueue.push(jobEntry);
  
  // Update user active jobs
  userActiveJobs.set(userId, (userActiveJobs.get(userId) || 0) + 1);
  
  logger.info('Job added to queue', { 
    userId, 
    queuePosition,
    queueLength: processingQueue.length,
  });
  
  // Start processing if not already running
  processNextJob();
  
  return {
    queuePosition,
    estimatedWait: queuePosition * 5, // Rough estimate in minutes
  };
};

/**
 * Process the next job in queue
 */
const processNextJob = async () => {
  if (isProcessing || processingQueue.length === 0) {
    return;
  }
  
  isProcessing = true;
  const jobEntry = processingQueue.shift();
  
  if (!jobEntry) {
    isProcessing = false;
    return;
  }
  
  logger.info('Processing job', { userId: jobEntry.userId, prompt: jobEntry.prompt.substring(0, 50) });
  
  try {
    // Generate video
    const result = await generateVideo(jobEntry.prompt, {
      ...jobEntry.options,
      userId: jobEntry.userId,
      onProgress: async (progress) => {
        jobEntry.status = progress.status;
        jobEntry.progress = progress.progress;
        jobEntry.updatedAt = new Date();
        
        // Notify via callback if provided
        if (jobEntry.options.onProgress) {
          await jobEntry.options.onProgress(progress);
        }
      },
    });
    
    // Update job with result
    jobEntry.id = result.id;
    jobEntry.status = JobStatus.COMPLETED;
    jobEntry.result = result.result;
    jobEntry.updatedAt = new Date();
    
    // Store completed job
    jobCache.set(`job:${result.id}`, jobEntry);
    
    // Notify completion
    if (jobEntry.options.onComplete) {
      await jobEntry.options.onComplete(result);
    }
    
    logger.info('Job completed', { jobId: result.id, userId: jobEntry.userId });
    
  } catch (error) {
    jobEntry.status = JobStatus.FAILED;
    jobEntry.error = error.message;
    jobEntry.updatedAt = new Date();
    
    // Notify error
    if (jobEntry.options.onError) {
      await jobEntry.options.onError(error, jobEntry);
    }
    
    logger.error('Job failed', { 
      userId: jobEntry.userId, 
      error: error.message,
    });
    
  } finally {
    // Decrease user active jobs
    const currentCount = userActiveJobs.get(jobEntry.userId) || 1;
    if (currentCount <= 1) {
      userActiveJobs.delete(jobEntry.userId);
    } else {
      userActiveJobs.set(jobEntry.userId, currentCount - 1);
    }
    
    isProcessing = false;
    
    // Process next job
    processNextJob();
  }
};

/**
 * Get job by ID
 */
export const getJob = (jobId) => {
  return jobCache.get(`job:${jobId}`);
};

/**
 * Cancel a job
 */
export const cancelUserJob = async (userId) => {
  // Find user's job in queue
  const index = processingQueue.findIndex(j => j.userId === userId);
  
  if (index !== -1) {
    const job = processingQueue.splice(index, 1)[0];
    
    // Decrease user active jobs
    const currentCount = userActiveJobs.get(userId) || 1;
    if (currentCount <= 1) {
      userActiveJobs.delete(userId);
    } else {
      userActiveJobs.set(userId, currentCount - 1);
    }
    
    logger.info('Job cancelled', { userId });
    return true;
  }
  
  return false;
};

/**
 * Get queue statistics
 */
export const getQueueStats = () => {
  return {
    queueLength: processingQueue.length,
    isProcessing,
    activeUsers: userActiveJobs.size,
    maxQueueSize: config.limits.maxQueueSize,
  };
};

/**
 * Clean up completed job files
 */
export const cleanupCompletedJob = async (jobId) => {
  const job = jobCache.get(`job:${jobId}`);
  
  if (job && job.status === JobStatus.COMPLETED) {
    await cleanupJob(jobId);
    jobCache.del(`job:${jobId}`);
    return true;
  }
  
  return false;
};

export default {
  addJob,
  getJob,
  canUserSubmitJob,
  getUserActiveJobCount,
  cancelUserJob,
  getQueueStats,
  cleanupCompletedJob,
};
