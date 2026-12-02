const https = require('https');
const { IMAGEKIT_PRIVATE_KEY } = require('../config');
const { requireAdmin } = require('../middleware/auth');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

function uploadToImageKit(imageData, fileName) {
  return new Promise((resolve, reject) => {
    const auth = Buffer.from(`${IMAGEKIT_PRIVATE_KEY}:`).toString('base64');
    const payload = JSON.stringify({
      file: imageData,
      fileName,
      useUniqueFileName: true,
      folder: '/roninlife'
    });

    const request = https.request({
      hostname: 'upload.imagekit.io',
      path: '/api/v1/files/upload',
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: 30000
    }, response => {
      let responseBody = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { responseBody += chunk; });
      response.on('end', () => {
        let result;
        try {
          result = JSON.parse(responseBody);
        } catch {
          return reject(new Error('ImageKit returned an unreadable response.'));
        }

        if (response.statusCode < 200 || response.statusCode >= 300 || !result.url) {
          return reject(new Error(result.message || 'ImageKit could not upload this image.'));
        }
        resolve(result.url);
      });
    });

    request.on('timeout', () => request.destroy(new Error('ImageKit upload timed out.')));
    request.on('error', reject);
    request.end(payload);
  });
}

async function handleUploadRoutes(req, res, pathname, body, sendJson) {
  if (req.method !== 'POST' || pathname !== '/api/uploads/imagekit') return false;

  if (!(await requireAdmin(req))) {
    return sendJson(res, 401, { error: 'Unauthorized: Author session required.' });
  }
  if (!IMAGEKIT_PRIVATE_KEY) {
    return sendJson(res, 503, { error: 'ImageKit uploads are not configured on the server.' });
  }

  const { imageData, fileName } = body || {};
  const match = typeof imageData === 'string'
    ? imageData.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/)
    : null;
  if (!match || !ALLOWED_IMAGE_TYPES.has(match[1])) {
    return sendJson(res, 400, { error: 'Choose a supported JPEG, PNG, WebP, GIF, or AVIF image.' });
  }

  const imageBytes = Buffer.from(match[2], 'base64');
  if (!imageBytes.length || imageBytes.length > MAX_IMAGE_BYTES) {
    return sendJson(res, 400, { error: 'Images must be 5MB or smaller.' });
  }

  const safeFileName = String(fileName || 'roninlife-image')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .slice(0, 100);

  try {
    const url = await uploadToImageKit(imageData, safeFileName);
    return sendJson(res, 200, { success: true, url });
  } catch (error) {
    console.error('ImageKit upload failed:', error.message);
    return sendJson(res, 502, { error: error.message });
  }
}

module.exports = { handleUploadRoutes };
