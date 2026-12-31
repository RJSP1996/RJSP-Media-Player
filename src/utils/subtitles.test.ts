import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSyncOffsetMs,
  findActiveCue,
  formatMsToTimestamp,
  parseAss,
  parseSrtOrVtt,
  parseSubtitleText,
  parseTimestampToMs,
  serializeSrt,
  serializeVtt,
  shiftSubtitleCue,
} from './subtitles';

test('parses SRT, VTT, and ASS timestamps to milliseconds', () => {
  assert.equal(parseTimestampToMs('00:01:23,456'), 83456);
  assert.equal(parseTimestampToMs('01:02.500'), 62500);
  assert.equal(parseTimestampToMs('1:00:05.25'), 3605250);
  assert.equal(Number.isNaN(parseTimestampToMs('bad-time')), true);
});

test('formats milliseconds to SRT and VTT timestamps', () => {
  assert.equal(formatMsToTimestamp(83456, 'srt'), '00:01:23,456');
  assert.equal(formatMsToTimestamp(83456, 'vtt'), '00:01:23.456');
  assert.equal(formatMsToTimestamp(-200, 'srt'), '00:00:00,000');
});

test('parses SRT blocks and strips HTML formatting tags', () => {
  const sample = `1
00:00:01,000 --> 00:00:04,500
<i>Hello world</i>

2
00:00:05,000 --> 00:00:08,000
Second line
continues here`;

  const cues = parseSrtOrVtt(sample);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, 'Hello world');
  assert.equal(cues[0].startMs, 1000);
  assert.equal(cues[1].text, 'Second line\ncontinues here');
});

test('parses WebVTT files skipping header and NOTE blocks', () => {
  const vtt = `WEBVTT

NOTE This is a comment

00:02.000 --> 00:05.250 align:center
Welcome aboard`;

  const cues = parseSrtOrVtt(vtt);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].startMs, 2000);
  assert.equal(cues[0].endMs, 5250);
  assert.equal(cues[0].text, 'Welcome aboard');
});

test('parses ASS Dialogue lines and strips override tags', () => {
  const ass = `[Script Info]
Title: Test
[Events]
Dialogue: 0,0:00:03.20,0:00:06.70,Default,,0,0,0,,{\\an8}Line one\\NLine two`;

  const cues = parseAss(ass);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].startMs, 3200);
  assert.equal(cues[0].text, 'Line one\nLine two');
  assert.equal(parseSubtitleText(ass, 'movie.ass').length, 1);
});

test('shifts cues, calculates sync offset, and finds active cue with offset', () => {
  const cues = [
    { id: '1', index: 1, startMs: 1000, endMs: 3000, text: 'First' },
    { id: '2', index: 2, startMs: 5000, endMs: 7000, text: 'Second' },
  ];

  // Positive delay (+1000ms) means First shows from 2s to 4s
  assert.equal(findActiveCue(cues, 1.5, 1000), null);
  assert.equal(findActiveCue(cues, 2.5, 1000)?.text, 'First');

  // Negative offset (-500ms) means First shows from 0.5s to 2.5s
  assert.equal(findActiveCue(cues, 0.7, -500)?.text, 'First');

  assert.equal(calculateSyncOffsetMs(5000, 6250), 1250);
  const clamped = shiftSubtitleCue(cues[0], -5000);
  assert.equal(clamped.startMs, 0);
  assert.equal(clamped.endMs, 2000);
});

test('serializes shifted SRT and VTT exports cleanly', () => {
  const cues = [{ id: '1', index: 1, startMs: 1000, endMs: 2500, text: 'Sync test' }];
  const srt = serializeSrt(cues, 500);
  assert.match(srt, /00:00:01,500 --> 00:00:03,000/);

  const vtt = serializeVtt(cues, 500);
  assert.match(vtt, /^WEBVTT/);
  assert.match(vtt, /00:00:01\.500 --> 00:00:03\.000/);
});
