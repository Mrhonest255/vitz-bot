#!/bin/bash
# ===========================================
# VIF Bot Deployment Script for Ubuntu VPS
# ===========================================

set -e

echo "🚀 Starting VIF Bot Deployment..."

# Update system
echo "📦 Updating system packages..."
apt update && apt upgrade -y

# Install Node.js 20
echo "📦 Installing Node.js 20..."
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs

# Install FFmpeg with fonts for subtitles
echo "📦 Installing FFmpeg with subtitle support..."
apt install -y ffmpeg fonts-freefont-ttf fonts-dejavu-core

# Install PM2 for process management
echo "📦 Installing PM2..."
npm install -g pm2

# Create app directory
echo "📁 Setting up application directory..."
mkdir -p /opt/vif
cd /opt/vif

# Copy files (you should upload the project files here)
echo "📁 Files should be in /opt/vif"

# Install dependencies
echo "📦 Installing dependencies..."
npm install --production

# Create PM2 ecosystem file
cat > ecosystem.config.js << 'EOF'
module.exports = {
  apps: [{
    name: 'vif-bot',
    script: 'src/index.js',
    instances: 1,
    autorestart: true,
    watch: false,
    max_memory_restart: '1G',
    env: {
      NODE_ENV: 'production',
      TTS_PROVIDER: 'gemini'
    },
    error_file: '/opt/vif/logs/pm2-error.log',
    out_file: '/opt/vif/logs/pm2-out.log',
    log_file: '/opt/vif/logs/pm2-combined.log',
    time: true
  }]
};
EOF

# Create necessary directories
mkdir -p logs temp output sessions

# Remind about .env
if [ ! -f ".env" ]; then
    echo ""
    echo "⚠️  Create .env file with your API keys:"
    cat << 'ENVEOF'
GEMINI_API_KEY=your_key_here
TTS_PROVIDER=gemini
LOG_LEVEL=info
ENVEOF
    echo ""
fi

# Start with PM2
echo "🚀 Starting bot with PM2..."
pm2 start ecosystem.config.js
pm2 save
pm2 startup

echo ""
echo "✅ VIF Bot deployed successfully!"
echo ""
echo "📋 Useful commands:"
echo "   pm2 status        - Check bot status"
echo "   pm2 logs vif-bot  - View logs"
echo "   pm2 restart vif-bot - Restart bot"
echo "   pm2 stop vif-bot  - Stop bot"
echo ""
echo "📝 Features:"
echo "   ✅ Gemini TTS (realistic voices)"
echo "   ✅ Automatic subtitles on videos"
echo "   ✅ Ken Burns video effects"
echo ""
