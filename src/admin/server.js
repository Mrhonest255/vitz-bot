/**
 * VIF Bot - Web Admin Panel Server
 * Port: 3002
 */

import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs/promises';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import { createModuleLogger } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const logger = createModuleLogger('admin-panel');

const app = express();
const PORT = process.env.ADMIN_PORT || 3002;
const JWT_SECRET = process.env.JWT_SECRET || 'vif-admin-secret-key-change-in-production';
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Zenji@255';

// Data paths
const DATA_DIR = path.join(__dirname, '../../data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const BANNED_FILE = path.join(DATA_DIR, 'banned.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const ADMIN_FILE = path.join(DATA_DIR, 'admin_users.json');

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

// ========================================
// Helper Functions
// ========================================

async function readJsonFile(filePath, defaultValue = {}) {
  try {
    const data = await fs.readFile(filePath, 'utf8');
    return JSON.parse(data);
  } catch {
    return defaultValue;
  }
}

async function writeJsonFile(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2));
}

async function getAdminUsers() {
  const admins = await readJsonFile(ADMIN_FILE, {
    users: [
      {
        username: 'admin',
        password: '$2a$10$8K1p/a0dR1xqM8K3hQHYwOQKxH8X5fz5X5X5X5X5X5X5X5X5X5', // admin123
        role: 'superadmin',
        createdAt: new Date().toISOString()
      }
    ]
  });
  return admins;
}

// ========================================
// Simple session store
// ========================================
const sessions = new Map();

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

// ========================================
// Auth Middleware
// ========================================

function authMiddleware(req, res, next) {
  const token = req.cookies?.admin_token || req.headers['authorization']?.replace('Bearer ', '');
  
  if (!token || !sessions.has(token)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  
  req.admin = sessions.get(token);
  next();
}

// ========================================
// Auth Routes
// ========================================

app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    
    // Simple auth with env variables
    if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
      const token = generateToken();
      
      sessions.set(token, { username, role: 'superadmin', loginAt: new Date() });
      
      res.cookie('admin_token', token, {
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000 // 24 hours
      });
      
      logger.info('Admin login successful', { username });
      return res.json({ success: true, token, username });
    }
    
    return res.status(401).json({ error: 'Invalid credentials' });
  } catch (error) {
    logger.error('Login error', { error: error.message });
    res.status(500).json({ error: 'Login failed' });
  }
});

app.post('/api/logout', (req, res) => {
  const token = req.cookies?.admin_token;
  if (token) {
    sessions.delete(token);
  }
  res.clearCookie('admin_token');
  res.json({ success: true });
});

app.get('/api/me', authMiddleware, (req, res) => {
  res.json({ username: req.admin.username, role: req.admin.role });
});

app.post('/api/change-password', authMiddleware, async (req, res) => {
  // Password change disabled - use environment variables
  return res.status(400).json({ 
    error: 'Password change disabled. Update ADMIN_PASSWORD in .env file on server.' 
  });
});

// ========================================
// Dashboard Stats
// ========================================

app.get('/api/stats', authMiddleware, async (req, res) => {
  try {
    const users = await readJsonFile(USERS_FILE, {});
    const banned = await readJsonFile(BANNED_FILE, {});
    
    const userList = Object.values(users);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const thisWeek = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
    const thisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    
    // Calculate stats
    const totalUsers = userList.length;
    const totalCredits = userList.reduce((sum, u) => sum + (u.credits || 0), 0);
    const totalVideos = userList.reduce((sum, u) => sum + (u.videosCreated || 0), 0);
    const totalRevenue = userList.reduce((sum, u) => sum + (u.totalSpent || 0), 0);
    const bannedCount = Object.keys(banned).length;
    
    // Active users (used bot in last 7 days)
    const activeUsers = userList.filter(u => {
      if (!u.lastActive) return false;
      return new Date(u.lastActive) >= thisWeek;
    }).length;
    
    // New users today
    const newUsersToday = userList.filter(u => {
      if (!u.createdAt) return false;
      return new Date(u.createdAt) >= today;
    }).length;
    
    // Videos today
    const videosToday = userList.reduce((sum, u) => {
      if (!u.dailyStats || !u.dailyStats[today.toISOString().split('T')[0]]) return sum;
      return sum + (u.dailyStats[today.toISOString().split('T')[0]].videos || 0);
    }, 0);
    
    // Payment stats
    const payments = userList.flatMap(u => u.payments || []);
    const revenueToday = payments
      .filter(p => new Date(p.date) >= today)
      .reduce((sum, p) => sum + (p.amount || 0), 0);
    const revenueThisMonth = payments
      .filter(p => new Date(p.date) >= thisMonth)
      .reduce((sum, p) => sum + (p.amount || 0), 0);
    
    // Top users by credits
    const topByCredits = userList
      .sort((a, b) => (b.credits || 0) - (a.credits || 0))
      .slice(0, 5)
      .map(u => ({ id: u.id, credits: u.credits || 0 }));
    
    // Top users by videos
    const topByVideos = userList
      .sort((a, b) => (b.videosCreated || 0) - (a.videosCreated || 0))
      .slice(0, 5)
      .map(u => ({ id: u.id, videos: u.videosCreated || 0 }));
    
    res.json({
      overview: {
        totalUsers,
        activeUsers,
        newUsersToday,
        bannedCount,
        totalCredits,
        totalVideos,
        videosToday,
        totalRevenue,
        revenueToday,
        revenueThisMonth
      },
      topByCredits,
      topByVideos,
      lastUpdated: new Date().toISOString()
    });
  } catch (error) {
    logger.error('Stats error', { error: error.message });
    res.status(500).json({ error: 'Failed to get stats' });
  }
});

// ========================================
// Users Management
// ========================================

app.get('/api/users', authMiddleware, async (req, res) => {
  try {
    const { page = 1, limit = 20, search = '', sort = 'createdAt', order = 'desc' } = req.query;
    
    const users = await readJsonFile(USERS_FILE, {});
    let userList = Object.entries(users).map(([id, data]) => ({ id, ...data }));
    
    // Search
    if (search) {
      const searchLower = search.toLowerCase();
      userList = userList.filter(u => 
        u.id.includes(searchLower) || 
        (u.name && u.name.toLowerCase().includes(searchLower))
      );
    }
    
    // Sort
    userList.sort((a, b) => {
      let aVal = a[sort] || 0;
      let bVal = b[sort] || 0;
      if (typeof aVal === 'string') aVal = aVal.toLowerCase();
      if (typeof bVal === 'string') bVal = bVal.toLowerCase();
      if (order === 'desc') return bVal > aVal ? 1 : -1;
      return aVal > bVal ? 1 : -1;
    });
    
    // Paginate
    const total = userList.length;
    const totalPages = Math.ceil(total / limit);
    const offset = (page - 1) * limit;
    const paginatedUsers = userList.slice(offset, offset + parseInt(limit));
    
    res.json({
      users: paginatedUsers,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages
      }
    });
  } catch (error) {
    logger.error('Users list error', { error: error.message });
    res.status(500).json({ error: 'Failed to get users' });
  }
});

app.get('/api/users/:id', authMiddleware, async (req, res) => {
  try {
    const users = await readJsonFile(USERS_FILE, {});
    const banned = await readJsonFile(BANNED_FILE, {});
    
    const user = users[req.params.id];
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    res.json({
      ...user,
      id: req.params.id,
      isBanned: !!banned[req.params.id],
      banReason: banned[req.params.id]?.reason
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to get user' });
  }
});

app.put('/api/users/:id', authMiddleware, async (req, res) => {
  try {
    const users = await readJsonFile(USERS_FILE, {});
    const { credits, name } = req.body;
    
    if (!users[req.params.id]) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    if (credits !== undefined) {
      users[req.params.id].credits = parseInt(credits);
    }
    if (name !== undefined) {
      users[req.params.id].name = name;
    }
    
    users[req.params.id].updatedAt = new Date().toISOString();
    await writeJsonFile(USERS_FILE, users);
    
    res.json({ success: true, user: users[req.params.id] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update user' });
  }
});

app.post('/api/users/:id/add-credits', authMiddleware, async (req, res) => {
  try {
    const users = await readJsonFile(USERS_FILE, {});
    const { amount, reason } = req.body;
    
    if (!users[req.params.id]) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    const prevCredits = users[req.params.id].credits || 0;
    users[req.params.id].credits = prevCredits + parseInt(amount);
    
    // Log the action
    if (!users[req.params.id].adminActions) {
      users[req.params.id].adminActions = [];
    }
    users[req.params.id].adminActions.push({
      action: 'add_credits',
      amount: parseInt(amount),
      reason,
      admin: req.admin.username,
      date: new Date().toISOString()
    });
    
    await writeJsonFile(USERS_FILE, users);
    
    res.json({ 
      success: true, 
      previousCredits: prevCredits,
      newCredits: users[req.params.id].credits 
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to add credits' });
  }
});

app.delete('/api/users/:id', authMiddleware, async (req, res) => {
  try {
    const users = await readJsonFile(USERS_FILE, {});
    
    if (!users[req.params.id]) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    // Archive user data
    const deletedUsers = await readJsonFile(path.join(DATA_DIR, 'deleted_users.json'), {});
    deletedUsers[req.params.id] = {
      ...users[req.params.id],
      deletedAt: new Date().toISOString(),
      deletedBy: req.admin.username
    };
    await writeJsonFile(path.join(DATA_DIR, 'deleted_users.json'), deletedUsers);
    
    // Delete user
    delete users[req.params.id];
    await writeJsonFile(USERS_FILE, users);
    
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete user' });
  }
});

// ========================================
// Ban Management
// ========================================

app.get('/api/banned', authMiddleware, async (req, res) => {
  try {
    const banned = await readJsonFile(BANNED_FILE, {});
    const bannedList = Object.entries(banned).map(([id, data]) => ({ id, ...data }));
    res.json({ banned: bannedList });
  } catch (error) {
    res.status(500).json({ error: 'Failed to get banned users' });
  }
});

app.post('/api/users/:id/ban', authMiddleware, async (req, res) => {
  try {
    const { reason } = req.body;
    const banned = await readJsonFile(BANNED_FILE, {});
    
    banned[req.params.id] = {
      reason: reason || 'No reason provided',
      bannedAt: new Date().toISOString(),
      bannedBy: req.admin.username
    };
    
    await writeJsonFile(BANNED_FILE, banned);
    
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to ban user' });
  }
});

app.post('/api/users/:id/unban', authMiddleware, async (req, res) => {
  try {
    const banned = await readJsonFile(BANNED_FILE, {});
    delete banned[req.params.id];
    await writeJsonFile(BANNED_FILE, banned);
    
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to unban user' });
  }
});

// ========================================
// Payments
// ========================================

app.get('/api/payments', authMiddleware, async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const users = await readJsonFile(USERS_FILE, {});
    
    // Collect all payments
    let allPayments = [];
    for (const [userId, user] of Object.entries(users)) {
      if (user.payments && Array.isArray(user.payments)) {
        for (const payment of user.payments) {
          allPayments.push({
            ...payment,
            userId
          });
        }
      }
    }
    
    // Sort by date descending
    allPayments.sort((a, b) => new Date(b.date) - new Date(a.date));
    
    // Paginate
    const total = allPayments.length;
    const totalPages = Math.ceil(total / limit);
    const offset = (page - 1) * limit;
    const paginatedPayments = allPayments.slice(offset, offset + parseInt(limit));
    
    res.json({
      payments: paginatedPayments,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        totalPages
      }
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to get payments' });
  }
});

// ========================================
// Broadcast Messages (via message queue file)
// ========================================

const BROADCAST_QUEUE_FILE = path.join(DATA_DIR, 'broadcast_queue.json');

app.post('/api/broadcast', authMiddleware, async (req, res) => {
  try {
    const { message } = req.body;
    
    if (!message) {
      return res.status(400).json({ error: 'Message is required' });
    }
    
    const users = await readJsonFile(USERS_FILE, {});
    const userIds = Object.keys(users);
    
    if (userIds.length === 0) {
      return res.json({ success: true, sent: 0, failed: 0, total: 0, message: 'No users to send to' });
    }
    
    // Queue broadcast for the bot process to handle
    const broadcastTask = {
      id: crypto.randomBytes(8).toString('hex'),
      type: 'broadcast',
      message: `📢 *Admin Broadcast*\n\n${message}`,
      recipients: userIds,
      createdAt: new Date().toISOString(),
      status: 'pending'
    };
    
    // Read existing queue and add new task
    const queue = await readJsonFile(BROADCAST_QUEUE_FILE, { tasks: [] });
    queue.tasks.push(broadcastTask);
    await writeJsonFile(BROADCAST_QUEUE_FILE, queue);
    
    logger.info('Broadcast queued', { taskId: broadcastTask.id, recipients: userIds.length });
    
    res.json({ 
      success: true, 
      queued: true,
      taskId: broadcastTask.id,
      total: userIds.length,
      message: `Broadcast queued for ${userIds.length} users. Bot will process it shortly.`
    });
  } catch (error) {
    logger.error('Broadcast queue failed', { error: error.message });
    res.status(500).json({ error: 'Broadcast failed: ' + error.message });
  }
});

app.post('/api/dm/:id', authMiddleware, async (req, res) => {
  try {
    const { message } = req.body;
    const userId = req.params.id;
    
    if (!message) {
      return res.status(400).json({ error: 'Message is required' });
    }
    
    // Queue DM for the bot process to handle
    const dmTask = {
      id: crypto.randomBytes(8).toString('hex'),
      type: 'dm',
      message: `📩 *Message from Admin*\n\n${message}`,
      recipients: [userId],
      createdAt: new Date().toISOString(),
      status: 'pending'
    };
    
    const queue = await readJsonFile(BROADCAST_QUEUE_FILE, { tasks: [] });
    queue.tasks.push(dmTask);
    await writeJsonFile(BROADCAST_QUEUE_FILE, queue);
    
    logger.info('DM queued', { taskId: dmTask.id, userId });
    
    res.json({ 
      success: true, 
      queued: true,
      taskId: dmTask.id,
      message: `Message queued for user ${userId}`
    });
  } catch (error) {
    logger.error('DM queue failed', { error: error.message });
    res.status(500).json({ error: 'Failed to send message: ' + error.message });
  }
});

// ========================================
// Send Video File to User
// ========================================

app.post('/api/send-video/:id', authMiddleware, async (req, res) => {
  try {
    const { videoPath, caption } = req.body;
    const userId = req.params.id;
    
    if (!videoPath) {
      return res.status(400).json({ error: 'videoPath is required' });
    }
    
    // Check if video exists
    try {
      await fs.access(videoPath);
    } catch {
      return res.status(400).json({ error: 'Video file not found: ' + videoPath });
    }
    
    // Queue video send for the bot process to handle
    const videoTask = {
      id: crypto.randomBytes(8).toString('hex'),
      type: 'video',
      videoPath: videoPath,
      caption: caption || '✅ *Video yako ipo hapa!*\n\n_Sent by admin_',
      recipients: [userId],
      createdAt: new Date().toISOString(),
      status: 'pending'
    };
    
    const queue = await readJsonFile(BROADCAST_QUEUE_FILE, { tasks: [] });
    queue.tasks.push(videoTask);
    await writeJsonFile(BROADCAST_QUEUE_FILE, queue);
    
    logger.info('Video send queued', { taskId: videoTask.id, userId, videoPath });
    
    res.json({ 
      success: true, 
      queued: true,
      taskId: videoTask.id,
      message: `Video queued for user ${userId}`
    });
  } catch (error) {
    logger.error('Video send queue failed', { error: error.message });
    res.status(500).json({ error: 'Failed to queue video: ' + error.message });
  }
});

// ========================================
// Settings
// ========================================

app.get('/api/settings', authMiddleware, async (req, res) => {
  try {
    const settings = await readJsonFile(SETTINGS_FILE, {
      maintenanceMode: false,
      welcomeMessage: true,
      maxCreditsPerDay: 100,
      freeCreditsForNewUsers: 3
    });
    res.json(settings);
  } catch (error) {
    res.status(500).json({ error: 'Failed to get settings' });
  }
});

app.put('/api/settings', authMiddleware, async (req, res) => {
  try {
    const settings = await readJsonFile(SETTINGS_FILE, {});
    const newSettings = { ...settings, ...req.body, updatedAt: new Date().toISOString() };
    await writeJsonFile(SETTINGS_FILE, newSettings);
    res.json({ success: true, settings: newSettings });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// ========================================
// Serve Frontend
// ========================================

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ========================================
// Start Server
// ========================================

app.listen(PORT, '0.0.0.0', () => {
  logger.info(`Admin panel running on http://0.0.0.0:${PORT}`);
  console.log(`\n🔐 Admin Panel: http://localhost:${PORT}`);
  console.log(`   Default login: admin / admin123\n`);
});

export default app;
