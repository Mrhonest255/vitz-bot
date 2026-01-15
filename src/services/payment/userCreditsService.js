import fs from 'fs/promises';
import path from 'path';
import config from '../../config/index.js';
import { createModuleLogger } from '../../utils/logger.js';
import { getVideoCost, PRICING_PLANS } from '../payment/zenoPayService.js';

const logger = createModuleLogger('UserCredits');

/**
 * User Credits & Subscription Management
 * Stores user data in JSON file (can be upgraded to database later)
 */

const USERS_FILE = path.join(config.paths.root, 'data', 'users.json');

// In-memory cache
let usersCache = null;

/**
 * Load users from file
 */
const loadUsers = async () => {
  if (usersCache) return usersCache;
  
  try {
    await fs.mkdir(path.dirname(USERS_FILE), { recursive: true });
    const data = await fs.readFile(USERS_FILE, 'utf-8');
    usersCache = JSON.parse(data);
    return usersCache;
  } catch (error) {
    if (error.code === 'ENOENT') {
      usersCache = {};
      return usersCache;
    }
    logger.error('Failed to load users file', { error: error.message });
    usersCache = {};
    return usersCache;
  }
};

/**
 * Save users to file
 */
const saveUsers = async (users) => {
  try {
    await fs.mkdir(path.dirname(USERS_FILE), { recursive: true });
    await fs.writeFile(USERS_FILE, JSON.stringify(users, null, 2));
    usersCache = users;
    return true;
  } catch (error) {
    logger.error('Failed to save users file', { error: error.message });
    return false;
  }
};

/**
 * Get or create user
 */
export const getUser = async (userId) => {
  const users = await loadUsers();
  
  if (!users[userId]) {
    // New user - give 1 free video credit
    users[userId] = {
      id: userId,
      credits: 1,                    // FREE: 1 video credit for trial
      freeTrialUsed: false,
      totalVideosGenerated: 0,
      totalCreditsSpent: 0,
      totalCreditsPurchased: 0,
      subscription: null,
      subscriptionExpires: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      payments: [],
    };
    await saveUsers(users);
    logger.info('New user created with free trial', { userId });
  }
  
  return users[userId];
};

/**
 * Check if user can generate video
 * Returns: { allowed: boolean, reason?: string, credits: number, cost: number }
 */
export const canGenerateVideo = async (userId, duration = 30, aspectRatio = '9:16') => {
  const user = await getUser(userId);
  const cost = getVideoCost(duration, aspectRatio);
  
  // Check subscription first (unlimited)
  if (user.subscription && user.subscriptionExpires) {
    const expiresAt = new Date(user.subscriptionExpires);
    if (expiresAt > new Date()) {
      return {
        allowed: true,
        credits: -1,  // unlimited
        cost: 0,
        subscription: true,
        expiresAt: user.subscriptionExpires,
      };
    }
  }
  
  // Check credits
  if (user.credits >= cost) {
    return {
      allowed: true,
      credits: user.credits,
      cost: cost,
      remaining: user.credits - cost,
    };
  }
  
  // Not enough credits
  // Check if this is their first video (free trial)
  if (!user.freeTrialUsed && user.totalVideosGenerated === 0) {
    // Allow ONE free 30-second video
    if (duration <= 30) {
      return {
        allowed: true,
        credits: 1,
        cost: 1,
        remaining: 0,
        freeTrial: true,
      };
    } else {
      return {
        allowed: false,
        credits: user.credits,
        cost: cost,
        reason: 'FREE_TRIAL_30S_ONLY',
        message: `🎁 Your free trial only covers 30-second videos.\nUse /short for your free video, or buy credits for longer videos.\n\nType /pricing to see plans.`,
      };
    }
  }
  
  return {
    allowed: false,
    credits: user.credits,
    cost: cost,
    reason: 'INSUFFICIENT_CREDITS',
    message: `❌ *Not enough credits!*\n\nYou have: ${user.credits} credits\nThis video needs: ${cost} credits\n\n💳 Buy more credits:\n/pricing - See all plans\n/buy creator - Best value ($9.99 for 35 videos)`,
  };
};

/**
 * Deduct credits after video generation
 */
export const deductCredits = async (userId, duration = 30, aspectRatio = '9:16') => {
  const users = await loadUsers();
  const user = users[userId];
  
  if (!user) {
    throw new Error('User not found');
  }
  
  const cost = getVideoCost(duration, aspectRatio);
  
  // Check if subscription is active
  if (user.subscription && user.subscriptionExpires) {
    const expiresAt = new Date(user.subscriptionExpires);
    if (expiresAt > new Date()) {
      // Subscription active - don't deduct credits
      user.totalVideosGenerated++;
      user.updatedAt = new Date().toISOString();
      await saveUsers(users);
      return { success: true, creditsUsed: 0, remaining: -1, subscription: true };
    }
  }
  
  // Check if using free trial
  if (!user.freeTrialUsed && user.totalVideosGenerated === 0 && duration <= 30) {
    user.freeTrialUsed = true;
    user.credits = Math.max(0, user.credits - 1);
    user.totalVideosGenerated++;
    user.totalCreditsSpent += 1;
    user.updatedAt = new Date().toISOString();
    await saveUsers(users);
    
    logger.info('Free trial video generated', { userId });
    
    return { 
      success: true, 
      creditsUsed: 1, 
      remaining: user.credits,
      freeTrial: true,
    };
  }
  
  // Deduct credits
  if (user.credits < cost) {
    throw new Error('Insufficient credits');
  }
  
  user.credits -= cost;
  user.totalVideosGenerated++;
  user.totalCreditsSpent += cost;
  user.updatedAt = new Date().toISOString();
  await saveUsers(users);
  
  logger.info('Credits deducted', { userId, cost, remaining: user.credits });
  
  return {
    success: true,
    creditsUsed: cost,
    remaining: user.credits,
  };
};

/**
 * Add credits to user (after payment)
 */
export const addCredits = async (userId, credits, planId = null, paymentId = null) => {
  const users = await loadUsers();
  
  if (!users[userId]) {
    await getUser(userId);  // Create user first
    return addCredits(userId, credits, planId, paymentId);
  }
  
  const user = users[userId];
  
  // Handle subscription plans
  const plan = planId ? PRICING_PLANS[planId] : null;
  
  if (plan?.subscription) {
    // Set subscription
    const now = new Date();
    const expiresAt = new Date(now.getTime() + (plan.duration * 24 * 60 * 60 * 1000));
    
    user.subscription = planId;
    user.subscriptionExpires = expiresAt.toISOString();
    
    logger.info('Subscription activated', { userId, planId, expiresAt });
  } else {
    // Add credits
    user.credits += credits;
    user.totalCreditsPurchased += credits;
    
    logger.info('Credits added', { userId, credits, total: user.credits });
  }
  
  // Record payment
  if (paymentId) {
    user.payments.push({
      id: paymentId,
      planId,
      credits,
      timestamp: new Date().toISOString(),
    });
  }
  
  user.updatedAt = new Date().toISOString();
  await saveUsers(users);
  
  return {
    success: true,
    credits: user.credits,
    subscription: user.subscription,
    subscriptionExpires: user.subscriptionExpires,
  };
};

/**
 * Get user balance info
 */
export const getBalance = async (userId) => {
  const user = await getUser(userId);
  
  let subscriptionInfo = null;
  if (user.subscription && user.subscriptionExpires) {
    const expiresAt = new Date(user.subscriptionExpires);
    const now = new Date();
    const daysLeft = Math.ceil((expiresAt - now) / (1000 * 60 * 60 * 24));
    
    if (daysLeft > 0) {
      subscriptionInfo = {
        plan: user.subscription,
        expiresAt: user.subscriptionExpires,
        daysLeft,
        active: true,
      };
    }
  }
  
  return {
    userId,
    credits: user.credits,
    subscription: subscriptionInfo,
    totalVideosGenerated: user.totalVideosGenerated,
    totalCreditsSpent: user.totalCreditsSpent,
    freeTrialUsed: user.freeTrialUsed,
    memberSince: user.createdAt,
  };
};

/**
 * Format balance message for user
 */
export const getBalanceMessage = async (userId) => {
  const balance = await getBalance(userId);
  
  let message = `💰 *Your VIF Balance*\n\n`;
  
  // Subscription info
  if (balance.subscription?.active) {
    message += `📅 *Subscription:* ${balance.subscription.plan.toUpperCase()}\n`;
    message += `⏳ *Expires in:* ${balance.subscription.daysLeft} days\n`;
    message += `🎬 *Videos:* Unlimited\n\n`;
  } else {
    message += `🎬 *Credits:* ${balance.credits}\n`;
    if (balance.credits === 0) {
      message += `⚠️ No credits remaining!\n\n`;
    } else {
      message += `\n`;
    }
  }
  
  // Stats
  message += `━━━━━━━━━━━━━━━━━━\n`;
  message += `📊 *Stats*\n`;
  message += `• Videos created: ${balance.totalVideosGenerated}\n`;
  message += `• Credits used: ${balance.totalCreditsSpent}\n`;
  
  // Free trial status
  if (!balance.freeTrialUsed) {
    message += `\n🎁 *FREE TRIAL:* Available!\n`;
    message += `Use /short <idea> for 1 free video.\n`;
  }
  
  // Call to action
  if (!balance.subscription?.active && balance.credits < 5) {
    message += `\n━━━━━━━━━━━━━━━━━━\n`;
    message += `💳 *Need more credits?*\n`;
    message += `/pricing - See all plans\n`;
    message += `/buy creator - Best value!\n`;
  }
  
  return message;
};

/**
 * Check if user is new and needs welcome message
 * Returns true if this is a new user (just created)
 */
export const checkAndWelcomeUser = async (userId) => {
  const users = await loadUsers();
  
  // If user doesn't exist, they're new
  if (!users[userId]) {
    // Create new user
    users[userId] = {
      id: userId,
      credits: 1,                    // FREE: 1 video credit for trial
      freeTrialUsed: false,
      totalVideosGenerated: 0,
      totalCreditsSpent: 0,
      totalCreditsPurchased: 0,
      subscription: null,
      subscriptionExpires: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      welcomeSent: true,
      payments: [],
    };
    await saveUsers(users);
    logger.info('New user created with free trial', { userId });
    return true; // Is new user, send welcome
  }
  
  // Check if welcome was never sent
  if (!users[userId].welcomeSent) {
    users[userId].welcomeSent = true;
    users[userId].updatedAt = new Date().toISOString();
    await saveUsers(users);
    return true; // Send welcome
  }
  
  return false; // Not new, don't send welcome
};

/**
 * Get welcome message for new users
 */
export const getWelcomeMessage = () => {
  return `🎬 *VIF – Faceless Video Generator Bot*
Create viral Shorts & faceless videos in minutes (no editing skills).

VIF helps creators post DAILY without cameras, apps, or complex tools.
Perfect for TikTok, Instagram Reels & YouTube Shorts.

━━━━━━━━━━━━━━━━━━━━━━━━━━
📋 *ALL COMMANDS*
━━━━━━━━━━━━━━━━━━━━━━━━━━

📱 *SHORT VIDEOS (9:16 Portrait)*

🇬🇧 *English:*
• /short <idea> → 30 sec
• /short60 <idea> → 60 sec
• /imagevideo <idea> → 60 sec
• /imagevideo30 <idea> → 30 sec
• /imagevideo2min <idea> → 2 min
• /imagevideo5min <idea> → 5 min

🇹🇿 *Kiswahili:*
• /shortsw <idea> → 30 sec
• /shortsw60 <idea> → 60 sec
• /imagevideosw <idea> → 60 sec
• /imagevideosw30 <idea> → 30 sec
• /imagevideosw2min <idea> → 2 min
• /imagevideosw5min <idea> → 5 min

━━━━━━━━━━━━━━━━━━━━━━━━━━

🎬 *YOUTUBE VIDEOS (16:9 Landscape)*

🇬🇧 *English:*
• /faceless <idea> → 3 min
• /faceless5 <idea> → 5 min
• /youtube <idea> → 3 min
• /youtube5min <idea> → 5 min
• /youtube10min <idea> → 10 min

🇹🇿 *Kiswahili:*
• /youtubesw <idea> → 3 min
• /youtubesw5min <idea> → 5 min
• /youtubesw10min <idea> → 10 min

━━━━━━━━━━━━━━━━━━━━━━━━━━

🖼️ *USE YOUR OWN MEDIA*
(Tuma picha/video kwanza, halafu:)

• /myshort <desc> → 9:16 English
• /myshort60 <desc> → 9:16 English 60s
• /myvideo <desc> → 9:16 English
• /myvideosw <desc> → 9:16 Kiswahili
• /myvideo16 <desc> → 16:9 English
• /myvideo16sw <desc> → 16:9 Kiswahili
• /myclear → Clear saved media
• /mycount → Count saved media

━━━━━━━━━━━━━━━━━━━━━━━━━━

⚙️ *UTILITY COMMANDS*

• /status → Check video progress
• /cancel → Cancel current job
• /balance → Check your credits
• /pricing → See pricing plans
• /help → Show this menu

━━━━━━━━━━━━━━━━━━━━━━━━━━
🎁 *FREE TRIAL: 1 Credit*
━━━━━━━━━━━━━━━━━━━━━━━━━━

Made with ❤️ by VIF Team`;
};

export default {
  getUser,
  canGenerateVideo,
  deductCredits,
  addCredits,
  getBalance,
  getBalanceMessage,
  checkAndWelcomeUser,
  getWelcomeMessage,
};
