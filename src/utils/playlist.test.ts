import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveTitleFromSource,
  detectMediaKind,
  findActiveChapter,
  formatDuration,
  formatFileSize,
  getFormatLabel,
  getMediaResumeKey,
  getNextQueueIndex,
  parseM3uPlaylist,
  reorderQueue,
  sanitizePersistedQueue,
  shouldLoopAB,
  shouldUseCorsForSource,
  validateStreamUrl,
} from './playlist';
import { getResumeTimeForItem, upsertResumeEntry } from './persistence';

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

test('reorders queue immutably, resolves active chapters, and sanitizes persisted queue', () => {
  const reordered = reorderQueue(['a', 'b', 'c', 'd'], 0, 2);
  assert.deepEqual(reordered, ['b', 'c', 'a', 'd']);
  assert.deepEqual(reorderQueue(['a', 'b'], -1, 1), ['a', 'b']);

  const chapters = [
    { id: 'c1', index: 1, title: 'Intro', startTime: 0, endTime: 30 },
    { id: 'c2', index: 2, title: 'Main Act', startTime: 30, endTime: 120 },
  ];
  assert.equal(findActiveChapter(chapters, 5)?.id, 'c1');
  assert.equal(findActiveChapter(chapters, 45)?.id, 'c2');

  const cleaned = sanitizePersistedQueue([
    { id: '1', title: 'Blob Clip', url: 'blob:http://localhost/123', kind: 'video', sourceType: 'local', duration: 10, formatLabel: 'MP4', addedAt: 1 },
    { id: '2', title: 'Native Movie', url: 'file:///C:/Videos/movie.mkv', kind: 'video', sourceType: 'local', duration: 120, formatLabel: 'MKV', addedAt: 2 },
  ]);
  assert.equal(cleaned.length, 1);
  assert.equal(cleaned[0].id, '2');
});

test('stores and clears per-file resume timestamps accurately', () => {
  const item = {
    sourceType: 'local' as const,
    url: 'file:///C:/Videos/clip.mkv',
    nativePath: 'C:\\Videos\\clip.mkv',
    title: 'clip',
    fileSize: '50 MB',
  };
  let map = upsertResumeEntry({}, item, 142, 600, 1000);
  assert.equal(getResumeTimeForItem(map, item), 142);
  assert.ok(getMediaResumeKey(item).startsWith('path:'));

  // Near end clears resume marker
  map = upsertResumeEntry(map, item, 598, 600, 2000);
  assert.equal(getResumeTimeForItem(map, item), 0);
});

test('determines CORS mode accurately for local, loopback, same-origin, and remote sources', () => {
  assert.equal(shouldUseCorsForSource('blob:http://localhost:3000/abc'), true);
  assert.equal(shouldUseCorsForSource('http://127.0.0.1:45210/stream?token=x'), true);
  assert.equal(shouldUseCorsForSource('file:///C:/Videos/movie.mkv', true), true);
  assert.equal(shouldUseCorsForSource('https://app.example.com/clip.mp4', false, 'https://app.example.com'), true);
  assert.equal(shouldUseCorsForSource('https://cdn.other.net/live/video.mp4', false, 'http://localhost:3000'), false);
});
