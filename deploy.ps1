#!/usr/bin/env pwsh
# VIF Bot Deployment Script - TTS Provider Selection

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "   VIF Bot Deployment - Choose TTS Mode" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "[1] FREE Mode (Self-hosted Piper TTS) - NO BILLS!" -ForegroundColor Green
Write-Host "[2] PAID Mode (Gemini TTS) - Uses Google API credits" -ForegroundColor Yellow
Write-Host "[3] AUTO Mode (Try Piper first, fallback to Gemini)" -ForegroundColor Blue
Write-Host ""

$choice = Read-Host "Chagua (1/2/3)"

switch ($choice) {
    "1" {
        Write-Host "`nSetting TTS_PROVIDER=piper" -ForegroundColor Green
        $env:TTS_PROVIDER = "piper"
        
        Write-Host "Starting TTS Server and Bot..." -ForegroundColor Cyan
        pm2 start ecosystem.config.js
    }
    "2" {
        Write-Host "`nSetting TTS_PROVIDER=gemini" -ForegroundColor Yellow
        $env:TTS_PROVIDER = "gemini"
        
        Write-Host "Starting Bot only (no local TTS needed)..." -ForegroundColor Cyan
        pm2 start ecosystem.config.js --only vif-bot
    }
    "3" {
        Write-Host "`nSetting TTS_PROVIDER=auto" -ForegroundColor Blue
        $env:TTS_PROVIDER = "auto"
        
        Write-Host "Starting TTS Server and Bot..." -ForegroundColor Cyan
        pm2 start ecosystem.config.js
    }
    default {
        Write-Host "Invalid choice!" -ForegroundColor Red
        exit 1
    }
}

Write-Host ""
Write-Host "==========================================" -ForegroundColor Green
Write-Host "   DEPLOYMENT COMPLETE!" -ForegroundColor Green
Write-Host "==========================================" -ForegroundColor Green
pm2 list

Write-Host ""
Write-Host "Commands:" -ForegroundColor Cyan
Write-Host "  pm2 logs vif-bot    - View bot logs"
Write-Host "  pm2 logs vif-tts    - View TTS logs"
Write-Host "  pm2 stop all        - Stop all"
Write-Host "  pm2 restart all     - Restart all"
Write-Host "  pm2 save            - Save PM2 config"
Write-Host "  pm2 startup         - Enable auto-start on boot"
Write-Host "==========================================" -ForegroundColor Cyan
