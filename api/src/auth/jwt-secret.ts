const MIN_LENGTH = 32;

/**
 * The secret that signs access tokens. Whoever has it can forge one, so the API
 * does not start with a missing or short secret.
 */
export function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < MIN_LENGTH) {
    throw new Error(
      `JWT_SECRET must be set, with at least ${MIN_LENGTH} characters. See api/.env.example.`,
    );
  }
  return secret;
}
