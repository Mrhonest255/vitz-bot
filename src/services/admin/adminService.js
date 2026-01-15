import fs from 'fs/promises';
import path from 'path';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('AdminService');

/**
 * VIF Bot Admin Service
 * Manage users, credits, payments, and system settings
 */

// Admin phone numbers (add your numbers here)
const ADMIN_NUMBERS = [
  '255719643214',  // Main admin
  // Add more admin numbers here
];

const USERS_FILE = path.join(config.paths.root, 'data', 'users.json');
const BANNED_FILE = path.join(config.paths.root, 'data', 'banned.json');
const SETTINGS_FILE = path.join(config.paths.root, 'data', 'settings.json');

/**
 * Check if user is admin
 */
export const isAdmin = (userId) => {
  // Clean userId (remove non-digits)
  const cleanId = userId.replace(/\D/g, '');
  return ADMIN_NUMBERS.some(admin => cleanId.includes(admin) || admin.includes(cleanId));
};

/**
 * Load JSON file safely
 */
const loadJsonFile = async (filePath, defaultValue = {}) => {
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const data = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(data);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return defaultValue;
    }
    logger.error('Failed to load file', { filePath, error: error.message });
    return defaultValue;
  }
};

/**
 * Save JSON file
 */
const saveJsonFile = async (filePath, data) => {
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(data, null, 2));
    return true;
  } catch (error) {
    logger.error('Failed to save file', { filePath, error: error.message });
    return false;
  }
};

/**
 * Get system statistics
 */
export const getSystemStats = async () => {
  const users = await loadJsonFile(USERS_FILE, {});
  const banned = await loadJsonFile(BANNED_FILE, {});
  
  const userList = Object.values(users);
  const totalUsers = userList.length;
  const activeToday = userList.filter(u => {
    const lastActive = new Date(u.updatedAt || u.createdAt);
    const today = new Date();
    return lastActive.toDateString() === today.toDateString();
  }).length;
  
  const totalCredits = userList.reduce((sum, u) => sum + (u.credits || 0), 0);
  const totalVideos = userList.reduce((sum, u) => sum + (u.totalVideosGenerated || 0), 0);
  const totalRevenue = userList.reduce((sum, u) => sum + (u.totalCreditsPurchased || 0), 0);
  const bannedUsers = Object.keys(banned).length;
  
  // Users with credits
  const usersWithCredits = userList.filter(u => u.credits > 0).length;
  
  // New users today
  const newToday = userList.filter(u => {
    const created = new Date(u.createdAt);
    const today = new Date();
    return created.toDateString() === today.toDateString();
  }).length;
  
  // Subscribers
  const subscribers = userList.filter(u => 
    u.subscription && u.subscriptionExpires && new Date(u.subscriptionExpires) > new Date()
  ).length;
  
  return {
    totalUsers,
    activeToday,
    newToday,
    totalCredits,
    totalVideos,
    totalRevenue,
    bannedUsers,
    usersWithCredits,
    subscribers,
  };
};

/**
 * Get all users (paginated)
 */
export const getAllUsers = async (page = 1, limit = 10) => {
  const users = await loadJsonFile(USERS_FILE, {});
  const userList = Object.values(users);
  
  // Sort by most recent
  userList.sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));
  
  const start = (page - 1) * limit;
  const end = start + limit;
  const paginatedUsers = userList.slice(start, end);
  
  return {
    users: paginatedUsers,
    total: userList.length,
    page,
    totalPages: Math.ceil(userList.length / limit),
  };
};

/**
 * Get user details
 */
export const getUserDetails = async (userId) => {
  const users = await loadJsonFile(USERS_FILE, {});
  const banned = await loadJsonFile(BANNED_FILE, {});
  
  // Try to find user by partial match
  let user = users[userId];
  if (!user) {
    // Search by partial ID
    const matchingKey = Object.keys(users).find(k => k.includes(userId) || userId.includes(k));
    if (matchingKey) {
      user = users[matchingKey];
    }
  }
  
  if (!user) {
    return null;
  }
  
  return {
    ...user,
    isBanned: !!banned[user.id],
    banReason: banned[user.id]?.reason,
  };
};

/**
 * Add credits to user
 */
export const adminAddCredits = async (userId, amount, reason = 'Admin added') => {
  const users = await loadJsonFile(USERS_FILE, {});
  
  // Find user
  let userKey = userId;
  if (!users[userId]) {
    const matchingKey = Object.keys(users).find(k => k.includes(userId) || userId.includes(k));
    if (matchingKey) {
      userKey = matchingKey;
    } else {
      return { success: false, error: 'User not found' };
    }
  }
  
  const oldCredits = users[userKey].credits || 0;
  users[userKey].credits = oldCredits + amount;
  users[userKey].updatedAt = new Date().toISOString();
  users[userKey].payments = users[userKey].payments || [];
  users[userKey].payments.push({
    type: 'admin_add',
    amount: amount,
    reason: reason,
    date: new Date().toISOString(),
  });
  
  await saveJsonFile(USERS_FILE, users);
  
  logger.info('Admin added credits', { userId: userKey, amount, reason });
  
  return {
    success: true,
    userId: userKey,
    oldCredits,
    newCredits: users[userKey].credits,
  };
};

/**
 * Remove credits from user
 */
export const adminRemoveCredits = async (userId, amount, reason = 'Admin removed') => {
  const users = await loadJsonFile(USERS_FILE, {});
  
  let userKey = userId;
  if (!users[userId]) {
    const matchingKey = Object.keys(users).find(k => k.includes(userId) || userId.includes(k));
    if (matchingKey) {
      userKey = matchingKey;
    } else {
      return { success: false, error: 'User not found' };
    }
  }
  
  const oldCredits = users[userKey].credits || 0;
  users[userKey].credits = Math.max(0, oldCredits - amount);
  users[userKey].updatedAt = new Date().toISOString();
  
  await saveJsonFile(USERS_FILE, users);
  
  logger.info('Admin removed credits', { userId: userKey, amount, reason });
  
  return {
    success: true,
    userId: userKey,
    oldCredits,
    newCredits: users[userKey].credits,
  };
};

/**
 * Set user credits to specific amount
 */
export const adminSetCredits = async (userId, amount) => {
  const users = await loadJsonFile(USERS_FILE, {});
  
  let userKey = userId;
  if (!users[userId]) {
    const matchingKey = Object.keys(users).find(k => k.includes(userId) || userId.includes(k));
    if (matchingKey) {
      userKey = matchingKey;
    } else {
      return { success: false, error: 'User not found' };
    }
  }
  
  const oldCredits = users[userKey].credits || 0;
  users[userKey].credits = amount;
  users[userKey].updatedAt = new Date().toISOString();
  
  await saveJsonFile(USERS_FILE, users);
  
  logger.info('Admin set credits', { userId: userKey, oldCredits, newCredits: amount });
  
  return {
    success: true,
    userId: userKey,
    oldCredits,
    newCredits: amount,
  };
};

/**
 * Ban user
 */
export const banUser = async (userId, reason = 'Banned by admin') => {
  const users = await loadJsonFile(USERS_FILE, {});
  const banned = await loadJsonFile(BANNED_FILE, {});
  
  let userKey = userId;
  if (!users[userId]) {
    const matchingKey = Object.keys(users).find(k => k.includes(userId) || userId.includes(k));
    if (matchingKey) {
      userKey = matchingKey;
    } else {
      return { success: false, error: 'User not found' };
    }
  }
  
  banned[userKey] = {
    reason,
    bannedAt: new Date().toISOString(),
  };
  
  await saveJsonFile(BANNED_FILE, banned);
  
  logger.info('User banned', { userId: userKey, reason });
  
  return { success: true, userId: userKey };
};

/**
 * Unban user
 */
export const unbanUser = async (userId) => {
  const banned = await loadJsonFile(BANNED_FILE, {});
  
  let userKey = userId;
  if (!banned[userId]) {
    const matchingKey = Object.keys(banned).find(k => k.includes(userId) || userId.includes(k));
    if (matchingKey) {
      userKey = matchingKey;
    } else {
      return { success: false, error: 'User not banned' };
    }
  }
  
  delete banned[userKey];
  await saveJsonFile(BANNED_FILE, banned);
  
  logger.info('User unbanned', { userId: userKey });
  
  return { success: true, userId: userKey };
};

/**
 * Check if user is banned
 */
export const isUserBanned = async (userId) => {
  const banned = await loadJsonFile(BANNED_FILE, {});
  
  if (banned[userId]) {
    return { banned: true, reason: banned[userId].reason };
  }
  
  // Check partial match
  const matchingKey = Object.keys(banned).find(k => k.includes(userId) || userId.includes(k));
  if (matchingKey) {
    return { banned: true, reason: banned[matchingKey].reason };
  }
  
  return { banned: false };
};

/**
 * Get recent payments
 */
export const getRecentPayments = async (limit = 10) => {
  const users = await loadJsonFile(USERS_FILE, {});
  
  const allPayments = [];
  for (const [userId, user] of Object.entries(users)) {
    if (user.payments && Array.isArray(user.payments)) {
      for (const payment of user.payments) {
        allPayments.push({
          userId,
          ...payment,
        });
      }
    }
  }
  
  // Sort by date (newest first)
  allPayments.sort((a, b) => new Date(b.date) - new Date(a.date));
  
  return allPayments.slice(0, limit);
};

/**
 * Get top users by credits
 */
export const getTopUsers = async (limit = 10) => {
  const users = await loadJsonFile(USERS_FILE, {});
  const userList = Object.values(users);
  
  // Sort by credits
  userList.sort((a, b) => (b.credits || 0) - (a.credits || 0));
  
  return userList.slice(0, limit);
};

/**
 * Get top users by videos generated
 */
export const getTopVideoUsers = async (limit = 10) => {
  const users = await loadJsonFile(USERS_FILE, {});
  const userList = Object.values(users);
  
  // Sort by videos generated
  userList.sort((a, b) => (b.totalVideosGenerated || 0) - (a.totalVideosGenerated || 0));
  
  return userList.slice(0, limit);
};

/**
 * Search users
 */
export const searchUsers = async (query) => {
  const users = await loadJsonFile(USERS_FILE, {});
  const userList = Object.values(users);
  
  const results = userList.filter(u => 
    u.id.includes(query) || 
    (u.name && u.name.toLowerCase().includes(query.toLowerCase()))
  );
  
  return results.slice(0, 20);
};

/**
 * Delete user (soft delete - just remove from active)
 */
export const deleteUser = async (userId) => {
  const users = await loadJsonFile(USERS_FILE, {});
  
  let userKey = userId;
  if (!users[userId]) {
    const matchingKey = Object.keys(users).find(k => k.includes(userId) || userId.includes(k));
    if (matchingKey) {
      userKey = matchingKey;
    } else {
      return { success: false, error: 'User not found' };
    }
  }
  
  // Archive user data
  const deletedUsers = await loadJsonFile(path.join(config.paths.root, 'data', 'deleted_users.json'), {});
  deletedUsers[userKey] = {
    ...users[userKey],
    deletedAt: new Date().toISOString(),
  };
  await saveJsonFile(path.join(config.paths.root, 'data', 'deleted_users.json'), deletedUsers);
  
  // Remove from active users
  delete users[userKey];
  await saveJsonFile(USERS_FILE, users);
  
  logger.info('User deleted', { userId: userKey });
  
  return { success: true, userId: userKey };
};

/**
 * Reset user (clear videos count, keep credits)
 */
export const resetUser = async (userId) => {
  const users = await loadJsonFile(USERS_FILE, {});
  
  let userKey = userId;
  if (!users[userId]) {
    const matchingKey = Object.keys(users).find(k => k.includes(userId) || userId.includes(k));
    if (matchingKey) {
      userKey = matchingKey;
    } else {
      return { success: false, error: 'User not found' };
    }
  }
  
  users[userKey].totalVideosGenerated = 0;
  users[userKey].totalCreditsSpent = 0;
  users[userKey].freeTrialUsed = false;
  users[userKey].updatedAt = new Date().toISOString();
  
  await saveJsonFile(USERS_FILE, users);
  
  logger.info('User reset', { userId: userKey });
  
  return { success: true, userId: userKey };
};

/**
 * Get all user IDs for broadcast
 */
export const getAllUserIds = async () => {
  const users = await loadJsonFile(USERS_FILE, {});
  return Object.keys(users);
};

/**
 * Format stats message
 */
export const formatStatsMessage = (stats) => {
  return `📊 *VIF ADMIN DASHBOARD*

━━━━━━━━━━━━━━━━━━
👥 *USERS*
━━━━━━━━━━━━━━━━━━
• Total Users: *${stats.totalUsers}*
• Active Today: *${stats.activeToday}*
• New Today: *${stats.newToday}*
• With Credits: *${stats.usersWithCredits}*
• Subscribers: *${stats.subscribers}*
• Banned: *${stats.bannedUsers}*

━━━━━━━━━━━━━━━━━━
🎬 *ACTIVITY*
━━━━━━━━━━━━━━━━━━
• Total Videos: *${stats.totalVideos}*
• Total Credits: *${stats.totalCredits}*
• Revenue (credits): *${stats.totalRevenue}*

━━━━━━━━━━━━━━━━━━
📅 ${new Date().toLocaleString()}`;
};

/**
 * Format user details message
 */
export const formatUserMessage = (user) => {
  if (!user) {
    return '❌ User not found';
  }
  
  const status = user.isBanned ? '🔴 BANNED' : '🟢 Active';
  const subscription = user.subscription ? `✅ ${user.subscription}` : '❌ None';
  
  return `👤 *USER DETAILS*

━━━━━━━━━━━━━━━━━━
📱 *ID:* ${user.id}
📊 *Status:* ${status}
${user.isBanned ? `🚫 *Reason:* ${user.banReason}\n` : ''}
━━━━━━━━━━━━━━━━━━
💳 *CREDITS*
━━━━━━━━━━━━━━━━━━
• Balance: *${user.credits || 0}*
• Spent: *${user.totalCreditsSpent || 0}*
• Purchased: *${user.totalCreditsPurchased || 0}*

━━━━━━━━━━━━━━━━━━
🎬 *ACTIVITY*
━━━━━━━━━━━━━━━━━━
• Videos: *${user.totalVideosGenerated || 0}*
• Free Trial: *${user.freeTrialUsed ? 'Used' : 'Available'}*
• Subscription: ${subscription}

━━━━━━━━━━━━━━━━━━
📅 *DATES*
━━━━━━━━━━━━━━━━━━
• Joined: ${new Date(user.createdAt).toLocaleDateString()}
• Last Active: ${new Date(user.updatedAt || user.createdAt).toLocaleDateString()}

━━━━━━━━━━━━━━━━━━
*ADMIN ACTIONS:*
• /admin addcredits ${user.id} <amount>
• /admin setcredits ${user.id} <amount>
• /admin ban ${user.id} <reason>
• /admin reset ${user.id}
• /admin delete ${user.id}`;
};

/**
 * Get admin help message
 */
export const getAdminHelpMessage = () => {
  return `🔐 *ADMIN COMMANDS*

━━━━━━━━━━━━━━━━━━
📊 *DASHBOARD*
━━━━━━━━━━━━━━━━━━
• /admin stats - System overview
• /admin users [page] - List users
• /admin top - Top users by credits
• /admin topvideos - Top by videos
• /admin payments - Recent payments
• /admin search <query> - Search users

━━━━━━━━━━━━━━━━━━
👤 *USER MANAGEMENT*
━━━━━━━━━━━━━━━━━━
• /admin user <id> - User details
• /admin addcredits <id> <amount> - Add credits
• /admin removecredits <id> <amount> - Remove
• /admin setcredits <id> <amount> - Set exact
• /admin reset <id> - Reset user stats
• /admin delete <id> - Delete user

━━━━━━━━━━━━━━━━━━
🚫 *MODERATION*
━━━━━━━━━━━━━━━━━━
• /admin ban <id> <reason> - Ban user
• /admin unban <id> - Unban user
• /admin banned - List banned users

━━━━━━━━━━━━━━━━━━
📢 *BROADCAST*
━━━━━━━━━━━━━━━━━━
• /admin broadcast <message> - Send to all
• /admin dm <id> <message> - Send to user

━━━━━━━━━━━━━━━━━━
⚙️ *SYSTEM*
━━━━━━━━━━━━━━━━━━
• /admin logs - View recent logs
• /admin restart - Restart bot (PM2)`;
};

export default {
  isAdmin,
  getSystemStats,
  getAllUsers,
  getUserDetails,
  adminAddCredits,
  adminRemoveCredits,
  adminSetCredits,
  banUser,
  unbanUser,
  isUserBanned,
  getRecentPayments,
  getTopUsers,
  getTopVideoUsers,
  searchUsers,
  deleteUser,
  resetUser,
  getAllUserIds,
  formatStatsMessage,
  formatUserMessage,
  getAdminHelpMessage,
};
