import express from 'express';
import { createModuleLogger } from '../utils/logger.js';
import { addCredits, getBalance } from '../services/payment/userCreditsService.js';
import { processWebhook, PRICING_PLANS } from '../services/payment/zenoPayService.js';
import { sendMessage } from '../bots/whatsapp/client.js';

const logger = createModuleLogger('WebhookServer');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Payment callback from ZenoPay (after card payment redirect)
app.get('/api/payment/callback', async (req, res) => {
  try {
    const { user, plan, TransID, CCDapproval, PnrID, TransactionToken, CompanyRef } = req.query;
    
    logger.info('Payment callback received', { 
      user, 
      plan, 
      TransID, 
      CCDapproval,
      PnrID,
      CompanyRef,
    });
    
    if (!user || !plan) {
      return res.status(400).send(`
        <html>
          <head><title>Payment Error</title></head>
          <body style="font-family: Arial; text-align: center; padding: 50px;">
            <h1>❌ Payment Error</h1>
            <p>Missing user or plan information.</p>
          </body>
        </html>
      `);
    }
    
    // Get plan details
    const planDetails = PRICING_PLANS[plan];
    if (!planDetails) {
      return res.status(400).send(`
        <html>
          <head><title>Payment Error</title></head>
          <body style="font-family: Arial; text-align: center; padding: 50px;">
            <h1>❌ Unknown Plan</h1>
            <p>Plan "${plan}" not found.</p>
          </body>
        </html>
      `);
    }
    
    // Add credits to user
    const credits = planDetails.credits;
    await addCredits(user, credits, TransID || CompanyRef || 'callback');
    
    // Get updated balance
    const balance = await getBalance(user);
    const totalCredits = balance.credits;
    
    logger.info('Credits added via callback', { 
      user, 
      plan, 
      credits,
      totalCredits,
      transactionId: TransID || CompanyRef,
    });
    
    // Send WhatsApp confirmation with full balance info
    try {
      const jid = `${user}@s.whatsapp.net`;
      await sendMessage(jid, 
        `🎉 *MALIPO YAMEFANIKIWA!*\n\n` +
        `━━━━━━━━━━━━━━━━━━\n` +
        `📦 *Package:* ${planDetails.name}\n` +
        `💰 *Bei:* $${planDetails.priceUSD} USD\n` +
        `🎬 *Credits Zimeongezwa:* +${credits}\n` +
        `━━━━━━━━━━━━━━━━━━\n\n` +
        `💳 *BALANCE YAKO SASA:*\n` +
        `🎬 *${totalCredits} Credits*\n\n` +
        `🔖 Transaction: ${TransID || CompanyRef || 'N/A'}\n\n` +
        `✨ Sasa unaweza kutengeneza video!\n` +
        `📝 Andika tu maelezo ya video unayotaka.\n\n` +
        `_Asante kwa kutumia VIF Bot!_ 🙏`
      );
    } catch (msgError) {
      logger.error('Failed to send WhatsApp notification', { user, error: msgError.message });
    }
    
    // Return success page
    res.send(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Payment Successful</title>
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <style>
            body { 
              font-family: Arial, sans-serif; 
              text-align: center; 
              padding: 50px;
              background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
              min-height: 100vh;
              margin: 0;
              display: flex;
              align-items: center;
              justify-content: center;
            }
            .card {
              background: white;
              border-radius: 20px;
              padding: 40px;
              box-shadow: 0 20px 60px rgba(0,0,0,0.3);
              max-width: 400px;
            }
            .success-icon { font-size: 80px; margin-bottom: 20px; }
            h1 { color: #22c55e; margin: 0 0 20px 0; }
            .plan { 
              background: #f0fdf4; 
              border-radius: 10px; 
              padding: 20px; 
              margin: 20px 0;
            }
            .credits { 
              font-size: 48px; 
              font-weight: bold; 
              color: #667eea;
            }
            .note { color: #666; margin-top: 20px; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="success-icon">✅</div>
            <h1>Payment Successful!</h1>
            <div class="plan">
              <div>📦 ${planDetails.name}</div>
              <div class="credits">+${credits}</div>
              <div>Video Credits</div>
            </div>
            <p class="note">
              🎬 You can now close this page and return to WhatsApp.<br>
              Your credits have been added automatically!
            </p>
          </div>
        </body>
      </html>
    `);
    
  } catch (error) {
    logger.error('Payment callback error', { error: error.message, query: req.query });
    res.status(500).send(`
      <html>
        <head><title>Payment Error</title></head>
        <body style="font-family: Arial; text-align: center; padding: 50px;">
          <h1>⚠️ Processing Error</h1>
          <p>Your payment was received but there was an error processing it.</p>
          <p>Please contact support with your transaction ID.</p>
          <p>Error: ${error.message}</p>
        </body>
      </html>
    `);
  }
});

// ZenoPay Webhook (POST from ZenoPay servers)
app.post('/api/webhook/zenopay', async (req, res) => {
  try {
    const apiKey = req.headers['x-api-key'];
    const payload = req.body;
    
    logger.info('ZenoPay webhook received', { payload });
    
    const result = await processWebhook(payload, apiKey);
    
    if (result.success && result.action === 'add_credits') {
      await addCredits(result.userId, result.credits, result.orderId);
      
      // Get updated balance
      const balance = await getBalance(result.userId);
      const totalCredits = balance.credits;
      
      // Notify user via WhatsApp with balance
      try {
        const jid = `${result.userId}@s.whatsapp.net`;
        await sendMessage(jid, 
          `🎉 *MALIPO YAMETHIBITISHWA!*\n\n` +
          `━━━━━━━━━━━━━━━━━━\n` +
          `📱 *M-Pesa/Tigo/Airtel*\n` +
          `🎬 *Credits Zimeongezwa:* +${result.credits}\n` +
          `━━━━━━━━━━━━━━━━━━\n\n` +
          `💳 *BALANCE YAKO SASA:*\n` +
          `🎬 *${totalCredits} Credits*\n\n` +
          `🔖 Reference: ${result.reference || result.orderId}\n\n` +
          `✨ Sasa unaweza kutengeneza video!\n` +
          `📝 Andika tu maelezo ya video unayotaka.\n\n` +
          `_Asante kwa kutumia VIF Bot!_ 🙏`
        );
      } catch (msgError) {
        logger.error('Failed to send WhatsApp notification', { userId: result.userId, error: msgError.message });
      }
    }
    
    res.json({ success: true });
    
  } catch (error) {
    logger.error('Webhook processing error', { error: error.message });
    res.status(500).json({ success: false, error: error.message });
  }
});

// Start webhook server
const PORT = process.env.WEBHOOK_PORT || 3001;

export const startWebhookServer = () => {
  app.listen(PORT, '0.0.0.0', () => {
    logger.info(`Webhook server running on port ${PORT}`);
    console.log(`🌐 Webhook server: http://0.0.0.0:${PORT}`);
  });
};

export default app;
