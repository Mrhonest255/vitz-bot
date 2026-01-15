# Start VIF Bot with Local TTS (100% FREE!)
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  VIF Bot - 100% FREE TTS Edition" -ForegroundColor Green
Write-Host "==========================================" -ForegroundColor Cyan

# Start Local Piper TTS Server in background
Write-Host "`nStarting Local Piper TTS Server..." -ForegroundColor Yellow
$ttsJob = Start-Process -NoNewWindow -PassThru -FilePath "node" -ArgumentList "$PSScriptRoot\tts-api\server.cjs"

# Wait for TTS server to start
Start-Sleep -Seconds 3

# Check if TTS is running
try {
    $health = Invoke-RestMethod -Uri "http://localhost:3004/health" -TimeoutSec 5
    Write-Host "✓ TTS Server running! Voices: $($health.voices -join ', ')" -ForegroundColor Green
} catch {
    Write-Host "✗ TTS Server failed to start!" -ForegroundColor Red
    exit 1
}

# Start main bot
Write-Host "`nStarting WhatsApp Bot..." -ForegroundColor Yellow
& npm start

# Cleanup on exit
Stop-Process -Id $ttsJob.Id -Force -ErrorAction SilentlyContinue
