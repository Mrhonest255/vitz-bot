# VIF Deployment Guide

This guide covers deploying VIF Video Generator Bot on a production VPS.

## Prerequisites

- VPS with Ubuntu 20.04+ or Debian 11+
- Minimum 4GB RAM (8GB recommended)
- 20GB+ storage
- Root or sudo access

## Step 1: Server Setup

### Update System

```bash
sudo apt update && sudo apt upgrade -y
```

### Install Node.js 20.x

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node --version  # Should show v20.x.x
```

### Install FFmpeg

```bash
sudo apt install -y ffmpeg
ffmpeg -version
```

### Install PM2 (Process Manager)

```bash
sudo npm install -g pm2
```

## Step 2: Application Setup

### Create App User (Recommended)

```bash
sudo useradd -m -s /bin/bash vifbot
sudo su - vifbot
```

### Clone/Upload Application

```bash
cd /home/vifbot
# Upload your files or:
git clone https://github.com/your-repo/vif.git
cd vif
```

### Install Dependencies

```bash
npm install --production
```

### Configure Environment

```bash
cp .env.example .env
nano .env
```

Edit the `.env` file:

```env
NODE_ENV=production
PORT=3003

# Your Gemini API key
GEMINI_API_KEY=your_key_here

# Bot mode
BOT_MODE=whatsapp

# For Telegram (if using)
TELEGRAM_BOT_TOKEN=your_token_here
```

### Create Required Directories

```bash
mkdir -p temp output sessions logs assets/music
chmod 755 temp output sessions logs
```

## Step 3: Start with PM2

### Start Application

```bash
pm2 start ecosystem.config.cjs --only vif-bot --env production
```

Or start specific bot:

```bash
# WhatsApp only
pm2 start ecosystem.config.cjs --only vif-whatsapp --env production

# Telegram only
pm2 start ecosystem.config.cjs --only vif-telegram --env production
```

### Enable Auto-Start

```bash
pm2 startup
# Run the command it outputs
pm2 save
```

### View Logs

```bash
pm2 logs vif-bot
pm2 logs vif-whatsapp
```

### Monitor

```bash
pm2 monit
```

## Step 4: Firewall Setup

### UFW (Ubuntu)

```bash
sudo ufw allow ssh
sudo ufw allow 3003/tcp  # If exposing HTTP API
sudo ufw enable
```

## Step 5: Nginx Reverse Proxy (Optional)

If you want to expose an HTTP API or webhook:

### Install Nginx

```bash
sudo apt install -y nginx
```

### Configure

```bash
sudo nano /etc/nginx/sites-available/vif
```

```nginx
server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass http://127.0.0.1:3003;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_cache_bypass $http_upgrade;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/vif /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

### SSL with Certbot

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com
```

## Step 6: Monitoring & Maintenance

### Setup Log Rotation

```bash
sudo nano /etc/logrotate.d/vif
```

```
/home/vifbot/vif/logs/*.log {
    daily
    missingok
    rotate 14
    compress
    delaycompress
    notifempty
    create 640 vifbot vifbot
    sharedscripts
    postrotate
        pm2 reloadLogs
    endscript
}
```

### Disk Space Monitoring

Create cleanup cron job:

```bash
crontab -e
```

Add:

```
# Clean old files every hour
0 * * * * cd /home/vifbot/vif && /usr/bin/node src/scripts/cleanup.js >> logs/cleanup.log 2>&1
```

### Health Check Script

Create `/home/vifbot/vif/healthcheck.sh`:

```bash
#!/bin/bash

# Check if PM2 process is running
if ! pm2 list | grep -q "vif-bot.*online"; then
    echo "VIF bot is not running. Restarting..."
    pm2 restart vif-bot
    
    # Optional: Send alert
    # curl -X POST "https://your-webhook.com/alert" -d "VIF bot restarted"
fi

# Check disk space
DISK_USAGE=$(df -h /home/vifbot/vif | tail -1 | awk '{print $5}' | sed 's/%//')
if [ "$DISK_USAGE" -gt 80 ]; then
    echo "Disk usage is $DISK_USAGE%. Running cleanup..."
    cd /home/vifbot/vif && node src/scripts/cleanup.js
fi
```

```bash
chmod +x /home/vifbot/vif/healthcheck.sh
```

Add to cron:

```bash
*/5 * * * * /home/vifbot/vif/healthcheck.sh >> /home/vifbot/vif/logs/health.log 2>&1
```

## Common Operations

### Restart Bot

```bash
pm2 restart vif-bot
```

### View Real-time Logs

```bash
pm2 logs vif-bot --lines 100
```

### Update Application

```bash
cd /home/vifbot/vif
git pull
npm install
pm2 restart vif-bot
```

### Reset WhatsApp Session

```bash
pm2 stop vif-whatsapp
rm -rf sessions/whatsapp
pm2 start vif-whatsapp
# Scan new QR code
pm2 logs vif-whatsapp
```

### Check Resource Usage

```bash
pm2 monit
htop
df -h
```

## Troubleshooting

### Bot Not Starting

1. Check logs: `pm2 logs vif-bot --lines 50`
2. Verify environment: `cat .env`
3. Check Node.js: `node --version`
4. Check permissions: `ls -la`

### WhatsApp Disconnects

1. Check internet connectivity
2. Reset session if needed
3. Ensure only one instance is running

### Out of Memory

1. Increase swap:
```bash
sudo fallocate -l 4G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

2. Adjust PM2 memory limit in ecosystem.config.cjs

### FFmpeg Errors

1. Verify installation: `ffmpeg -version`
2. Check temp directory permissions
3. Ensure enough disk space

## Security Best Practices

1. **Run as non-root user**
2. **Keep API keys in .env** (not in code)
3. **Use firewall** (UFW)
4. **Enable fail2ban** for SSH
5. **Regular updates**: `sudo apt update && sudo apt upgrade`
6. **Backup sessions** directory regularly
7. **Monitor logs** for suspicious activity

## Performance Optimization

### For High Load

1. **Use Redis** for job queue
2. **Increase file descriptors**:
```bash
echo "vifbot soft nofile 65535" | sudo tee -a /etc/security/limits.conf
echo "vifbot hard nofile 65535" | sudo tee -a /etc/security/limits.conf
```

3. **Optimize Node.js**:
```bash
# In ecosystem.config.cjs
node_args: '--max-old-space-size=4096'
```

4. **Use SSD storage** for temp files

## Your VPS Details

Based on your specifications:
- **IP**: 1.79.212.54
- **Port**: 3003 (main app)
- **Ports 3001, 3002**: Already in use (as mentioned)

Make sure to use port 3003 as configured in .env.
