/**
 * List Available Gemini Models
 * Run: node list-models.js
 */

import axios from 'axios';
import dotenv from 'dotenv';

dotenv.config();

const API_KEY = process.env.GEMINI_API_KEY || 'AIzaSyDw3aadZrztGiybGR-dxALIDleuXQcSI9c';
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

console.log('==========================================');
console.log('📋 LISTING AVAILABLE GEMINI MODELS');
console.log('==========================================');
console.log('');

async function listModels() {
  try {
    const url = `${API_BASE}/models?key=${API_KEY}`;
    
    const response = await axios.get(url, { timeout: 30000 });
    
    console.log('Available Models:\n');
    
    const models = response.data.models || [];
    
    // Filter for video-related models
    const videoModels = models.filter(m => 
      m.name.toLowerCase().includes('veo') || 
      m.name.toLowerCase().includes('video') ||
      m.supportedGenerationMethods?.includes('generateVideo') ||
      m.supportedGenerationMethods?.includes('predictLongRunning')
    );
    
    if (videoModels.length > 0) {
      console.log('🎬 VIDEO MODELS:');
      console.log('================');
      videoModels.forEach(model => {
        console.log(`  - ${model.name}`);
        console.log(`    Description: ${model.description || 'N/A'}`);
        console.log(`    Methods: ${model.supportedGenerationMethods?.join(', ') || 'N/A'}`);
        console.log('');
      });
    } else {
      console.log('⚠️ No video models found in the list.');
      console.log('');
    }
    
    console.log('📝 ALL MODELS:');
    console.log('==============');
    models.forEach(model => {
      console.log(`  - ${model.name}`);
      console.log(`    Methods: ${model.supportedGenerationMethods?.join(', ') || 'N/A'}`);
    });
    console.log('');
    
    // Check for veo specifically
    console.log('');
    console.log('🔍 Searching for veo or imagen models...');
    const veoModels = models.filter(m => 
      m.name.toLowerCase().includes('veo') || 
      m.name.toLowerCase().includes('imagen')
    );
    
    if (veoModels.length > 0) {
      console.log('Found:');
      veoModels.forEach(m => console.log(`  - ${m.name}`));
    } else {
      console.log('No veo/imagen models found in ListModels response.');
      console.log('Note: Veo models might require Vertex AI or different endpoint.');
    }
    
  } catch (error) {
    console.log('❌ ERROR:');
    console.log('   Status:', error.response?.status);
    console.log('   Message:', error.message);
    if (error.response?.data) {
      console.log('   Response:', JSON.stringify(error.response.data, null, 2));
    }
  }
}

listModels();
