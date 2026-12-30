import assert from 'node:assert/strict';
import test from 'node:test';
import { splitTextForTranslation } from './translationUtils';

test('splitTextForTranslation keeps short text in one chunk and trims empty input', () => {
  assert.deepEqual(splitTextForTranslation(''), []);
  assert.deepEqual(splitTextForTranslation('   \n\n  '), []);
  assert.deepEqual(splitTextForTranslation('একটি ছোট গল্প।', 6000), ['একটি ছোট গল্প।']);
});

test('splitTextForTranslation splits multi-paragraph long text without losing paragraphs', () => {
  const paras = Array.from({ length: 12 }, (_, i) => `অনুচ্ছেদ ${i + 1}: ${'বাক্য '.repeat(35)}।`);
  const fullText = paras.join('\n\n');
  const chunks = splitTextForTranslation(fullText, 600);

  assert.ok(chunks.length > 3);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 600);
  }
  const joined = chunks.join('\n\n');
  for (let i = 1; i <= 12; i += 1) {
    assert.ok(joined.includes(`অনুচ্ছেদ ${i}:`));
  }
});

test('splitTextForTranslation handles a single unbroken paragraph over limit', () => {
  const longLine = 'word '.repeat(500).trim();
  const chunks = splitTextForTranslation(longLine, 600);

  assert.ok(chunks.length >= 4);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 600);
  }
  assert.equal(chunks.join(' '), longLine);
});
