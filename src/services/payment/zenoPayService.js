import axios from 'axios';
import { createModuleLogger } from '../../utils/logger.js';
import { v4 as uuidv4 } from 'uuid';

const logger = createModuleLogger('ZenoPay');

/**
 * ZenoPay Mobile Money Tanzania Integration
 * Based on official documentation: https://github.com/ZenoPay/ZenoPay-Node.js
 * 
 * API Base URL: https://zenoapi.com/api
 * Endpoints:
 *   - POST /payments/mobile_money_tanzania - Create payment
 *   - GET /payments/order-status?order_id=XXX - Check status
 */

const ZENOPAY_API_URL = 'https://zenoapi.com/api';
const ZENOPAY_API_KEY = process.env.ZENOPAY_API_KEY || 'tbm8lxAQROv09iJuZWTzFyW8N_ddPwm6I9BqUqL9PtVZfceIWpQzm3vx9TaTJJihRowd_48eEEIk4GK6NOVagg';

// Webhook URL for payment notifications (update this to your VPS)
const WEBHOOK_URL = process.env.ZENOPAY_WEBHOOK_URL || 'https://51.79.212.54/api/webhook/zenopay';

/**
 * Pricing Plans (in TZS - Tanzanian Shillings)
 * Exchange rate: ~1 USD = 2,500 TZS
 */
export const PRICING_PLANS = {
  // Pay-per-video (credits) - PRODUCTION PRICES
  starter: {
    id: 'starter',
    name: '🎬 Starter Pack',
    description: '5 videos',
    credits: 5,
    price: 12500,       // 12,500 TZS (~$5 USD)
    priceUSD: 5,
    currency: 'TZS',
    pricePerVideo: 2500,
  },
  creator: {
    id: 'creator',
    name: '🚀 Creator Pack',
    description: '30 videos + 5 bonus',
    credits: 35,
    price: 25000,       // 25,000 TZS (~$10 USD)
    priceUSD: 10,
    currency: 'TZS',
    pricePerVideo: 714,
    popular: true,
  },
  pro: {
    id: 'pro',
    name: '⭐ Pro Pack',
    description: '100 videos + 20 bonus',
    credits: 120,
    price: 62500,       // 62,500 TZS (~$25 USD)
    priceUSD: 25,
    currency: 'TZS',
    pricePerVideo: 520,
  },
  business: {
    id: 'business',
    name: '💼 Business Pack',
    description: '300 videos + 50 bonus',
    credits: 350,
    price: 125000,      // 125,000 TZS (~$50 USD)
    priceUSD: 50,
    currency: 'TZS',
    pricePerVideo: 357,
    bestValue: true,
  },
  
  // Monthly Subscription
  monthly: {
    id: 'monthly',
    name: '📅 Monthly Unlimited',
    description: 'Unlimited videos for 30 days',
    credits: -1,        // -1 = unlimited
    price: 50000,       // 50,000 TZS (~$20 USD/month)
    priceUSD: 20,
    currency: 'TZS',
    duration: 30,       // days
    subscription: true,
  },
};

/**
 * Video costs (in credits)
 */
export const VIDEO_COSTS = {
  short30: 1,           // 30 sec short = 1 credit
  short60: 2,           // 60 sec short = 2 credits
  faceless3min: 5,      // 3 min faceless = 5 credits
  faceless5min: 8,      // 5 min faceless = 8 credits
  youtube10min: 15,     // 10 min youtube = 15 credits
};

/**
 * Ad Video Pricing (Tanzania only - TZS)
 * Business advertisement videos with AI images + voiceover
 */
export const AD_PRICING = {
  ad30: {
    id: 'ad30',
    name: '📺 Tangazo 30 Sec',
    duration: 30,
    price: 10000,       // TZS 10,000
    priceUSD: 4,
    currency: 'TZS',
    description: 'Video ya tangazo sekunde 30',
  },
  ad60: {
    id: 'ad60',
    name: '📺 Tangazo 60 Sec',
    duration: 60,
    price: 15000,       // TZS 15,000
    priceUSD: 6,
    currency: 'TZS',
    description: 'Video ya tangazo dakika 1',
  },
  // Test pricing for card testing
  test: {
    id: 'test',
    name: '🧪 Test Payment',
    duration: 30,
    price: 1250,        // TZS 1,250 (~$0.50)
    priceUSD: 0.5,
    currency: 'TZS',
    description: 'Test payment - $0.50',
    isTest: true,
  },
};

/**
 * Get video cost based on duration and type
 */
export const getVideoCost = (duration, aspectRatio = '9:16') => {
  if (duration <= 30) return VIDEO_COSTS.short30;
  if (duration <= 60) return VIDEO_COSTS.short60;
  if (duration <= 180) return VIDEO_COSTS.faceless3min;
  if (duration <= 300) return VIDEO_COSTS.faceless5min;
  return VIDEO_COSTS.youtube10min;
};

/**
 * Create Mobile Money Payment Request
 * Customer will receive USSD prompt on their phone
 * 
 * @param {string} userId - WhatsApp user ID
 * @param {string} planId - Plan to purchase (starter, creator, pro, monthly)
 * @param {string} buyerPhone - Customer phone number (format: 0XXXXXXXXX or 255XXXXXXXXX)
 * @param {string} buyerName - Customer name
 * @param {string} buyerEmail - Customer email (optional)
 */
export const createPaymentRequest = async (userId, planId, buyerPhone, buyerName = 'VIF Customer', buyerEmail = null) => {
  const plan = PRICING_PLANS[planId];
  if (!plan) {
    throw new Error(`Invalid plan: ${planId}`);
  }
  
  // Generate unique order ID
  const orderId = uuidv4();
  
  // Format phone number (ensure Tanzanian format)
  const formattedPhone = formatTanzanianPhone(buyerPhone);
  if (!formattedPhone) {
    return {
      success: false,
      error: 'Invalid phone number. Use format: 0XXXXXXXXX or 255XXXXXXXXX',
    };
  }
  
  try {
    const response = await axios.post(`${ZENOPAY_API_URL}/payments/mobile_money_tanzania`, {
      order_id: orderId,
      buyer_name: buyerName,
      buyer_phone: formattedPhone,
      buyer_email: buyerEmail || `${userId}@vifbot.app`,
      amount: plan.price,
      webhook_url: WEBHOOK_URL,
      metadata: {
        user_id: userId,
        plan_id: planId,
        credits: plan.credits,
      },
    }, {
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ZENOPAY_API_KEY,
      },
      timeout: 30000,
    });
    
    logger.info('Payment request created', { 
      userId, 
      planId, 
      orderId,
      phone: formattedPhone,
      amount: plan.price,
      response: response.data,
    });
    
    // ZenoPay sends USSD push to customer's phone
    return {
      success: true,
      orderId: orderId,
      amount: plan.price,
      currency: plan.currency,
      message: `📱 *Payment Request Sent!*\n\n` +
               `You will receive a USSD prompt on *${formattedPhone}*\n\n` +
               `💰 Amount: *${plan.price.toLocaleString()} TZS*\n` +
               `📦 Package: *${plan.name}*\n` +
               `📝 Order ID: \`${orderId}\`\n\n` +
               `⏳ Enter your M-Pesa/Tigo Pesa/Airtel Money PIN to confirm.\n\n` +
               `After payment, use:\n/verify ${orderId}`,
      data: response.data,
    };
  } catch (error) {
    logger.error('Failed to create payment request', { 
      userId, 
      planId, 
      orderId,
      error: error.message,
      response: error.response?.data,
    });
    
    return {
      success: false,
      error: error.response?.data?.message || error.message,
      message: `❌ Payment request failed.\n\n` +
               `Error: ${error.response?.data?.message || error.message}\n\n` +
               `Please try again or contact support.`,
    };
  }
};

/**
 * Create Ad Video Payment Request (Mobile Money - Tanzania)
 * 
 * @param {string} userId - WhatsApp user ID
 * @param {string} adType - ad30, ad60, or test
 * @param {string} buyerPhone - Phone number
 * @param {object} businessInfo - Business details collected from user
 */
export const createAdPaymentRequest = async (userId, adType, buyerPhone, businessInfo) => {
  const adPlan = AD_PRICING[adType];
  if (!adPlan) {
    throw new Error(`Invalid ad type: ${adType}`);
  }
  
  const orderId = uuidv4();
  const formattedPhone = formatTanzanianPhone(buyerPhone);
  
  if (!formattedPhone) {
    return {
      success: false,
      error: 'Namba ya simu si sahihi. Tumia format: 0XXXXXXXXX',
    };
  }
  
  try {
    const response = await axios.post(`${ZENOPAY_API_URL}/payments/mobile_money_tanzania`, {
      order_id: orderId,
      buyer_name: businessInfo.businessName || 'VIF Customer',
      buyer_phone: formattedPhone,
      buyer_email: businessInfo.email || `${userId}@vifbot.app`,
      amount: adPlan.price,
      webhook_url: WEBHOOK_URL,
      metadata: {
        user_id: userId,
        type: 'ad_video',
        ad_type: adType,
        duration: adPlan.duration,
        business_info: JSON.stringify(businessInfo),
      },
    }, {
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ZENOPAY_API_KEY,
      },
      timeout: 30000,
    });
    
    logger.info('Ad payment request created', { 
      userId, 
      adType, 
      orderId,
      amount: adPlan.price,
      businessInfo,
    });
    
    return {
      success: true,
      orderId: orderId,
      amount: adPlan.price,
      adType: adType,
      duration: adPlan.duration,
      message: `📱 *Ombi la Malipo Limetumwa!*\n\n` +
               `Utapokea USSD prompt kwenye *${formattedPhone}*\n\n` +
               `💰 Kiasi: *TZS ${adPlan.price.toLocaleString()}*\n` +
               `📺 Tangazo: *${adPlan.name}* (${adPlan.duration}s)\n` +
               `📝 Order ID: \`${orderId}\`\n\n` +
               `⏳ Ingiza PIN yako ya M-Pesa/Tigo/Airtel kuthibitisha.\n\n` +
               `Baada ya kulipa, tutaanza kutengeneza tangazo lako!`,
      businessInfo: businessInfo,
    };
  } catch (error) {
    logger.error('Ad payment request failed', { 
      userId, 
      adType, 
      orderId,
      error: error.message,
    });
    
    return {
      success: false,
      error: error.response?.data?.message || error.message,
      message: `❌ Ombi la malipo limeshindwa.\n\nError: ${error.message}`,
    };
  }
};

/**
 * Create Test Card Payment ($0.50 USD)
 * For testing card payment integration
 */
export const createTestCardPayment = async (userId, email) => {
  const testPlan = AD_PRICING.test;
  const txRef = `TEST_${userId}_${Date.now()}`;
  
  try {
    const response = await axios.post(`${ZENOPAY_API_URL}/payments/multi-currency-checkout`, {
      amount: testPlan.priceUSD,
      currency: 'USD',
      tx_ref: txRef,
      redirect_url: `http://51.79.212.54:3001/api/payment/callback?user=${userId}&plan=test`,
      customer_email: email,
      customer_name: 'Test User',
      metadata: {
        user_id: userId,
        type: 'test_payment',
        is_test: true,
      },
    }, {
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ZENOPAY_API_KEY,
      },
      timeout: 30000,
    });
    
    logger.info('Test card payment created', { userId, email, txRef });
    
    return {
      success: true,
      paymentUrl: response.data.payment_link,
      txRef: txRef,
      amount: testPlan.priceUSD,
      message: `🧪 *Test Card Payment*\n\n` +
               `💰 Amount: *$${testPlan.priceUSD} USD*\n` +
               `📧 Email: *${email}*\n\n` +
               `👉 *Click to pay:*\n${response.data.payment_link}\n\n` +
               `This is a test payment to verify card integration works.`,
    };
  } catch (error) {
    logger.error('Test card payment failed', { userId, error: error.message });
    
    return {
      success: false,
      error: error.message,
      message: `❌ Test payment failed: ${error.message}`,
    };
  }
};

/**
 * Check Payment/Order Status
 * 
 * @param {string} orderId - The order ID to check
 */
export const checkPaymentStatus = async (orderId) => {
  try {
    const response = await axios.get(`${ZENOPAY_API_URL}/payments/order-status`, {
      params: { order_id: orderId },
      headers: {
        'x-api-key': ZENOPAY_API_KEY,
      },
      timeout: 10000,
    });
    
    logger.info('Payment status checked', { orderId, response: response.data });
    
    const data = response.data;
    const paymentData = data.data?.[0] || {};
    
    return {
      success: true,
      orderId: orderId,
      status: paymentData.payment_status || 'UNKNOWN',
      paid: paymentData.payment_status === 'COMPLETED',
      amount: paymentData.amount,
      reference: data.reference || paymentData.reference,
      transactionId: paymentData.transid,
      channel: paymentData.channel,  // MPESA-TZ, TIGOPESA, AIRTELMONEY
      message: data.message,
      raw: data,
    };
  } catch (error) {
    logger.error('Failed to check payment status', { orderId, error: error.message });
    
    return {
      success: false,
      orderId: orderId,
      status: 'ERROR',
      paid: false,
      error: error.message,
    };
  }
};

/**
 * Process Webhook from ZenoPay
 * ZenoPay POSTs to webhook_url when payment status changes
 * 
 * Expected payload:
 * {
 *   "order_id": "677e43274d7cb",
 *   "payment_status": "COMPLETED",
 *   "reference": "1003020496",
 *   "metadata": { "user_id": "xxx", "plan_id": "creator", "credits": 35 }
 * }
 */
export const processWebhook = async (payload, apiKey) => {
  // Verify webhook is from ZenoPay by checking x-api-key header
  if (apiKey !== ZENOPAY_API_KEY) {
    logger.warn('Invalid webhook API key', { receivedKey: apiKey?.substring(0, 10) + '...' });
    return { success: false, error: 'Invalid API key' };
  }
  
  const { order_id, payment_status, reference, metadata } = payload;
  
  logger.info('Webhook received', { order_id, payment_status, reference, metadata });
  
  if (payment_status === 'COMPLETED') {
    const { user_id, plan_id, credits } = metadata || {};
    
    return {
      success: true,
      orderId: order_id,
      userId: user_id,
      planId: plan_id,
      credits: parseInt(credits) || 0,
      reference: reference,
      action: 'add_credits',
    };
  }
  
  return { 
    success: true, 
    orderId: order_id,
    status: payment_status,
    action: 'none',
  };
};

/**
 * Format Tanzanian phone number
 * Accepts: 0712345678, 255712345678, +255712345678
 * Returns: 0712345678 (local format for ZenoPay)
 */
const formatTanzanianPhone = (phone) => {
  if (!phone) return null;
  
  // Remove spaces, dashes, and plus signs
  let cleaned = phone.toString().replace(/[\s\-\+]/g, '');
  
  // If starts with 255, convert to local format
  if (cleaned.startsWith('255') && cleaned.length === 12) {
    cleaned = '0' + cleaned.substring(3);
  }
  
  // Validate: should be 10 digits starting with 0
  if (cleaned.length === 10 && cleaned.startsWith('0')) {
    // Valid Tanzanian mobile prefixes: 06, 07, 08
    const prefix = cleaned.substring(0, 3);
    const validPrefixes = ['061', '062', '063', '064', '065', '066', '067', '068', '069',
                           '071', '072', '073', '074', '075', '076', '077', '078', '079',
                           '081', '082', '083', '084', '085', '086', '087', '088', '089'];
    if (validPrefixes.includes(prefix)) {
      return cleaned;
    }
  }
  
  return null;
};

/**
 * Create Card Checkout for International Users
 * Returns a payment link for card payments (VISA/MasterCard)
 * 
 * Based on: https://github.com/ZenoPay/ZenoPay-Multi-Currency-Checkout-API-Documentation
 * Endpoint: POST https://zenoapi.com/api/payments/checkout/
 * 
 * @param {string} userId - WhatsApp user ID
 * @param {string} planId - Plan to purchase
 * @param {string} buyerEmail - Customer email (required for card payments)
 * @param {string} buyerName - Customer name
 * @param {string} buyerPhone - Customer phone (any format)
 */
export const createCardCheckout = async (userId, planId, buyerEmail, buyerName = 'VIF Customer', buyerPhone = '') => {
  const plan = PRICING_PLANS[planId];
  if (!plan) {
    throw new Error(`Invalid plan: ${planId}`);
  }
  
  // Use USD pricing for international
  const amount = plan.priceUSD;
  const currency = 'USD';
  
  // Redirect URL after payment (port 3001 for webhook server)
  const redirectUrl = `http://51.79.212.54:3001/api/payment/callback?user=${userId}&plan=${planId}`;
  
  try {
    const response = await axios.post(`${ZENOPAY_API_URL}/payments/checkout/`, {
      amount: amount,
      currency: currency,
      redirect_url: redirectUrl,
      buyer_email: buyerEmail,
      buyer_name: buyerName,
      buyer_phone: buyerPhone || '0000000000',
    }, {
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ZENOPAY_API_KEY,
      },
      timeout: 30000,
    });
    
    logger.info('Card checkout created', { 
      userId, 
      planId, 
      amount,
      currency,
      txRef: response.data?.tx_ref,
    });
    
    return {
      success: true,
      paymentUrl: response.data.payment_link,
      txRef: response.data.tx_ref,
      amount: amount,
      currency: currency,
      message: `💳 *Card Payment Link Ready!*\n\n` +
               `📦 Package: *${plan.name}*\n` +
               `💰 Amount: *$${amount} USD*\n` +
               `🎬 Credits: *${plan.credits}*\n\n` +
               `👉 *Click to pay:*\n${response.data.payment_link}\n\n` +
               `✅ Supports VISA, MasterCard, and more!\n` +
               `🔒 Secure payment via ZenoPay\n\n` +
               `After payment, credits will be added automatically.`,
    };
  } catch (error) {
    logger.error('Failed to create card checkout', { 
      userId, 
      planId, 
      error: error.message,
      response: error.response?.data,
    });
    
    return {
      success: false,
      error: error.response?.data?.error || error.message,
      message: `❌ Failed to create payment link.\n\n` +
               `Error: ${error.response?.data?.error || error.message}\n\n` +
               `Please try again or contact support.`,
    };
  }
};

/**
 * Format pricing message for users
 */
export const getPricingMessage = () => {
  return `💳 *VIF Video Credits*

━━━━━━━━━━━━━━━━━━
🇹🇿 *TANZANIA (Mobile Money)*
━━━━━━━━━━━━━━━━━━

🎬 *Starter* - TZS 12,500 ($5)
• 10 video credits

🚀 *Creator* - TZS 25,000 ($10) ⭐
• 35 video credits

⭐ *Pro* - TZS 62,500 ($25)
• 120 video credits

*Kununua (M-Pesa/Tigo/Airtel):*
\`/buy creator 0712345678\`

━━━━━━━━━━━━━━━━━━
🌍 *INTERNATIONAL (Card)*
━━━━━━━━━━━━━━━━━━

🎬 *Starter* - $5 USD
• 10 video credits

🚀 *Creator* - $10 USD ⭐ BEST VALUE
• 35 video credits

⭐ *Pro* - $25 USD
• 120 video credits

*Buy with Card (VISA/MasterCard):*
\`/buycard creator your@email.com\`

━━━━━━━━━━━━━━━━━━
🎥 *VIDEO COSTS*
━━━━━━━━━━━━━━━━━━
• Short (30s) = 1 credit
• Short (60s) = 2 credits
• Faceless (3min) = 5 credits

━━━━━━━━━━━━━━━━━━
🎁 *FREE TRIAL*
━━━━━━━━━━━━━━━━━━
Every new user gets *1 FREE video* (30 sec)!

*Check balance:* /balance`;
};

/**
 * Format ad pricing message for Tanzania businesses
 */
export const getAdPricingMessage = () => {
  return `📺 *MATANGAZO - Video za Biashara*

Tengeneza video za professional kwa biashara yako!
AI inaunda picha na sauti kiotomatiki.

━━━━━━━━━━━━━━━━━━
💰 *BEI (Tanzania tu)*
━━━━━━━━━━━━━━━━━━

📺 *Tangazo 30 Sec* - TZS 10,000
• Video fupi yenye nguvu
• Perfect kwa WhatsApp/Instagram

📺 *Tangazo 60 Sec* - TZS 15,000
• Video ndefu zaidi
• Maelezo kamili ya biashara

━━━━━━━━━━━━━━━━━━
🎬 *KINACHOJUMUISHWA*
━━━━━━━━━━━━━━━━━━
✅ Picha za AI (professional)
✅ Sauti ya AI (Kiswahili/English)
✅ Muziki wa background
✅ Maandishi ya biashara
✅ Namba ya simu & location
✅ Call-to-action

━━━━━━━━━━━━━━━━━━
📝 *JINSI YA KUAGIZA*
━━━━━━━━━━━━━━━━━━

1️⃣ Tuma: /ad
2️⃣ Jibu maswali kuhusu biashara yako
3️⃣ Lipa na M-Pesa/Tigo/Airtel
4️⃣ Pokea video yako!

*Anza sasa:* /ad`;
};

export default {
  PRICING_PLANS,
  AD_PRICING,
  VIDEO_COSTS,
  getVideoCost,
  createPaymentRequest,
  createAdPaymentRequest,
  createCardCheckout,
  createTestCardPayment,
  checkPaymentStatus,
  processWebhook,
  getPricingMessage,
  getAdPricingMessage,
};
