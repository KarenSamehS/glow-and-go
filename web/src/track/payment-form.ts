const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;
export const SCREENSHOT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export interface PaymentValues {
  reference: string;
  screenshot: FileList | null;
}

// These repeat the API's rules, so a mistake shows next to its field. The API
// checks everything again and has the last word.
export const paymentRules = {
  reference: (value: string) => {
    const reference = value.replace(/[\s\p{Cf}]/gu, '');
    return (
      /^[A-Za-z0-9٠-٩-]{4,50}$/.test(reference) ||
      'Type the reference from your InstaPay app, with letters and numbers only'
    );
  },
  screenshot: (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return 'Add the screenshot of your payment';
    if (!SCREENSHOT_TYPES.includes(file.type)) {
      return 'Choose a JPEG, PNG or WebP image';
    }
    return (
      file.size <= MAX_SCREENSHOT_BYTES || 'Choose an image of 5 MB or less'
    );
  },
};
