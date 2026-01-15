/**
 * Broadcast Queue Processor
 * Processes broadcast/DM messages queued by admin panel
 */

import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('BroadcastProcessor');

const DATA_DIR = path.join(config.paths.root, 'data');
const BROADCAST_QUEUE_FILE = path.join(DATA_DIR, 'broadcast_queue.json');

let sendMessageFn = null;
let sendDocumentFn = null;
let isProcessing = false;

/**
 * Initialize the broadcast processor with sendMessage and sendDocument functions
 */
export const initBroadcastProcessor = (sendMessage, sendDocument = null) => {
  sendMessageFn = sendMessage;
  sendDocumentFn = sendDocument;
  logger.info('Broadcast processor initialized', { hasDocumentFn: !!sendDocument });
  
  // Start processing loop
  setInterval(processQueue, 5000); // Check every 5 seconds
};

/**
 * Read queue file
 */
const readQueue = async () => {
  try {
    const data = await fs.readFile(BROADCAST_QUEUE_FILE, 'utf-8');
    return JSON.parse(data);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { tasks: [] };
    }
    logger.error('Failed to read queue', { error: error.message });
    return { tasks: [] };
  }
};

/**
 * Write queue file
 */
const writeQueue = async (queue) => {
  try {
    await fs.mkdir(path.dirname(BROADCAST_QUEUE_FILE), { recursive: true });
    await fs.writeFile(BROADCAST_QUEUE_FILE, JSON.stringify(queue, null, 2));
  } catch (error) {
    logger.error('Failed to write queue', { error: error.message });
  }
};

/**
 * Process pending tasks in the queue
 */
const processQueue = async () => {
  if (!sendMessageFn || isProcessing) return;
  
  isProcessing = true;
  
  try {
    const queue = await readQueue();
    const pendingTasks = queue.tasks.filter(t => t.status === 'pending');
    
    if (pendingTasks.length === 0) {
      isProcessing = false;
      return;
    }
    
    logger.info(`Processing ${pendingTasks.length} pending broadcast tasks`);
    
    for (const task of pendingTasks) {
      try {
        let sent = 0;
        let failed = 0;
        
        for (const userId of task.recipients) {
          try {
            const jid = userId.includes('@') ? userId : `${userId}@s.whatsapp.net`;
            
            // Handle video tasks
            if (task.type === 'video' && task.videoPath && sendDocumentFn) {
              try {
                // Check if file exists
                const videoBuffer = fsSync.readFileSync(task.videoPath);
                const fileName = path.basename(task.videoPath);
                const fileSize = (videoBuffer.length / 1024 / 1024).toFixed(2);
                
                logger.info(`Sending video to ${userId}`, { fileName, fileSize: `${fileSize}MB` });
                
                await sendDocumentFn(jid, task.videoPath, 
                  `vif_video_${Date.now()}.mp4`,
                  task.caption || `✅ *Video yako ipo hapa!*\n\n📦 Size: ${fileSize}MB`
                );
                sent++;
              } catch (videoError) {
                logger.error('Failed to send video', { userId, error: videoError.message });
                failed++;
              }
            } else {
              // Regular message
              await sendMessageFn(jid, task.message);
              sent++;
            }
            
            // Delay to avoid rate limiting
            await new Promise(r => setTimeout(r, 500));
          } catch (error) {
            failed++;
            logger.warn('Failed to send to user', { userId, error: error.message });
          }
        }
        
        // Update task status
        task.status = 'completed';
        task.completedAt = new Date().toISOString();
        task.sent = sent;
        task.failed = failed;
        
        logger.info(`Broadcast task completed`, { 
          taskId: task.id, 
          type: task.type,
          sent, 
          failed 
        });
        
      } catch (error) {
        task.status = 'failed';
        task.error = error.message;
        logger.error('Broadcast task failed', { taskId: task.id, error: error.message });
      }
    }
    
    // Save updated queue
    await writeQueue(queue);
    
    // Clean up old completed tasks (keep last 50)
    const completedTasks = queue.tasks.filter(t => t.status === 'completed' || t.status === 'failed');
    if (completedTasks.length > 50) {
      queue.tasks = queue.tasks.filter(t => t.status === 'pending')
        .concat(completedTasks.slice(-50));
      await writeQueue(queue);
    }
    
  } catch (error) {
    logger.error('Queue processing error', { error: error.message });
  }
  
  isProcessing = false;
};

export default {
  initBroadcastProcessor,
};
