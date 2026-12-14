import { generateSlug, slugBase } from './slug';

describe('workspace slugs', () => {
  it.each([
    ["Ada's Workspace", 'adas-workspace'],
    ['  Café  Zürich  ', 'cafe-zurich'],
    ['ACME, Inc.', 'acme-inc'],
    ['!!!', 'workspace'],
    ['日本', 'workspace'],
  ])('slugBase(%j) = %j', (name, expected) => {
    expect(slugBase(name)).toBe(expected);
  });

  it('never ends with a dash after truncation', () => {
    const base = slugBase(`${'a'.repeat(54)} b`);
    expect(base.length).toBeLessThanOrEqual(55);
    expect(base.endsWith('-')).toBe(false);
  });

  it('appends a 4-character suffix and fits the 60-char column', () => {
    const slug = generateSlug('x'.repeat(200));
    expect(slug).toMatch(/^x{55}-[a-z0-9]{4}$/);
  });
});
