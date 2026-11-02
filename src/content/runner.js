import { getBannerContext, BANNER_PLATFORM } from './banner-ads.js';
import { detectPlatform, getPlatformContext } from './platform-detect.js';
import { observeAds } from './player-ads.js';
import { MSG, sendMessage } from '../utils/messaging.js';
import { isYoutubeHost } from './youtube-ads.js';

// Page-level hostname: in a cross-origin frame the last ancestor origin is the top page.
export function getTopHostname(win) {
  const origins = win.location.ancestorOrigins;
  if (origins && origins.length) {
    try {
      return new URL(origins[origins.length - 1]).hostname;
    } catch (error) {
      return win.location.hostname;
    }
  }
  return win.location.hostname;
}

// Streaming pages use the platform list only (streaming takes precedence); every other page
// gets general banner rules.
export function pickContext(win) {
  const platform = detectPlatform(win.location);
  if (platform) return { platform, context: getPlatformContext(platform) };
  return { platform: BANNER_PLATFORM, context: getBannerContext() };
}

// Additional safety net only (the primary fix is non-destructive hiding plus the large-container
// bound in player-ads.js): sites whose React feeds were broken by class-pattern matching in the
// field. Class-only hits are ignored there; URL rules still apply.
const CLASS_MATCH_DISABLED_HOSTS = ['linkedin.com'];

export function isClassMatchDisabled(hostname) {
  return CLASS_MATCH_DISABLED_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

export async function start(win = window, doc = document) {
  sendMessage({ type: MSG.PAGE_START, topFrame: win === win.top });
  // YouTube is handled by its own scripts; generic class matching ("ad-") would hit player internals.
  if (isYoutubeHost(win.location.hostname)) return null;
  const { platform, context } = pickContext(win);
  const state = await sendMessage({ type: MSG.GET_BLOCKING_STATE, hostname: getTopHostname(win) });
  // If the background is unreachable, keep blocking: that is the safe default.
  if (state.ok && state.enabled === false) return null;
  const onRemoved = (items) => sendMessage({ type: MSG.AD_BLOCKED, platform, items });
  return observeAds(doc.documentElement, {
    ...context,
    categories: state.categories,
    classMatchDisabled: isClassMatchDisabled(getTopHostname(win)),
  }, onRemoved);
}
