import fs from 'fs/promises';
import path from 'path';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('UserMediaService');

/**
 * In-memory storage for user media collections
 * Structure: { oderId: { media: [], lastUpdate: Date, aspectRatio: '9:16' } }
 */
const userMediaCollections = new Map();

// Auto-expire collections after 30 minutes of inactivity
const COLLECTION_EXPIRE_MINUTES = 30;

/**
 * Initialize or get user's media collection
 */
export const initUserCollection = (userId) => {
  if (!userMediaCollections.has(userId)) {
    userMediaCollections.set(userId, {
      media: [],
      lastUpdate: Date.now(),
      aspectRatio: '9:16', // Default portrait
      language: 'en',
    });
  }
  return userMediaCollections.get(userId);
};

/**
 * Add media to user's collection
 * @param {string} userId - User ID
 * @param {object} mediaInfo - { type: 'image'|'video', path: string, filename: string, duration?: number }
 */
export const addMediaToCollection = (userId, mediaInfo) => {
  const collection = initUserCollection(userId);
  collection.media.push({
    ...mediaInfo,
    addedAt: Date.now(),
    order: collection.media.length + 1,
  });
  collection.lastUpdate = Date.now();
  
  logger.info('Media added to collection', { 
    userId, 
    type: mediaInfo.type, 
    totalMedia: collection.media.length 
  });
  
  return collection.media.length;
};

/**
 * Get user's media collection
 */
export const getUserCollection = (userId) => {
  return userMediaCollections.get(userId) || null;
};

/**
 * Get media count for user
 */
export const getMediaCount = (userId) => {
  const collection = userMediaCollections.get(userId);
  return collection ? collection.media.length : 0;
};

/**
 * Set collection aspect ratio
 */
export const setCollectionAspectRatio = (userId, aspectRatio) => {
  const collection = initUserCollection(userId);
  collection.aspectRatio = aspectRatio;
  collection.lastUpdate = Date.now();
};

/**
 * Set collection language
 */
export const setCollectionLanguage = (userId, language) => {
  const collection = initUserCollection(userId);
  collection.language = language;
  collection.lastUpdate = Date.now();
};

/**
 * Clear user's media collection
 */
export const clearUserCollection = async (userId) => {
  const collection = userMediaCollections.get(userId);
  
  if (collection) {
    // Delete temp files
    for (const media of collection.media) {
      try {
        await fs.unlink(media.path);
      } catch (e) {
        // File may not exist
      }
    }
    
    userMediaCollections.delete(userId);
    logger.info('User collection cleared', { userId });
  }
};

/**
 * Finalize collection and return media paths in order
 */
export const finalizeCollection = (userId) => {
  const collection = userMediaCollections.get(userId);
  
  if (!collection || collection.media.length === 0) {
    return null;
  }
  
  // Sort by order added
  const sortedMedia = collection.media.sort((a, b) => a.order - b.order);
  
  return {
    media: sortedMedia,
    aspectRatio: collection.aspectRatio,
    language: collection.language,
    count: sortedMedia.length,
  };
};

/**
 * Check if user has active collection
 */
export const hasActiveCollection = (userId) => {
  const collection = userMediaCollections.get(userId);
  return collection && collection.media.length > 0;
};

/**
 * Cleanup expired collections
 */
export const cleanupExpiredCollections = async () => {
  const now = Date.now();
  const expireMs = COLLECTION_EXPIRE_MINUTES * 60 * 1000;
  
  for (const [userId, collection] of userMediaCollections) {
    if (now - collection.lastUpdate > expireMs) {
      await clearUserCollection(userId);
      logger.info('Expired collection cleaned up', { userId });
    }
  }
};

// Run cleanup every 10 minutes
setInterval(cleanupExpiredCollections, 10 * 60 * 1000);

export default {
  initUserCollection,
  addMediaToCollection,
  getUserCollection,
  getMediaCount,
  setCollectionAspectRatio,
  setCollectionLanguage,
  clearUserCollection,
  finalizeCollection,
  hasActiveCollection,
};
