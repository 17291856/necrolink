import { describe, it, expect } from 'vitest';
import { reconstructPermalinkUrl } from '../lib/permalink';

describe('reconstructPermalinkUrl', () => {
  it('reconstructs percent-encoded single-segment URL', () => {
    const target = 'http://www.dmoz.org/Regional/Asia/Taiwan/';
    const slug = [encodeURIComponent(target)];
    expect(reconstructPermalinkUrl(slug)).toBe(target);
  });

  it('repairs collapsed protocol in slash-split segments', () => {
    const slug = ['http:', 'www.dmoz.org', 'Regional', 'Asia', 'Taiwan'];
    expect(reconstructPermalinkUrl(slug)).toBe('http://www.dmoz.org/Regional/Asia/Taiwan');
  });

  it('repairs https:/ collapsed protocol and appends searchParams', () => {
    const slug = ['https:', 'example.com', 'article'];
    expect(reconstructPermalinkUrl(slug, { page: '2', tag: ['a', 'b'] })).toBe(
      'https://example.com/article?page=2&tag=a&tag=b',
    );
  });

  it('handles malformed percent-encoding without throwing', () => {
    expect(reconstructPermalinkUrl(['http:', 'example.com', '%E0%A4%A'])).toBe(
      'http://example.com/%E0%A4%A',
    );
  });
});
