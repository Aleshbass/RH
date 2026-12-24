/**
 * Checks for how Joy's clips are delivered (no network):
 *   npx tsx scripts/care-clip-delivery.test.ts
 */
import assert from 'node:assert/strict'
import { fastClipUrl, pickClipQuality } from '../lib/care/clips/delivery'

const HLS = 'https://res.cloudinary.com/dubeogufg/video/upload/sp_auto/v1797578004/rehabify-care/clips/ns8thaa0hqscnhrqxwtn1y7ays8mb6aw.m3u8'

// Cloudinary HLS → one progressive file at the chosen quality
assert.equal(
  fastClipUrl(HLS, '540'),
  'https://res.cloudinary.com/dubeogufg/video/upload/c_scale,w_540,q_auto:good/v1797578004/rehabify-care/clips/ns8thaa0hqscnhrqxwtn1y7ays8mb6aw.mp4',
)
assert.equal(
  fastClipUrl(HLS, '360'),
  'https://res.cloudinary.com/dubeogufg/video/upload/c_scale,w_360,q_auto:good/v1797578004/rehabify-care/clips/ns8thaa0hqscnhrqxwtn1y7ays8mb6aw.mp4',
)
assert.equal(fastClipUrl(HLS, 'audio'), 'https://res.cloudinary.com/dubeogufg/video/upload/v1797578004/rehabify-care/clips/ns8thaa0hqscnhrqxwtn1y7ays8mb6aw.m4a')
// No transformation segment, or several, still works
assert.equal(
  fastClipUrl('https://res.cloudinary.com/c/video/upload/v12/a/b.m3u8', '360'),
  'https://res.cloudinary.com/c/video/upload/c_scale,w_360,q_auto:good/v12/a/b.mp4',
)
assert.equal(
  fastClipUrl('https://res.cloudinary.com/c/video/upload/sp_auto/pg_1/v12/a/b.m3u8?x=1', 'audio'),
  'https://res.cloudinary.com/c/video/upload/v12/a/b.m4a',
)
// Other hosts keep HLS
assert.equal(fastClipUrl('https://customer-abc.cloudflarestream.com/xyz/manifest/video.m3u8', '540'), null)
assert.equal(fastClipUrl('https://physioaroundme.com/care-e2e-broken.m3u8', '360'), null)
assert.equal(fastClipUrl('https://res.cloudinary.com/c/video/upload/v12/a/b.mp4', '360'), null)

// Quality: 540p normally, 360p when slow or saving data, voice only in "Sound and picture"
assert.equal(pickClipQuality('standard'), '540')
assert.equal(pickClipQuality('standard', { effectiveType: '4g', downlink: 10 }), '540')
assert.equal(pickClipQuality('standard', { effectiveType: '3g' }), '360')
assert.equal(pickClipQuality('standard', { effectiveType: '4g', downlink: 0.9 }), '360')
assert.equal(pickClipQuality('standard', { saveData: true }), '360')
assert.equal(pickClipQuality('low', { effectiveType: '4g' }), '360')
assert.equal(pickClipQuality('audio'), 'audio')
assert.equal(pickClipQuality('text'), null)

console.log('care clip delivery: all checks passed')
