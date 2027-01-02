import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAudioTrackLabel,
  formatChannelLayout,
  getNextAudioTrack,
  pickPreferredAudioTrack,
} from './audioTracks';

test('formats channel layouts concisely', () => {
  assert.equal(formatChannelLayout(1), 'Mono');
  assert.equal(formatChannelLayout(2), 'Stereo');
  assert.equal(formatChannelLayout(6), '5.1');
  assert.equal(formatChannelLayout(8), '7.1');
  assert.equal(formatChannelLayout(4), '4ch');
  assert.equal(formatChannelLayout(undefined), '');
});

test('formats VLC-style multi-audio track labels without redundant lang/title', () => {
  assert.equal(
    formatAudioTrackLabel({
      order: 1,
      language: 'en',
      title: 'English Commentary',
      codec: 'aac',
      channels: 2,
      isDefault: true,
    }),
    'Track 1 · EN · English Commentary · (AAC · Stereo) · Default'
  );
  assert.equal(
    formatAudioTrackLabel({
      order: 2,
      language: 'ja',
      title: 'JA',
      codec: 'ac3',
      channels: 6,
    }),
    'Track 2 · JA · (AC3 · 5.1)'
  );
});

test('selects preferred default audio track and cycles tracks like VLC', () => {
  const tracks = [
    { id: 'a1', index: 1, label: 'Track 1 · JA · (AC3 · 5.1)' },
    { id: 'a2', index: 2, label: 'Track 2 · EN · (AAC · Stereo)', isDefault: true },
    { id: 'a3', index: 3, label: 'Track 3 · ES · (AAC · Stereo)' },
  ];

  assert.equal(pickPreferredAudioTrack(tracks)?.id, 'a2');
  assert.equal(pickPreferredAudioTrack([]), null);

  assert.equal(getNextAudioTrack(tracks, 'a1')?.id, 'a2');
  assert.equal(getNextAudioTrack(tracks, 'a2')?.id, 'a3');
  assert.equal(getNextAudioTrack(tracks, 'a3')?.id, 'a1');
  assert.equal(getNextAudioTrack(tracks, null)?.id, 'a1');
  assert.equal(getNextAudioTrack([tracks[0]], 'a1')?.id, 'a1');
  assert.equal(getNextAudioTrack([], null), null);
});
