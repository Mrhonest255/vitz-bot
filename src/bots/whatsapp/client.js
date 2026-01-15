import makeWASocket, { 
  DisconnectReason, 
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  downloadMediaMessage,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import fs from 'fs/promises';
import path from 'path';
import qrcode from 'qrcode-terminal';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';
import { initBroadcastProcessor } from '../../services/admin/broadcastProcessor.js';

const logger = createModuleLogger('WhatsAppClient');

let sock = null;
let connectionState = 'disconnected';
let messageHandler = null;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 10;

/**
 * Get connection state
 */
export const getConnectionState = () => connectionState;

/**
 * Set message handler
 */
export const setMessageHandler = (handler) => {
  messageHandler = handler;
};

/**
 * Initialize WhatsApp connection
 */
export const initializeWhatsApp = async () => {
  const sessionPath = path.join(config.paths.sessions, 'whatsapp');
  
  // Ensure session directory exists
  await fs.mkdir(sessionPath, { recursive: true });
  
  // Load auth state
  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
  
  // Get latest version
  const { version, isLatest } = await fetchLatestBaileysVersion();
  logger.info('WhatsApp version', { version: version.join('.'), isLatest });
  
  // Create socket
  sock = makeWASocket({
    version,
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: 'silent' })),
    },
    printQRInTerminal: false,
    logger: pino({ level: 'silent' }),
    browser: ['VIF Video Bot', 'Chrome', '1.0.0'],
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
    keepAliveIntervalMs: 30000,
    emitOwnEvents: false,
    fireInitQueries: true,
    generateHighQualityLinkPreview: false,
    syncFullHistory: false,
    markOnlineOnConnect: true,
  });
  
  // Handle connection updates
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;
    
    if (qr) {
      connectionState = 'qr';
      logger.info('QR Code received. Scan with WhatsApp:');
      qrcode.generate(qr, { small: true });
    }
    
    if (connection === 'close') {
      connectionState = 'disconnected';
      const reason = new Boom(lastDisconnect?.error)?.output?.statusCode;
      
      logger.warn('Connection closed', { reason: DisconnectReason[reason] || reason });
      
      if (reason === DisconnectReason.loggedOut) {
        logger.info('Logged out. Clearing session...');
        await fs.rm(sessionPath, { recursive: true, force: true });
        reconnectAttempts = 0;
        // Don't auto-reconnect if logged out
        return;
      }
      
      // Reconnect for other reasons
      if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        reconnectAttempts++;
        const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 60000);
        logger.info(`Reconnecting in ${delay}ms... (attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);
        
        setTimeout(() => {
          initializeWhatsApp();
        }, delay);
      } else {
        logger.error('Max reconnection attempts reached');
      }
      
    } else if (connection === 'open') {
      connectionState = 'connected';
      reconnectAttempts = 0;
      logger.info('WhatsApp connected successfully!');
      
      // Get connection info
      const user = sock.user;
      logger.info('Connected as', { 
        id: user?.id,
        name: user?.name,
      });
      
      // Initialize broadcast processor for admin panel (with sendDocument for video support)
      initBroadcastProcessor(sendMessage, sendDocument);
    }
  });
  
  // Save credentials on update
  sock.ev.on('creds.update', saveCreds);
  
  // Handle incoming messages
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    
    for (const message of messages) {
      // Skip status messages
      if (message.key.remoteJid === 'status@broadcast') continue;
      
      // Skip messages from self
      if (message.key.fromMe) continue;
      
      // Check for text messages
      const text = message.message?.conversation 
        || message.message?.extendedTextMessage?.text
        || message.message?.imageMessage?.caption
        || message.message?.videoMessage?.caption
        || '';
      
      // Check for media (image or video)
      const hasImage = !!message.message?.imageMessage;
      const hasVideo = !!message.message?.videoMessage;
      const hasMedia = hasImage || hasVideo;
      
      // Log what we received
      if (text || hasMedia) {
        logger.info('Message received', {
          from: message.key.remoteJid,
          text: text.substring(0, 50),
          hasImage,
          hasVideo,
        });
      }
      
      // Call message handler with media info
      if (messageHandler && (text || hasMedia)) {
        try {
          await messageHandler(message, sock, { hasImage, hasVideo, hasMedia });
        } catch (error) {
          logger.error('Message handler error', { error: error.message });
        }
      }
    }
  });
  
  return sock;
};

/**
 * Send text message
 */
export const sendMessage = async (jid, text) => {
  if (!sock || connectionState !== 'connected') {
    throw new Error('WhatsApp not connected');
  }
  
  await sock.sendMessage(jid, { text });
  logger.debug('Message sent', { to: jid, text: text.substring(0, 50) });
};

/**
 * Send video message
 */
export const sendVideo = async (jid, videoPath, caption = '') => {
  if (!sock || connectionState !== 'connected') {
    throw new Error('WhatsApp not connected');
  }
  
  const videoBuffer = await fs.readFile(videoPath);
  
  await sock.sendMessage(jid, {
    video: videoBuffer,
    caption,
    mimetype: 'video/mp4',
  });
  
  logger.info('Video sent', { to: jid, size: videoBuffer.length });
};

/**
 * Send document (for large files)
 */
export const sendDocument = async (jid, filePath, filename, caption = '') => {
  if (!sock || connectionState !== 'connected') {
    throw new Error('WhatsApp not connected');
  }
  
  const fileBuffer = await fs.readFile(filePath);
  
  await sock.sendMessage(jid, {
    document: fileBuffer,
    mimetype: 'video/mp4',
    fileName: filename,
    caption,
  });
  
  logger.info('Document sent', { to: jid, filename, size: fileBuffer.length });
};

/**
 * Send typing indicator
 */
export const sendTyping = async (jid) => {
  if (!sock || connectionState !== 'connected') return;
  
  await sock.sendPresenceUpdate('composing', jid);
};

/**
 * Stop typing indicator
 */
export const stopTyping = async (jid) => {
  if (!sock || connectionState !== 'connected') return;
  
  await sock.sendPresenceUpdate('paused', jid);
};

/**
 * React to a message
 */
export const reactToMessage = async (message, emoji) => {
  if (!sock || connectionState !== 'connected') return;
  
  await sock.sendMessage(message.key.remoteJid, {
    react: {
      text: emoji,
      key: message.key,
    },
  });
};

/**
 * Get socket instance
 */
export const getSocket = () => sock;

/**
 * Download media from message
 * @param {object} message - WhatsApp message object
 * @param {string} savePath - Path to save the file
 * @returns {Promise<{path: string, type: string, mimetype: string}>}
 */
export const downloadMedia = async (message, savePath) => {
  if (!sock) {
    throw new Error('WhatsApp not connected');
  }
  
  try {
    const buffer = await downloadMediaMessage(
      message,
      'buffer',
      {},
      {
        logger: pino({ level: 'silent' }),
        reuploadRequest: sock.updateMediaMessage,
      }
    );
    
    // Determine media type
    const isImage = !!message.message?.imageMessage;
    const isVideo = !!message.message?.videoMessage;
    const mimetype = isImage 
      ? message.message.imageMessage.mimetype
      : message.message.videoMessage.mimetype;
    
    // Determine extension
    let ext = '.bin';
    if (mimetype.includes('jpeg') || mimetype.includes('jpg')) ext = '.jpg';
    else if (mimetype.includes('png')) ext = '.png';
    else if (mimetype.includes('webp')) ext = '.webp';
    else if (mimetype.includes('mp4')) ext = '.mp4';
    else if (mimetype.includes('mov')) ext = '.mov';
    else if (mimetype.includes('avi')) ext = '.avi';
    else if (mimetype.includes('webm')) ext = '.webm';
    
    const finalPath = savePath.endsWith(ext) ? savePath : savePath + ext;
    
    await fs.writeFile(finalPath, buffer);
    
    logger.info('Media downloaded', { 
      path: finalPath, 
      type: isImage ? 'image' : 'video',
      size: buffer.length 
    });
    
    return {
      path: finalPath,
      type: isImage ? 'image' : 'video',
      mimetype,
      size: buffer.length,
    };
  } catch (error) {
    logger.error('Failed to download media', { error: error.message });
    throw error;
  }
};

/**
 * Close connection
 */
export const closeConnection = async () => {
  if (sock) {
    sock.end();
    sock = null;
    connectionState = 'disconnected';
    logger.info('WhatsApp connection closed');
  }
};

export default {
  initializeWhatsApp,
  sendMessage,
  sendVideo,
  sendDocument,
  sendTyping,
  stopTyping,
  reactToMessage,
  getConnectionState,
  setMessageHandler,
  getSocket,
  downloadMedia,
  closeConnection,
};
