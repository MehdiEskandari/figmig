const COMMENT_COMPOSER_WIDTH = 296;
const COMMENT_COMPOSER_EMPTY_HEIGHT = 40;
const COMMENT_PIN_SIZE = 32;
const COMMENT_COMPOSER_GAP = 16;
const COMMENT_COMPOSER_VIEWPORT_MARGIN = 16;
const COMMENT_COMPOSER_PIN_TOP_OFFSET = -4;
export const COMMENT_EMOJI_FREQUENT_DEFAULTS = ['➕', '👍', '👎', '👀', '😍', '😂', '🔥', '😀', '😅'];
const COMMENT_EMOJI_PREFERENCE_STORAGE_PREFIX = 'figmig:comment-emoji-frequency:v1:';
function commentEmojiPreferenceIdentity(user) {
  const candidate = user?.id
    || user?.user_id
    || user?.userId
    || user?.email
    || 'anonymous';
  return String(candidate).trim().toLocaleLowerCase() || 'anonymous';
}

export function commentEmojiPreferenceStorageKey(user) {
  return `${COMMENT_EMOJI_PREFERENCE_STORAGE_PREFIX}${encodeURIComponent(commentEmojiPreferenceIdentity(user))}`;
}

function readCommentEmojiPreferenceRecords(storage, user) {
  if (!storage || typeof storage.getItem !== 'function') return {};
  try {
    const parsed = JSON.parse(storage.getItem(commentEmojiPreferenceStorageKey(user)) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_error) {
    return {};
  }
}

export function resolveCommentEmojiOptions(storage, user, options = {}) {
  const defaults = Array.isArray(options.defaults)
    ? options.defaults
    : COMMENT_EMOJI_FREQUENT_DEFAULTS;
  const limit = Math.max(1, Math.min(Number(options.limit) || 9, 24));
  const records = readCommentEmojiPreferenceRecords(storage, user);
  const ranked = Object.entries(records)
    .filter(([emoji, record]) => (
      String(emoji).trim()
      && Number(record?.count) > 0
    ))
    .sort(([leftEmoji, left], [rightEmoji, right]) => (
      Number(right.count) - Number(left.count)
      || Number(right.lastUsedAt) - Number(left.lastUsedAt)
      || leftEmoji.localeCompare(rightEmoji)
    ))
    .map(([emoji]) => emoji);
  return Array.from(new Set([...ranked, ...defaults].map((emoji) => String(emoji || '').trim()).filter(Boolean)))
    .slice(0, limit);
}

export function recordCommentEmojiUsage(storage, user, emoji, now = Date.now()) {
  const normalizedEmoji = String(emoji || '').trim();
  if (!normalizedEmoji || !storage || typeof storage.setItem !== 'function') return false;
  const records = readCommentEmojiPreferenceRecords(storage, user);
  const previous = records[normalizedEmoji] && typeof records[normalizedEmoji] === 'object'
    ? records[normalizedEmoji]
    : {};
  records[normalizedEmoji] = {
    count: Math.min(Math.max(Number(previous.count) || 0, 0) + 1, Number.MAX_SAFE_INTEGER),
    lastUsedAt: Number.isFinite(Number(now)) ? Number(now) : Date.now(),
  };
  const bounded = Object.fromEntries(
    Object.entries(records)
      .sort(([, left], [, right]) => (
        Number(right?.lastUsedAt) - Number(left?.lastUsedAt)
      ))
      .slice(0, 96),
  );
  try {
    storage.setItem(commentEmojiPreferenceStorageKey(user), JSON.stringify(bounded));
    return true;
  } catch (_error) {
    return false;
  }
}

export function commentInverseViewportScale(scale) {
  const normalizedScale = Math.max(Number(scale) || 1, 0.001);
  return Math.round((1 / normalizedScale) * 1_000_000) / 1_000_000;
}

export function resolveCommentComposerPlacement(options = {}) {
  const {
    anchorX,
    anchorY,
    viewportWidth,
    viewportHeight,
    composerWidth = COMMENT_COMPOSER_WIDTH,
    composerHeight = COMMENT_COMPOSER_EMPTY_HEIGHT,
    pinSize = COMMENT_PIN_SIZE,
    gap = COMMENT_COMPOSER_GAP,
    margin = COMMENT_COMPOSER_VIEWPORT_MARGIN,
  } = options || {};
  const x = Number(anchorX);
  const y = Number(anchorY);
  const availableWidth = Number(viewportWidth);
  const availableHeight = Number(viewportHeight);
  if (
    !Number.isFinite(x)
    || !Number.isFinite(y)
    || !Number.isFinite(availableWidth)
    || !Number.isFinite(availableHeight)
    || availableWidth <= 0
    || availableHeight <= 0
  ) {
    return null;
  }

  const width = Math.max(Number(composerWidth) || COMMENT_COMPOSER_WIDTH, 1);
  const height = Math.max(Number(composerHeight) || COMMENT_COMPOSER_EMPTY_HEIGHT, 1);
  const pin = Math.max(Number(pinSize) || COMMENT_PIN_SIZE, 1);
  const spacing = Math.max(Number(gap) || 0, 0);
  const edge = Math.max(Number(margin) || 0, 0);
  const minLeft = Math.min(edge, Math.max(availableWidth - width, 0));
  const maxLeft = Math.max(availableWidth - width - edge, minLeft);
  const leftCandidate = x - spacing - width;
  const rightCandidate = x + pin + spacing;
  const leftFits = leftCandidate >= edge;
  const rightFits = rightCandidate + width <= availableWidth - edge;
  let side = 'left';
  let left = leftCandidate;

  if (!leftFits && rightFits) {
    side = 'right';
    left = rightCandidate;
  } else if (!leftFits && !rightFits) {
    const leftSpace = Math.max(x - spacing - edge, 0);
    const rightSpace = Math.max(availableWidth - edge - (x + pin + spacing), 0);
    if (rightSpace > leftSpace) {
      side = 'right';
      left = rightCandidate;
    }
    left = Math.min(Math.max(left, minLeft), maxLeft);
  }

  const pinTop = y - pin;
  const preferredTop = pinTop + COMMENT_COMPOSER_PIN_TOP_OFFSET;
  const minTop = Math.min(edge, Math.max(availableHeight - height, 0));
  const maxTop = Math.max(availableHeight - height - edge, minTop);
  const top = Math.min(Math.max(preferredTop, minTop), maxTop);

  return {
    side,
    left,
    top,
    offsetX: left - x,
    offsetY: top - pinTop,
  };
}
