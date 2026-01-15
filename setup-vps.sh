#!/bin/bash
# VIF Bot - VPS Setup Script
# Run this on your VPS after uploading files

set -e

echo "=========================================="
echo "   VIF Bot - VPS Setup (Gemini TTS)"
echo "=========================================="

INSTALL_DIR="/opt/vif"
cd $INSTALL_DIR

# Update system
echo "[1/5] Updating system..."
apt-get update -y

# Install Node.js 20
echo "[2/5] Installing Node.js..."
if ! command -v node &> /dev/null; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
fi
echo "Node.js: $(node --version)"

# Install FFmpeg with subtitle support
echo "[3/5] Installing FFmpeg..."
apt-get install -y ffmpeg fonts-freefont-ttf
echo "FFmpeg: $(ffmpeg -version | head -1)"

# Install npm dependencies
echo "[4/5] Installing npm dependencies..."
npm install --production

# Install PM2
echo "[5/5] Installing PM2..."
npm install -g pm2

# Create directories
mkdir -p temp output logs

# Check .env file
if [ ! -f ".env" ]; then
    echo ""
    echo "⚠️  WARNING: .env file not found!"
    echo "Create .env with your API keys:"
    echo ""
    cat << 'EOF'
# Required API Keys
GEMINI_API_KEY=your_gemini_api_key_here

# TTS Settings (Gemini is recommended - realistic voices, cheap)
TTS_PROVIDER=gemini

# Optional APIs
REPLICATE_API_TOKEN=your_replicate_token
MUSICGPT_API_KEY=your_musicgpt_key

# Logging
LOG_LEVEL=info
EOF
    echo ""
fi

echo ""
echo "=========================================="
echo "   ✅ Setup Complete!"
echo "=========================================="
echo ""
echo "Next steps:"
echo "1. Edit .env file: nano .env"
echo "2. Start services: pm2 start ecosystem.config.js"
echo "3. Save PM2 config: pm2 save"
echo "4. Enable startup: pm2 startup"
echo "5. View logs: pm2 logs"
echo ""
echo "📝 Note: Using Gemini TTS (no local TTS server needed!)"
echo ""
