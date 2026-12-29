import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getBcp47ForLangName,
  getDefaultTranslateTarget,
  getLanguageMeta,
  getTextDirForLangName,
  localizeCategory,
  resolveInitialLang,
  SUPPORTED_LANGS,
  t,
  TRANSLATIONS,
  type AppLang,
} from './i18n';
import { STORY_CATEGORIES } from './storyUtils';

test('all supported languages define every translation key as non-empty text', () => {
  const baseKeys = Object.keys(TRANSLATIONS.bn) as Array<keyof typeof TRANSLATIONS.bn>;
  for (const opt of SUPPORTED_LANGS) {
    const dict = TRANSLATIONS[opt.code];
    for (const key of baseKeys) {
      assert.equal(typeof dict[key], 'string', `Missing key ${key} for ${opt.code}`);
      assert.ok(dict[key].trim().length > 0, `Empty key ${key} for ${opt.code}`);
    }
  }
});

test('Hindi saved position typo check', () => {
  // Ensure no Bengali characters slipped into Hindi readerSavePosBtn
  assert.equal(/[\u0980-\u09FF]/.test(TRANSLATIONS.hi.readerSavePosBtn), false);
});

test('language metadata configures RTL only for Arabic', () => {
  assert.equal(getLanguageMeta('ar').dir, 'rtl');
  for (const code of ['bn', 'en', 'hi', 'es', 'zh'] as AppLang[]) {
    assert.equal(getLanguageMeta(code).dir, 'ltr');
  }
});

test('resolveInitialLang validates saved codes and falls back to Bengali', () => {
  assert.equal(resolveInitialLang('en'), 'en');
  assert.equal(resolveInitialLang('AR'), 'ar');
  assert.equal(resolveInitialLang('hi'), 'hi');
  assert.equal(resolveInitialLang('es'), 'es');
  assert.equal(resolveInitialLang('zh'), 'zh');
  assert.equal(resolveInitialLang('ZH'), 'zh');
  assert.equal(resolveInitialLang('xx'), 'bn');
  assert.equal(resolveInitialLang(null), 'bn');
  assert.equal(resolveInitialLang(''), 'bn');
});

test('t() interpolates variables cleanly across languages', () => {
  assert.equal(t('en', 'homeCatalogCount', { stories: 12, series: 3 }), '12 stories · 3 series');
  assert.equal(t('bn', 'episodeLabel', { n: 4 }), 'পর্ব 4');
  assert.equal(t('es', 'discoverResultsCount', { n: 7 }), '7 resultados encontrados');
  assert.equal(t('ar', 'readerLikeBtn', { n: 9 }), 'إعجاب (9)');
  assert.equal(t('zh', 'readerAudioProgress', { cur: 2, total: 10 }), '第 2 / 10 句');
});

test('localizeCategory translates every stored category and preserves unknown labels', () => {
  for (const cat of STORY_CATEGORIES) {
    for (const opt of SUPPORTED_LANGS) {
      const label = localizeCategory(cat, opt.code);
      assert.ok(label.length > 0);
    }
  }
  assert.equal(localizeCategory('Mystery', 'bn'), 'রহস্য');
  assert.equal(localizeCategory('Mystery', 'zh'), '悬疑');
  assert.equal(localizeCategory('রহস্য', 'en'), 'রহস্য');
  assert.equal(localizeCategory('ছোটগল্প', 'en'), 'Short Story');
  assert.equal(localizeCategory('উপন্যাস', 'es'), 'Novela');
  assert.equal(localizeCategory('উপন্যাস', 'zh'), '长篇小说');
  assert.equal(localizeCategory('CustomGenre', 'en'), 'CustomGenre');
});

test('getDefaultTranslateTarget picks a different target language than the source story', () => {
  assert.equal(getDefaultTranslateTarget('বাংলা', 'en'), 'English');
  assert.equal(getDefaultTranslateTarget('বাংলা', 'bn'), 'English');
  assert.equal(getDefaultTranslateTarget('English', 'en'), 'বাংলা');
  assert.equal(getDefaultTranslateTarget('English', 'hi'), 'हिन्दी');
  assert.equal(getDefaultTranslateTarget('বাংলা', 'ar'), 'العربية');
  assert.equal(getDefaultTranslateTarget('বাংলা', 'es'), 'Español');
  assert.equal(getDefaultTranslateTarget('বাংলা', 'zh'), '中文');
  assert.equal(getDefaultTranslateTarget('中文', 'zh'), 'English');
});

test('getTextDirForLangName and getBcp47ForLangName handle multilingual story text', () => {
  assert.equal(getTextDirForLangName('العربية'), 'rtl');
  assert.equal(getTextDirForLangName('English'), 'ltr');
  assert.equal(getTextDirForLangName('中文'), 'ltr');
  assert.equal(getBcp47ForLangName('বাংলা'), 'bn-BD');
  assert.equal(getBcp47ForLangName('English'), 'en-US');
  assert.equal(getBcp47ForLangName('हिन्दी'), 'hi-IN');
  assert.equal(getBcp47ForLangName('العربية'), 'ar-SA');
  assert.equal(getBcp47ForLangName('Español'), 'es-ES');
  assert.equal(getBcp47ForLangName('中文'), 'zh-CN');
  assert.equal(getBcp47ForLangName('Chinese'), 'zh-CN');
  assert.equal(getBcp47ForLangName('Other', 'en'), 'en-US');
});
