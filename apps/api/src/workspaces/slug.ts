import { randomInt } from 'node:crypto';

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
export const SLUG_BASE_MAX = 55; // + '-' + 4-char suffix = 60 (column limit)

/** `"Ada's Workspace!"` → `"adas-workspace"`; falls back to `"workspace"`. */
export function slugBase(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, SLUG_BASE_MAX)
    .replace(/^-+|-+$/g, '');
  return base || 'workspace';
}

export function randomSuffix(length = 4): string {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

/** Public status page slug: name-derived base plus a 4-character random suffix (spec §5.2). */
export const generateSlug = (name: string) => `${slugBase(name)}-${randomSuffix()}`;
