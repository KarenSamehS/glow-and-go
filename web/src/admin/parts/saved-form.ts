/**
 * For `reset` after saving a form that has `keepDirtyValues` in its
 * `resetOptions`. Those options also count for `reset` itself, so without this
 * every saved field would go on counting as changed.
 */
export const SAVED = { keepDirtyValues: false };
