import { imageType } from './image-type';

const bytes = (hex: string, text = '') =>
  Buffer.concat([Buffer.from(hex, 'hex'), Buffer.from(text), Buffer.alloc(16)]);

describe('imageType', () => {
  it.each([
    ['jpg', bytes('ffd8ffe0')],
    ['png', bytes('89504e470d0a1a0a')],
    ['webp', bytes('', 'RIFF1234WEBPVP8 ')],
  ])('knows a %s by its content', (type, file) => {
    expect(imageType(file)).toBe(type);
  });

  it.each([
    ['an empty file', Buffer.alloc(0)],
    ['a text file', Buffer.from('not an image')],
    ['an SVG, which can hold scripts', Buffer.from('<svg xmlns="x"></svg>')],
    ['a GIF', Buffer.from('GIF89a........')],
    ['a PDF', Buffer.from('%PDF-1.7 ......')],
    ['a sound file, which also starts with RIFF', Buffer.from('RIFF1234WAVE')],
    ['a cut-off PNG', Buffer.from('89504e47', 'hex')],
  ])('refuses %s', (_name, file) => {
    expect(imageType(file)).toBeNull();
  });
});
