@echo off
echo Starting VIF Bot with Local TTS (100%% FREE!)
echo =========================================

:: Start Local Piper TTS Server in background
echo Starting Local Piper TTS Server...
start /B node "%~dp0tts-api\server.cjs" > tts_server.log 2>&1

:: Wait for TTS server to start
timeout /t 3 /nobreak > nul

:: Start main bot
echo Starting WhatsApp Bot...
node "%~dp0src\index.js"
