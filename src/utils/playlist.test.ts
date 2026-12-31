import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveTitleFromSource,
  detectMediaKind,
  formatDuration,
  formatFileSize,
  getFormatLabel,
  getNextQueueIndex,
  parseM3uPlaylist,
  shouldLoopAB,
  validateStreamUrl,
} from './playlist';

test('detects media kinds and clean titles across video/audio formats', () => {
  assert.equal(detectMediaKind('clip.mkv'), 'video');
  assert.equal(detectMediaKind('track.flac'), 'audio');
  assert.equal(detectMediaKind('stream', 'audio/mpeg'), 'audio');
  assert.equal(getFormatLabel('https://cdn.example.com/live/master.m3u8'), 'HLS');
  assert.equal(getFormatLabel('movie.mp4'), 'MP4');
  assert.equal(deriveTitleFromSource('/media/My_Night-Drive.2026.mkv'), 'My Night Drive 2026');
});

test('validates and classifies cloud stream URLs', () => {
  assert.equal(validateStreamUrl('').valid, false);
  assert.equal(validateStreamUrl('ftp://invalid.test/file').valid, false);
  assert.equal(validateStreamUrl('not-a-url').valid, false);

  const hls = validateStreamUrl('https://example.com/live/channel.m3u8');
  assert.equal(hls.valid, true);
  assert.equal(hls.protocol, 'HLS (.m3u8)');
  assert.equal(hls.isLiveHint, true);

  const rtsp = validateStreamUrl('rtsp://camera.local:554/stream1');
  assert.equal(rtsp.valid, true);
  assert.equal(rtsp.protocol, 'RTSP / RTMP');
});

test('parses M3U playlists with EXTINF metadata', () => {
  const m3u = `#EXTM3U
#EXTINF:123,Ocean Horizon
https://example.com/ocean.m3u8
#EXTINF:-1,Ambient Radio
https://example.com/radio.mp3`;

  const entries = parseM3uPlaylist(m3u);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].title, 'Ocean Horizon');
  assert.equal(entries[0].duration, 123);
  assert.equal(entries[1].title, 'Ambient Radio');
});

test('formats durations, file sizes, queue transitions, and A-B loop bounds', () => {
  assert.equal(formatDuration(75), '01:15');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(formatFileSize(1536), '1.5 KB');
  assert.equal(formatFileSize(1048576 * 12), '12.0 MB');

  assert.equal(getNextQueueIndex(1, 3, 'off', false), 2);
  assert.equal(getNextQueueIndex(2, 3, 'off', false), -1);
  assert.equal(getNextQueueIndex(2, 3, 'all', false), 0);
  assert.equal(getNextQueueIndex(1, 3, 'one', false), 1);
  assert.notEqual(getNextQueueIndex(0, 3, 'off', true, 0.2), 0);

  assert.equal(shouldLoopAB(15, 10, 14), true);
  assert.equal(shouldLoopAB(12, 10, 14), false);
  assert.equal(shouldLoopAB(12, 10, null), false);
});
