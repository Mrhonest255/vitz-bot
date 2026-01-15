import { createModuleLogger } from '../../utils/logger.js';

const logger = createModuleLogger('AdConversation');

/**
 * Ad Video Conversation Flow
 * Collects business information step by step for creating ad videos
 */

// Store active ad conversations (in-memory, should use Redis for production)
const activeConversations = new Map();

/**
 * Conversation steps for ad creation
 */
const AD_STEPS = {
  START: 'start',
  BUSINESS_NAME: 'business_name',
  BUSINESS_TYPE: 'business_type',
  DESCRIPTION: 'description',
  PHONE: 'phone',
  LOCATION: 'location',
  DURATION: 'duration',
  LANGUAGE: 'language',
  PAYMENT_PHONE: 'payment_phone',
  CONFIRM: 'confirm',
  DONE: 'done',
};

/**
 * Step prompts in Swahili
 */
const STEP_PROMPTS = {
  [AD_STEPS.START]: 
    `📺 *TENGENEZA TANGAZO LA BIASHARA*\n\n` +
    `Nitakuuliza maswali machache kuhusu biashara yako.\n` +
    `Kisha nitatengeneza video ya tangazo kiotomatiki!\n\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `❓ *Swali 1/7*\n` +
    `Jina la biashara yako ni nini?\n\n` +
    `_Mfano: "Mama Salma Restaurant" au "Baba John Electronics"_`,
    
  [AD_STEPS.BUSINESS_NAME]: 
    `✅ Sawa!\n\n` +
    `❓ *Swali 2/7*\n` +
    `Biashara yako ni ya aina gani?\n\n` +
    `_Mfano: "Mgahawa", "Duka la nguo", "Salon", "Fundi bomba", "Duka la simu"_`,
    
  [AD_STEPS.BUSINESS_TYPE]: 
    `✅ Vizuri!\n\n` +
    `❓ *Swali 3/7*\n` +
    `Eleza kwa ufupi bidhaa au huduma unazotoa:\n\n` +
    `_Mfano: "Tunapika chakula cha kienyeji, pilau, biriani, na kuku wa kukaanga"_`,
    
  [AD_STEPS.DESCRIPTION]: 
    `✅ Nzuri!\n\n` +
    `❓ *Swali 4/7*\n` +
    `Namba ya simu ya wateja kuwasiliana:\n\n` +
    `_Mfano: 0712345678_`,
    
  [AD_STEPS.PHONE]: 
    `✅ Imerekodiwa!\n\n` +
    `❓ *Swali 5/7*\n` +
    `Biashara yako ipo wapi? (Eneo/Location)\n\n` +
    `_Mfano: "Kariakoo, Dar es Salaam" au "Arusha mjini karibu na soko kuu"_`,
    
  [AD_STEPS.LOCATION]: 
    `✅ Sawa!\n\n` +
    `❓ *Swali 6/7*\n` +
    `Unataka tangazo la muda gani?\n\n` +
    `1️⃣ Sekunde 30 - TZS 10,000\n` +
    `2️⃣ Dakika 1 - TZS 15,000\n\n` +
    `_Jibu 1 au 2_`,
    
  [AD_STEPS.DURATION]: 
    `✅ Umechagua!\n\n` +
    `❓ *Swali 7/7*\n` +
    `Tangazo liwe kwa lugha gani?\n\n` +
    `1️⃣ Kiswahili\n` +
    `2️⃣ English\n` +
    `3️⃣ Mixed (Kiswahili + English)\n\n` +
    `_Jibu 1, 2, au 3_`,
};

/**
 * Start a new ad conversation
 */
export const startAdConversation = (userId) => {
  const conversation = {
    userId,
    step: AD_STEPS.BUSINESS_NAME,
    startedAt: Date.now(),
    data: {
      businessName: null,
      businessType: null,
      description: null,
      phone: null,
      location: null,
      duration: null,  // 30 or 60
      language: null,  // 'sw', 'en', 'mixed'
      paymentPhone: null,
    },
  };
  
  activeConversations.set(userId, conversation);
  logger.info('Ad conversation started', { userId });
  
  return STEP_PROMPTS[AD_STEPS.START];
};

/**
 * Check if user has an active ad conversation
 */
export const hasActiveAdConversation = (userId) => {
  return activeConversations.has(userId);
};

/**
 * Get current conversation
 */
export const getAdConversation = (userId) => {
  return activeConversations.get(userId);
};

/**
 * Cancel ad conversation
 */
export const cancelAdConversation = (userId) => {
  activeConversations.delete(userId);
  logger.info('Ad conversation cancelled', { userId });
  return `❌ *Umesitisha*\n\nUmeacha kutengeneza tangazo.\nTuma /ad kuanza upya.`;
};

/**
 * Process user's response in the ad conversation
 */
export const processAdResponse = (userId, message) => {
  const conversation = activeConversations.get(userId);
  if (!conversation) {
    return null;
  }
  
  const trimmed = message.trim();
  
  // Check for cancel commands
  if (['cancel', 'acha', 'stop', '/cancel'].includes(trimmed.toLowerCase())) {
    return cancelAdConversation(userId);
  }
  
  let response;
  
  switch (conversation.step) {
    case AD_STEPS.BUSINESS_NAME:
      if (trimmed.length < 2) {
        return `❌ Jina ni fupi sana. Tafadhali andika jina kamili la biashara.`;
      }
      conversation.data.businessName = trimmed;
      conversation.step = AD_STEPS.BUSINESS_TYPE;
      response = STEP_PROMPTS[AD_STEPS.BUSINESS_NAME];
      break;
      
    case AD_STEPS.BUSINESS_TYPE:
      if (trimmed.length < 2) {
        return `❌ Tafadhali eleza aina ya biashara yako.`;
      }
      conversation.data.businessType = trimmed;
      conversation.step = AD_STEPS.DESCRIPTION;
      response = STEP_PROMPTS[AD_STEPS.BUSINESS_TYPE];
      break;
      
    case AD_STEPS.DESCRIPTION:
      if (trimmed.length < 10) {
        return `❌ Maelezo ni mafupi sana. Tafadhali eleza zaidi kuhusu bidhaa/huduma zako.`;
      }
      conversation.data.description = trimmed;
      conversation.step = AD_STEPS.PHONE;
      response = STEP_PROMPTS[AD_STEPS.DESCRIPTION];
      break;
      
    case AD_STEPS.PHONE:
      const phoneClean = trimmed.replace(/[\s\-\+]/g, '');
      if (!/^(0|\+?255)\d{9}$/.test(phoneClean)) {
        return `❌ Namba ya simu si sahihi. Tumia format: 0712345678`;
      }
      conversation.data.phone = phoneClean.startsWith('255') ? '0' + phoneClean.slice(3) : phoneClean;
      conversation.step = AD_STEPS.LOCATION;
      response = STEP_PROMPTS[AD_STEPS.PHONE];
      break;
      
    case AD_STEPS.LOCATION:
      if (trimmed.length < 3) {
        return `❌ Tafadhali andika eneo/location ya biashara yako.`;
      }
      conversation.data.location = trimmed;
      conversation.step = AD_STEPS.DURATION;
      response = STEP_PROMPTS[AD_STEPS.LOCATION];
      break;
      
    case AD_STEPS.DURATION:
      if (trimmed === '1') {
        conversation.data.duration = 30;
        conversation.data.adType = 'ad30';
        conversation.data.price = 10000;
      } else if (trimmed === '2') {
        conversation.data.duration = 60;
        conversation.data.adType = 'ad60';
        conversation.data.price = 15000;
      } else {
        return `❌ Tafadhali jibu 1 au 2 tu.\n\n1️⃣ Sekunde 30 - TZS 10,000\n2️⃣ Dakika 1 - TZS 15,000`;
      }
      conversation.step = AD_STEPS.LANGUAGE;
      response = STEP_PROMPTS[AD_STEPS.DURATION];
      break;
      
    case AD_STEPS.LANGUAGE:
      if (trimmed === '1') {
        conversation.data.language = 'sw';
        conversation.data.languageName = 'Kiswahili';
      } else if (trimmed === '2') {
        conversation.data.language = 'en';
        conversation.data.languageName = 'English';
      } else if (trimmed === '3') {
        conversation.data.language = 'mixed';
        conversation.data.languageName = 'Kiswahili + English';
      } else {
        return `❌ Tafadhali jibu 1, 2, au 3 tu.`;
      }
      conversation.step = AD_STEPS.CONFIRM;
      
      // Show confirmation summary
      const d = conversation.data;
      response = `✅ *Maelezo Yamekamilika!*\n\n` +
                 `━━━━━━━━━━━━━━━━━━\n` +
                 `📋 *MUHTASARI WA TANGAZO*\n` +
                 `━━━━━━━━━━━━━━━━━━\n\n` +
                 `🏪 *Jina:* ${d.businessName}\n` +
                 `📦 *Aina:* ${d.businessType}\n` +
                 `📝 *Maelezo:* ${d.description}\n` +
                 `📞 *Simu:* ${d.phone}\n` +
                 `📍 *Eneo:* ${d.location}\n` +
                 `⏱️ *Muda:* ${d.duration} sekunde\n` +
                 `🗣️ *Lugha:* ${d.languageName}\n\n` +
                 `━━━━━━━━━━━━━━━━━━\n` +
                 `💰 *BEI: TZS ${d.price.toLocaleString()}*\n` +
                 `━━━━━━━━━━━━━━━━━━\n\n` +
                 `Tuma namba ya simu ya kulipa:\n` +
                 `_Mfano: 0712345678_\n\n` +
                 `Au tuma *cancel* kusitisha.`;
      break;
      
    case AD_STEPS.CONFIRM:
      // This is the payment phone number
      const payPhoneClean = trimmed.replace(/[\s\-\+]/g, '');
      if (!/^(0|\+?255)\d{9}$/.test(payPhoneClean)) {
        return `❌ Namba ya simu si sahihi. Tumia format: 0712345678`;
      }
      conversation.data.paymentPhone = payPhoneClean.startsWith('255') ? '0' + payPhoneClean.slice(3) : payPhoneClean;
      conversation.step = AD_STEPS.DONE;
      
      // Return the completed data for payment processing
      const finalData = { ...conversation.data };
      activeConversations.delete(userId);
      
      return {
        completed: true,
        data: finalData,
      };
      
    default:
      return null;
  }
  
  activeConversations.set(userId, conversation);
  return response;
};

/**
 * Generate ad video prompt from business info
 */
export const generateAdPrompt = (businessInfo) => {
  const { businessName, businessType, description, phone, location, language } = businessInfo;
  
  let prompt;
  
  if (language === 'sw') {
    prompt = `Tengeneza tangazo la biashara kwa ${businessName}, ${businessType} iliyopo ${location}. ` +
             `${description}. Wasiliana nasi kwa simu ${phone}. ` +
             `Kuja leo na upate huduma bora!`;
  } else if (language === 'en') {
    prompt = `Create an advertisement for ${businessName}, a ${businessType} located at ${location}. ` +
             `${description}. Contact us at ${phone}. ` +
             `Visit us today for the best service!`;
  } else {
    // Mixed Swahili + English
    prompt = `${businessName} - Your trusted ${businessType} in ${location}! ` +
             `${description}. Piga simu ${phone} au tembelea leo! ` +
             `Quality service guaranteed - Huduma bora kila wakati!`;
  }
  
  return prompt;
};

export default {
  startAdConversation,
  hasActiveAdConversation,
  getAdConversation,
  cancelAdConversation,
  processAdResponse,
  generateAdPrompt,
};
