import { ValidateBy } from 'class-validator';

/** True for a real day written as text, such as "2027-01-10". */
function isDay(value: unknown): boolean {
  if (
    typeof value !== 'string' ||
    !/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(value)
  )
    return false;
  const date = new Date(value);
  // JavaScript turns 30 February into 2 March, so compare it with the text.
  return !isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function IsDay(): PropertyDecorator {
  return ValidateBy({
    name: 'isDay',
    validator: {
      validate: isDay,
      defaultMessage: (args) =>
        `${args?.property} must be a day, such as 2027-01-10`,
    },
  });
}
