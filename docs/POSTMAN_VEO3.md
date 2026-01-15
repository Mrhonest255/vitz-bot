# Gemini Veo 3 API - Postman Testing Guide

## API Key
```
AIzaSyDw3aadZrztGiybGR-dxALIDleuXQcSI9c
```

---

## 1. Generate Video (Start Generation)

**Method:** `POST`

**URL:**
```
https://generativelanguage.googleapis.com/v1beta/models/veo-3.0-generate-preview:predictLongRunning?key=AIzaSyDw3aadZrztGiybGR-dxALIDleuXQcSI9c
```

**Headers:**
```
Content-Type: application/json
```

**Body (raw JSON):**
```json
{
  "instances": [
    {
      "prompt": "A cinematic shot of a woman walking through a sunlit garden at golden hour, soft focus, shallow depth of field, peaceful mood"
    }
  ],
  "parameters": {
    "aspectRatio": "16:9",
    "personGeneration": "allow_adult",
    "durationSeconds": 6,
    "enhancePrompt": true
  }
}
```

**Response (Success):**
```json
{
  "name": "operations/generate-video-xyz123",
  "metadata": {
    "@type": "type.googleapis.com/google.cloud.aiplatform.v1.GenerateVideoOperationMetadata"
  }
}
```

---

## 2. Check Video Status (Poll)

**Method:** `GET`

**URL:**
```
https://generativelanguage.googleapis.com/v1beta/operations/{OPERATION_NAME}?key=AIzaSyDw3aadZrztGiybGR-dxALIDleuXQcSI9c
```

Replace `{OPERATION_NAME}` with the `name` from step 1.

**Response (In Progress):**
```json
{
  "name": "operations/generate-video-xyz123",
  "done": false
}
```

**Response (Complete):**
```json
{
  "name": "operations/generate-video-xyz123",
  "done": true,
  "response": {
    "generatedVideos": [
      {
        "video": {
          "uri": "https://storage.googleapis.com/...",
          "mimeType": "video/mp4"
        }
      }
    ]
  }
}
```

---

## 3. Alternative: Using Vertex AI Endpoint

**URL:**
```
https://us-central1-aiplatform.googleapis.com/v1/projects/YOUR_PROJECT_ID/locations/us-central1/publishers/google/models/veo-3.0-generate-preview:predictLongRunning
```

**Headers:**
```
Authorization: Bearer YOUR_ACCESS_TOKEN
Content-Type: application/json
```

---

## Postman Collection Import

Create a new collection in Postman with these requests to test.

### Quick Test Steps:
1. Open Postman
2. Create new POST request
3. Paste URL with your API key
4. Set Body to raw JSON
5. Paste the body JSON
6. Click Send
7. Copy the operation name from response
8. Create GET request with operation name
9. Poll until `done: true`
10. Download video from URI

---

## cURL Commands (Alternative)

### Start Generation:
```bash
curl -X POST \
  "https://generativelanguage.googleapis.com/v1beta/models/veo-3.0-generate-preview:predictLongRunning?key=AIzaSyDw3aadZrztGiybGR-dxALIDleuXQcSI9c" \
  -H "Content-Type: application/json" \
  -d '{
    "instances": [{"prompt": "A woman walking in a garden at sunset"}],
    "parameters": {"aspectRatio": "16:9", "durationSeconds": 6}
  }'
```

### Check Status:
```bash
curl "https://generativelanguage.googleapis.com/v1beta/operations/OPERATION_NAME?key=AIzaSyDw3aadZrztGiybGR-dxALIDleuXQcSI9c"
```
