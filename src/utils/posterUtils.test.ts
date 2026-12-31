import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getUserInitials,
  isValidPosterStyle,
  POSTER_STYLE_OPTIONS,
  resolveUploadFolder,
} from './posterUtils';

test('POSTER_STYLE_OPTIONS contains valid unique style keys', () => {
  const keys = POSTER_STYLE_OPTIONS.map((o) => o.key);
  assert.equal(keys.length, 6);
  assert.equal(new Set(keys).size, 6);
  assert.equal(isValidPosterStyle('literary'), true);
  assert.equal(isValidPosterStyle('thriller'), true);
  assert.equal(isValidPosterStyle('unknown_style'), false);
});

test('resolveUploadFolder routes app, avatars, and covers safely', () => {
  assert.equal(resolveUploadFolder('app/logo'), 'app');
  assert.equal(resolveUploadFolder('avatars/user123'), 'avatars');
  assert.equal(resolveUploadFolder('covers/user123'), 'covers');
  assert.equal(resolveUploadFolder('anything-else'), 'covers');
});

test('getUserInitials handles Bengali, English, and empty names', () => {
  assert.equal(getUserInitials('Anik Hasan'), 'AH');
  assert.equal(getUserInitials('রহিম'), 'র');
  assert.equal(getUserInitials('তানভীর আহমেদ'), 'তআ');
  assert.equal(getUserInitials('   '), 'গ');
});
