/**
 * How long an mp3 plays, read from its frame headers (no decoding). YarnGPT returns audio without
 * word timings, so captions for Nigerian-language clips are spread over the audio's length.
 *
 * Reads the Xing/Info or VBRI header when there is one (exact for variable bit rates); otherwise
 * assumes a constant bit rate from the first frame. Returns null for anything that isn't MPEG
 * audio layer III.
 */
const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

function u32(b: Uint8Array, i: number) {
  return ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
}
function tag(b: Uint8Array, i: number) {
  return String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
}

export function mp3Seconds(bytes: Uint8Array): number | null {
  let offset = 0;
  // ID3v2 tag: 10-byte header, a syncsafe size, and an optional 10-byte footer
  if (bytes.length > 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    offset = 10 + size + (bytes[5] & 0x10 ? 10 : 0);
  }
  // The first frame sync (11 set bits)
  while (offset + 4 < bytes.length && !(bytes[offset] === 0xff && (bytes[offset + 1] & 0xe0) === 0xe0)) offset++;
  if (offset + 4 >= bytes.length) return null;
  const b1 = bytes[offset + 1];
  const b2 = bytes[offset + 2];
  const b3 = bytes[offset + 3];
  const version = (b1 >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
  const layer = (b1 >> 1) & 3; // 1 = layer III
  if (version === 1 || layer !== 1) return null;
  const bitrate = (version === 3 ? BITRATES_V1_L3 : BITRATES_V2_L3)[(b2 >> 4) & 15];
  const sampleRate = SAMPLE_RATES[version]?.[(b2 >> 2) & 3];
  if (!bitrate || !sampleRate) return null;
  const mono = (b3 >> 6) === 3;
  const samplesPerFrame = version === 3 ? 1152 : 576;

  // Xing / Info (VBR and LAME CBR): after the side information
  const side = version === 3 ? (mono ? 17 : 32) : mono ? 9 : 17;
  const x = offset + 4 + side;
  if (x + 12 <= bytes.length && (tag(bytes, x) === "Xing" || tag(bytes, x) === "Info")) {
    const flags = u32(bytes, x + 4);
    if (flags & 1) {
      const frames = u32(bytes, x + 8);
      if (frames > 0) return round((frames * samplesPerFrame) / sampleRate);
    }
  }
  // VBRI (Fraunhofer): 32 bytes after the frame header
  const vb = offset + 4 + 32;
  if (vb + 18 <= bytes.length && tag(bytes, vb) === "VBRI") {
    const frames = u32(bytes, vb + 14);
    if (frames > 0) return round((frames * samplesPerFrame) / sampleRate);
  }
  return round(((bytes.length - offset) * 8) / (bitrate * 1000));
}

const round = (n: number) => Math.round(n * 100) / 100;
