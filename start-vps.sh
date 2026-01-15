#!/bin/bash

# ========================================
# VIF Video Bot - VPS Quick Start Script
# ========================================
# VPS: 1.79.212.54
# Port: 3003 (3001 & 3002 tayari zimetumika)
# ========================================

set -e

echo ""
echo "╔═══════════════════════════════════════════════════════════════╗"
echo "║           VIF Video Generator Bot - VPS Setup                 ║"
echo "║                                                               ║"
echo "║   VPS IP: 1.79.212.54                                         ║"
echo "║   Port: 3003                                                  ║"
echo "╚═══════════════════════════════════════════════════════════════╝"
echo ""

# Function to check if command exists
command_exists() {
    command -v "$1" >/dev/null 2>&1
}

# Check and install Node.js
echo "📦 Checking Node.js..."
if command_exists node; then
    NODE_VER=$(node -v)
    echo "   ✓ Node.js installed: $NODE_VER"
else
    echo "   ❌ Node.js not found. Installing..."
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt-get install -y nodejs
    echo "   ✓ Node.js installed: $(node -v)"
fi

# Check and install FFmpeg
echo ""
echo "🎬 Checking FFmpeg..."
if command_exists ffmpeg; then
    echo "   ✓ FFmpeg installed"
else
    echo "   ❌ FFmpeg not found. Installing..."
    sudo apt-get update
    sudo apt-get install -y ffmpeg
    echo "   ✓ FFmpeg installed"
fi

# Check and install PM2
echo ""
echo "⚙️  Checking PM2..."
if command_exists pm2; then
    echo "   ✓ PM2 installed"
else
    echo "   ❌ PM2 not found. Installing..."
    sudo npm install -g pm2
    echo "   ✓ PM2 installed"
fi

# Create directories
echo ""
echo "📁 Creating directories..."
mkdir -p temp output sessions logs assets/music
echo "   ✓ Directories created"

# Install npm packages
echo ""
echo "📦 Installing npm packages..."
npm install --production
echo "   ✓ Packages installed"

# Display configuration
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "📋 Configuration:"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "   VPS IP:        1.79.212.54"
echo "   Port:          3003"
echo "   Bot Mode:      WhatsApp"
echo "   Gemini API:    ✓ Configured"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# Start the bot
echo ""
echo "🚀 Starting VIF Bot..."
echo ""

# Stop any existing instance
pm2 delete vif-bot 2>/dev/null || true

# Start with PM2
pm2 start src/index.js --name vif-bot --time

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "✅ VIF Bot is now running!"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "📱 NEXT STEPS:"
echo "   1. Angalia QR code: pm2 logs vif-bot"
echo "   2. Scan QR code na WhatsApp yako"
echo "   3. Tuma: /help kupata maelekezo"
echo ""
echo "📋 COMMANDS:"
echo "   pm2 logs vif-bot     - Angalia logs"
echo "   pm2 restart vif-bot  - Restart bot"
echo "   pm2 stop vif-bot     - Simamisha bot"
echo "   pm2 monit            - Monitor bot"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# Show logs
echo ""
echo "📜 Showing logs (Ctrl+C to exit)..."
echo ""
pm2 logs vif-bot
