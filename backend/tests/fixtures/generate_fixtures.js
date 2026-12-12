import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function createWavBuffer(durationSeconds, sampleRate = 16000) {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = Math.floor(durationSeconds * byteRate);
  const buffer = Buffer.alloc(44 + dataSize);

  // RIFF chunk descriptor
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);

  // fmt sub-chunk
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);          // Subchunk1Size (16 for PCM)
  buffer.writeUInt16LE(1, 20);           // AudioFormat (1 for PCM)
  buffer.writeUInt16LE(numChannels, 22); // NumChannels (1)
  buffer.writeUInt32LE(sampleRate, 24);  // SampleRate (16000)
  buffer.writeUInt32LE(byteRate, 28);    // ByteRate (32000)
  buffer.writeUInt16LE(blockAlign, 32);  // BlockAlign (2)
  buffer.writeUInt16LE(bitsPerSample, 34);// BitsPerSample (16)

  // data sub-chunk
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  // data buffer is initialized to zeros (silence)

  return buffer;
}

// 1. Silent WAV (3 seconds)
const silentWav = createWavBuffer(3);
fs.writeFileSync(path.join(__dirname, 'silent.wav'), silentWav);

// 2. Synthetic two-speaker 30s placeholder WAV
const twoSpeaker30s = createWavBuffer(30);
fs.writeFileSync(path.join(__dirname, 'two_speaker_30s.wav'), twoSpeaker30s);

// 3. Corrupt file
fs.writeFileSync(path.join(__dirname, 'corrupt.bin'), Buffer.from('NOT_A_VALID_AUDIO_CONTAINER_OR_BITSTREAM'));

// 4. Oversize file (> 25 MB)
const oversizeHeader = Buffer.from('RIFF....WAVE');
const oversizeFile = path.join(__dirname, 'oversize.webm');
const fd = fs.openSync(oversizeFile, 'w');
fs.writeSync(fd, oversizeHeader);
// truncate/extend file to 26MB
fs.ftruncateSync(fd, 26 * 1024 * 1024);
fs.closeSync(fd);

console.log('Fixtures generated successfully.');
