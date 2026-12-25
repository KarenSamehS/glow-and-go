const JPEG = Buffer.from('ffd8ff', 'hex');
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

export type ImageType = 'jpg' | 'png' | 'webp';

/**
 * Tells what kind of image a file is from its first bytes, or null if it is not
 * one we accept. A file's name and declared type say only what the sender
 * claims.
 */
export function imageType(file: Buffer): ImageType | null {
  if (file.subarray(0, JPEG.length).equals(JPEG)) return 'jpg';
  if (file.subarray(0, PNG.length).equals(PNG)) return 'png';
  if (
    file.toString('latin1', 0, 4) === 'RIFF' &&
    file.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}
