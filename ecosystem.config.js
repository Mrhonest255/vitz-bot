module.exports = {
  apps: [
    // Main WhatsApp Bot
    {
      name: 'vif-bot',
      script: 'src/index.js',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        TTS_PROVIDER: 'gemini'  // Using Gemini AI for realistic TTS
      },
      error_file: './logs/pm2-error.log',
      out_file: './logs/pm2-out.log',
      log_file: './logs/pm2-combined.log',
      time: true
    },
    
    // Web Admin Panel
    {
      name: 'vif-admin',
      script: 'src/admin/server.js',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '500M',
      env: {
        NODE_ENV: 'production',
        ADMIN_PORT: 3002,
        JWT_SECRET: 'vif-admin-super-secret-key-2024'
      },
      error_file: './logs/admin-error.log',
      out_file: './logs/admin-out.log',
      log_file: './logs/admin-combined.log',
      time: true
    }
    // Note: Piper TTS server no longer needed with Gemini TTS
  ]
};
