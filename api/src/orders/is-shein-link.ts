import { ValidateBy } from 'class-validator';

const MAX_LENGTH = 2048;

/**
 * True for https links on shein.com and its subdomains, such as ar.shein.com
 * and the app's onelink.shein.com.
 *
 * Karen opens these links, so a look-alike domain must never pass.
 */
export function isSheinLink(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > MAX_LENGTH) return false;
  // URL ignores spaces and line breaks that a saved link should not have, and
  // reads "\" as "/", which other programs may not.
  if (/[\s\\\p{Cc}]/u.test(value) || !URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    url.protocol === 'https:' &&
    (url.hostname === 'shein.com' || url.hostname.endsWith('.shein.com')) &&
    url.port === '' &&
    url.username === '' &&
    url.password === ''
  );
}

export function IsSheinLink(): PropertyDecorator {
  return ValidateBy({
    name: 'isSheinLink',
    validator: {
      validate: isSheinLink,
      defaultMessage: (args) =>
        `${args?.property} must be an https link on shein.com`,
    },
  });
}
