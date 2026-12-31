export type PosterStyleKey =
  | 'literary'
  | 'thriller'
  | 'romance'
  | 'fantasy'
  | 'historical'
  | 'minimal';

export interface PosterStyleOption {
  key: PosterStyleKey;
  label: string;
  hint: string;
}

export const POSTER_STYLE_OPTIONS: PosterStyleOption[] = [
  { key: 'literary', label: 'সাহিত্যিক ও ক্লাসিক', hint: 'উষ্ণ রঙ, গভীর আবহ' },
  { key: 'thriller', label: 'রহস্য ও থ্রিলার', hint: 'অন্ধকার ছায়া, সাসপেন্স' },
  { key: 'romance', label: 'রোমান্টিক ও কোমল', hint: 'জলরঙ, সোনালি আভা' },
  { key: 'fantasy', label: 'ফ্যান্টাসি ও মায়াবী', hint: 'জাদুকরী আলো, কল্পজগৎ' },
  { key: 'historical', label: 'ঐতিহাসিক ও গ্রামীণ', hint: 'ভিনটেজ, বাংলা আবহ' },
  { key: 'minimal', label: 'মিনিমাল ও আধুনিক', hint: 'পরিচ্ছন্ন, প্রতীকী শিল্প' },
];

const ALLOWED_POSTER_STYLES = new Set<string>(POSTER_STYLE_OPTIONS.map((o) => o.key));

export function isValidPosterStyle(style: string | undefined | null): style is PosterStyleKey {
  return typeof style === 'string' && ALLOWED_POSTER_STYLES.has(style);
}

export function resolveUploadFolder(pathPrefix: string): 'app' | 'avatars' | 'covers' {
  const clean = String(pathPrefix || '').trim().toLowerCase();
  if (clean.startsWith('app')) return 'app';
  if (clean.startsWith('avatars')) return 'avatars';
  return 'covers';
}

export function getUserInitials(name: string | undefined | null): string {
  const trimmed = String(name || '').trim();
  if (!trimmed) return 'গ';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = Array.from(parts[0])[0] || '';
    const last = Array.from(parts[parts.length - 1])[0] || '';
    return `${first}${last}`.toUpperCase();
  }
  return Array.from(trimmed)[0]?.toUpperCase() || 'গ';
}
