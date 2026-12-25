import { isSheinLink } from './is-shein-link';

describe('isSheinLink', () => {
  it.each([
    'https://shein.com/dress-p-123.html',
    'https://ar.shein.com/Some-Dress-p-123-cat-1727.html?mallCode=1',
    'https://m.shein.com/ar-en/dress-p-123.html',
    // What the SHEIN app's Share button gives, with a made-up code.
    'https://onelink.shein.com/65/abc123def456?shc=2_AbCdEfGhIjKlM',
    'HTTPS://WWW.SHEIN.COM/dress',
  ])('accepts %s', (link) => {
    expect(isSheinLink(link)).toBe(true);
  });

  it.each([
    'http://ar.shein.com/dress',
    'https://shein.com.example.com/dress',
    'https://fakeshein.com/dress',
    'https://example.com/shein.com',
    'https://example.com?x=.shein.com',
    'https://example.com\\.shein.com/dress',
    'https://shein.com@example.com/dress',
    'https://user:pass@ar.shein.com/dress',
    'https://ar.shein.com:8443/dress',
    'javascript:alert(1)//.shein.com',
    'ar.shein.com/dress',
    'Look at this https://ar.shein.com/dress',
    ' https://ar.shein.com/dress',
    `https://ar.shein.com/${'a'.repeat(2048)}`,
    '',
    null,
    ['https://ar.shein.com/dress'],
  ])('refuses %p', (link) => {
    expect(isSheinLink(link)).toBe(false);
  });
});
