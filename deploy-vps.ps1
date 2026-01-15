#!/usr/bin/env pwsh
# VIF Bot - VPS Deployment Script
# Deploy to: 51.79.212.54

$VPS_IP = "51.79.212.54"
$VPS_USER = "root"  # Change if different
$REMOTE_DIR = "/opt/vif"

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "   VIF Bot - VPS Deployment" -ForegroundColor Cyan
Write-Host "   Target: $VPS_IP" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

# Files to exclude from upload
$EXCLUDE = @(
    "node_modules",
    ".wwebjs_auth",
    ".wwebjs_cache", 
    "temp",
    "output",
    "logs",
    "*.log",
    "tts-api/piper",
    "tts-api/models"
)

Write-Host "[1/5] Creating deployment archive..." -ForegroundColor Yellow

# Create temp directory for deployment
$tempDir = ".\deploy_temp"
if (Test-Path $tempDir) { Remove-Item -Recurse -Force $tempDir }
New-Item -ItemType Directory -Path $tempDir | Out-Null

# Copy files excluding large directories
$excludePattern = $EXCLUDE -join "|"
Get-ChildItem -Path . -Exclude $EXCLUDE | Copy-Item -Destination $tempDir -Recurse -Force

# Create archive
Compress-Archive -Path "$tempDir\*" -DestinationPath ".\vif-deploy.zip" -Force
Remove-Item -Recurse -Force $tempDir

Write-Host "[2/5] Uploading to VPS..." -ForegroundColor Yellow
Write-Host "Run these commands manually:" -ForegroundColor Magenta
Write-Host ""
Write-Host "# 1. Upload archive to VPS:" -ForegroundColor Gray
Write-Host "scp vif-deploy.zip ${VPS_USER}@${VPS_IP}:/tmp/"
Write-Host ""
Write-Host "# 2. SSH into VPS:" -ForegroundColor Gray  
Write-Host "ssh ${VPS_USER}@${VPS_IP}"
Write-Host ""
Write-Host "# 3. Run these commands on VPS:" -ForegroundColor Gray
Write-Host @"

# Create directory and extract
mkdir -p $REMOTE_DIR
cd $REMOTE_DIR
unzip -o /tmp/vif-deploy.zip
rm /tmp/vif-deploy.zip

# Install Node.js if not installed
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs

# Install FFmpeg
apt-get install -y ffmpeg

# Install Piper TTS
mkdir -p tts-api/piper
cd tts-api/piper
wget https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz
tar -xzf piper_linux_x86_64.tar.gz
rm piper_linux_x86_64.tar.gz
cd ../..

# Download voice model
mkdir -p tts-api/models
cd tts-api/models
wget https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx
wget https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json
cd ../..

# Install dependencies
npm install

# Install PM2 globally
npm install -g pm2

# Setup environment
cp .env.example .env  # or create new .env
nano .env  # Edit your API keys

# Start with PM2
pm2 start ecosystem.config.js
pm2 save
pm2 startup

# View logs
pm2 logs
"@

Write-Host ""
Write-Host "==========================================" -ForegroundColor Green
Write-Host "   Archive created: vif-deploy.zip" -ForegroundColor Green
Write-Host "==========================================" -ForegroundColor Green
