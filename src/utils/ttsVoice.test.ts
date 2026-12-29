import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getRecommendedPitch,
  isFemaleVoiceName,
  isNaturalVoiceName,
  rankVoicesForLanguage,
  selectBestVoice,
  splitStoryChunks,
  type VoiceLike,
} from './ttsVoice';

const SAMPLE_VOICES: VoiceLike[] = [
  { name: 'Microsoft Pradeep Online (Natural) - Bengali (Bangladesh)', lang: 'bn-BD', voiceURI: 'bn-male', localService: false },
  { name: 'Microsoft Nabanita Online (Natural) - Bengali (Bangladesh)', lang: 'bn-BD', voiceURI: 'bn-female', localService: false },
  { name: 'Generic Bengali Local', lang: 'bn-IN', voiceURI: 'bn-local', localService: true },
  { name: 'Microsoft Yunxi Online (Natural) - Chinese (Mainland)', lang: 'zh-CN', voiceURI: 'zh-male', localService: false },
  { name: 'Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)', lang: 'zh-CN', voiceURI: 'zh-female', localService: false },
  { name: 'Google 普通话（中国大陆）', lang: 'zh-CN', voiceURI: 'zh-google', localService: false },
  { name: 'Google US English', lang: 'en-US', voiceURI: 'en-google', localService: false },
  { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US', voiceURI: 'en-aria', localService: false },
  { name: 'Microsoft David - English (United States)', lang: 'en-US', voiceURI: 'en-david', localService: true },
];

test('isFemaleVoiceName and isNaturalVoiceName recognize neural female voices', () => {
  assert.equal(isFemaleVoiceName('Microsoft Nabanita Online (Natural) - Bengali (Bangladesh)'), true);
  assert.equal(isFemaleVoiceName('Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)'), true);
  assert.equal(isFemaleVoiceName('Microsoft Aria Online (Natural) - English (United States)'), true);
  assert.equal(isFemaleVoiceName('Microsoft Pradeep Online (Natural) - Bengali (Bangladesh)'), false);
  assert.equal(isFemaleVoiceName('Microsoft David - English (United States)'), false);
  assert.equal(isNaturalVoiceName('Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)'), true);
  assert.equal(isNaturalVoiceName('Google US English'), true);
  assert.equal(isNaturalVoiceName('Microsoft David - English (United States)'), false);
});

test('selectBestVoice strongly prefers natural female voices across languages', () => {
  const bn = selectBestVoice(SAMPLE_VOICES, 'bn-BD');
  assert.equal(bn?.voiceURI, 'bn-female');

  const zh = selectBestVoice(SAMPLE_VOICES, 'zh-CN');
  assert.equal(zh?.voiceURI, 'zh-female');

  const en = selectBestVoice(SAMPLE_VOICES, 'en-US');
  assert.equal(en?.voiceURI, 'en-aria');

  // Honors manual user selection when language matches
  const manual = selectBestVoice(SAMPLE_VOICES, 'zh-CN', 'zh-google');
  assert.equal(manual?.voiceURI, 'zh-google');

  // Ignores manual voice from a different language
  const mismatch = selectBestVoice(SAMPLE_VOICES, 'zh-CN', 'bn-female');
  assert.equal(mismatch?.voiceURI, 'zh-female');
});

test('rankVoicesForLanguage excludes unrelated languages and orders female neural first', () => {
  const rankedBn = rankVoicesForLanguage(SAMPLE_VOICES, 'bn-BD', true);
  assert.equal(rankedBn.length, 3);
  assert.equal(rankedBn[0].voiceURI, 'bn-female');
  assert.equal(rankedBn[1].voiceURI, 'bn-male');
  assert.equal(rankedBn[2].voiceURI, 'bn-local');
});

test('getRecommendedPitch preserves natural prosody on neural voices', () => {
  assert.equal(
    getRecommendedPitch(SAMPLE_VOICES[1], true),
    1.0
  );
  assert.equal(
    getRecommendedPitch({ name: 'Basic Local Voice', lang: 'en-US' }, true),
    1.08
  );
  assert.equal(
    getRecommendedPitch({ name: 'Microsoft David - English', lang: 'en-US' }, true),
    1.1
  );
});

test('splitStoryChunks handles Bengali, English, Arabic, and Chinese punctuation with natural pauses', () => {
  const bnChunks = splitStoryChunks('বৃষ্টি পড়ছে। জানালার পাশে বসে আছি।\n\nনতুন অধ্যায় শুরু হলো।');
  assert.equal(bnChunks.length, 3);
  assert.equal(bnChunks[0].pauseMs, 160);
  assert.equal(bnChunks[1].pauseMs, 320);

  const zhChunks = splitStoryChunks('夜色深了。雨还在轻轻地下着！你听见了吗？');
  assert.equal(zhChunks.length, 3);
  assert.equal(zhChunks[0].text, '夜色深了。');
  assert.equal(zhChunks[2].pauseMs, 320);

  const longSentence = 'This is a very long sentence, with multiple clauses separated by commas, so that Chrome speech synthesis will never stop mid-sentence after fifteen seconds, and every reader enjoys smooth narration, even on lengthy literary chapters.';
  const splitLong = splitStoryChunks(longSentence, 120);
  assert.ok(splitLong.length >= 2);
  for (const chunk of splitLong) {
    assert.ok(chunk.text.length <= 120);
  }
});
