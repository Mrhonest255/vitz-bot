/**
 * PM2 Ecosystem Configuration
 * Run with: pm2 start ecosystem.config.js
 */
module.exports = {
  apps: [
    {
      name: 'vif-bot',
      script: 'src/index.js',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'development',
      },
      env_production: {
        NODE_ENV: 'production',
      },
      error_file: 'logs/pm2-error.log',
      out_file: 'logs/pm2-out.log',
      log_file: 'logs/pm2-combined.log',
      time: true,
    },
    {
      name: 'vif-whatsapp',
      script: 'src/bots/whatsapp/standalone.js',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
      },
      error_file: 'logs/whatsapp-error.log',
      out_file: 'logs/whatsapp-out.log',
      time: true,
    },
    {
      name: 'vif-telegram',
      script: 'src/bots/telegram/standalone.js',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
      },
      error_file: 'logs/telegram-error.log',
      out_file: 'logs/telegram-out.log',
      time: true,
    },
  ],
};
