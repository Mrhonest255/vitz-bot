#!/bin/bash

# VIF Video Generator Bot - Installation Script
# Run with: bash install.sh

set -e

echo "╔═══════════════════════════════════════════════════════════════╗"
echo "║           VIF Video Generator Bot - Installer                 ║"
echo "╚═══════════════════════════════════════════════════════════════╝"
echo ""

# Check if running as root
if [ "$EUID" -eq 0 ]; then
    echo "⚠️  Please do not run as root. Use a regular user."
    exit 1
fi

# Check Node.js
echo "Checking Node.js..."
if command -v node &> /dev/null; then
    NODE_VERSION=$(node -v)
    echo "✓ Node.js found: $NODE_VERSION"
else
    echo "❌ Node.js not found. Installing..."
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt-get install -y nodejs
    echo "✓ Node.js installed: $(node -v)"
fi

# Check FFmpeg
echo ""
echo "Checking FFmpeg..."
if command -v ffmpeg &> /dev/null; then
    FFMPEG_VERSION=$(ffmpeg -version | head -1)
    echo "✓ FFmpeg found: $FFMPEG_VERSION"
else
    echo "❌ FFmpeg not found. Installing..."
    sudo apt-get update
    sudo apt-get install -y ffmpeg
    echo "✓ FFmpeg installed"
fi

# Install npm dependencies
echo ""
echo "Installing npm dependencies..."
npm install

# Create directories
echo ""
echo "Creating directories..."
mkdir -p temp output sessions logs assets/music

# Setup environment file
echo ""
if [ ! -f .env ]; then
    echo "Creating .env file from template..."
    cp .env.example .env
    echo "✓ .env file created"
    echo ""
    echo "⚠️  Please edit .env file and add your API keys:"
    echo "   nano .env"
else
    echo "✓ .env file already exists"
fi

# Create systemd service (optional)
echo ""
read -p "Create systemd service for auto-start? (y/n) " -n 1 -r
echo ""
if [[ $REPLY =~ ^[Yy]$ ]]; then
    SERVICE_FILE="/etc/systemd/system/vif.service"
    CURRENT_DIR=$(pwd)
    CURRENT_USER=$(whoami)
    
    sudo tee $SERVICE_FILE > /dev/null << EOF
[Unit]
Description=VIF Video Generator Bot
After=network.target

[Service]
Type=simple
User=$CURRENT_USER
WorkingDirectory=$CURRENT_DIR
ExecStart=/usr/bin/node src/index.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

    sudo systemctl daemon-reload
    sudo systemctl enable vif
    echo "✓ Systemd service created"
    echo "  Start with: sudo systemctl start vif"
    echo "  View logs: sudo journalctl -u vif -f"
fi

echo ""
echo "╔═══════════════════════════════════════════════════════════════╗"
echo "║                    Installation Complete!                      ║"
echo "╚═══════════════════════════════════════════════════════════════╝"
echo ""
echo "Next steps:"
echo "1. Edit .env file with your API keys: nano .env"
echo "2. Start the bot: npm start"
echo "3. Scan QR code with WhatsApp (if using WhatsApp mode)"
echo ""
echo "Commands:"
echo "  npm start       - Start bot (based on BOT_MODE)"
echo "  npm run whatsapp - Start WhatsApp bot only"
echo "  npm run telegram - Start Telegram bot only"
echo ""
