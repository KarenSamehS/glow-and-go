const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;
export const SCREENSHOT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export interface PaymentValues {
  screenshot: FileList | null;
}

// These repeat the API's rules, so a mistake shows next to its field. The API
// checks everything again and has the last word.
export const paymentRules = {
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
