import { matchElement, parseUrl } from '../utils/filters.js';

// Never removed: playback surface, controls, progress, subtitles.
const PROTECTED_SELF =
  'button, input, track, [role="slider"], [role="progressbar"], [aria-live], ' +
  '[class*="subtitle" i], [class*="caption" i], [class*="control" i], ' +
  '[class*="progress" i], [class*="seek" i], [class*="volume" i]';
const PROTECTED_INNER =
  'video, [role="slider"], [role="progressbar"], [aria-live], ' +
  '[class*="subtitle" i], [class*="caption" i], [class*="progress" i]';
const CANDIDATES =
  '[class*="ad-"], [class*="atvwebplayersdk-ad"], [id*="ad-"], [data-ad-type], ' +
  '[class*="advert"], [id*="advert"], [class*="banner-ad"], [class*="adsbygoogle"], ' +
  '[data-testid], iframe, video, ins, img, script[src], embed, object';

export function describeElement(el) {
  return {
    tag: el.tagName.toLowerCase(),
    id: el.id || '',
    className: typeof el.className === 'string' ? el.className : '',
    src: el.getAttribute('src'),
    href: el.getAttribute('href'),
    width: Number(el.getAttribute('width')) || el.offsetWidth || 0,
    height: Number(el.getAttribute('height')) || el.offsetHeight || 0,
  };
}

// Joining the selector list for every element dominated the scan time on large pages.
const joinedSelectors = new WeakMap();

function adSelectorFor(filter) {
  if (!joinedSelectors.has(filter)) joinedSelectors.set(filter, filter.adSelectors.join(','));
  return joinedSelectors.get(filter);
}

export function classify(el, context) {
  const { filter, ruleSet } = context;
  if (filter.adSelectors.length && el.matches(adSelectorFor(filter))) return { reason: 'selector' };
  return matchElement(describeElement(el), ruleSet);
}

// A video inside a filter's ad-content container (such as a billboard slot) is ad media, not content.
function isAdContent(el, context) {
  const selector = ((context.filter && context.filter.adContentSelectors) || []).join(',');
  return Boolean(selector && el.closest(selector));
}

// A content <video> is protected; a video that is itself identified as an ad is not.
export function isProtected(el, context) {
  const root = el.ownerDocument.documentElement;
  if (el === root || el === el.ownerDocument.body) return true;
  if (el.matches('video')) return !classify(el, context) && !isAdContent(el, context);
  if (el.matches(PROTECTED_SELF)) return true;
  return Array.from(el.querySelectorAll(PROTECTED_INNER))
    .some((inner) => !classify(inner, context) && !isAdContent(inner, context));
}

function domainOf(el, hit) {
  const parsed = parseUrl(el.getAttribute('src') || el.getAttribute('href') || '');
  if (parsed) return parsed.host;
  return hit.rule ? hit.rule.host : null;
}

const TAG_CATEGORY = { img: 'images', script: 'scripts', iframe: 'iframes' };

function categoryDisabled(el, context) {
  const category = TAG_CATEGORY[el.tagName.toLowerCase()];
  return Boolean(category && context.categories && context.categories[category] === false);
}

// Marker + one stylesheet rule hide an ad without touching the DOM tree: frameworks (React etc.)
// keep references to their nodes and throw NotFoundError if an extension deletes or moves them.
export const HIDDEN_ATTR = 'data-sab-hidden';
const HIDE_CSS = `[${HIDDEN_ATTR}]{display:none!important}`;

// adoptedStyleSheets is immune to page CSP style-src; a <style> element is the fallback.
export function ensureHideStyle(doc) {
  if (doc.__sabHideStyle) return;
  doc.__sabHideStyle = true;
  try {
    if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in doc) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(HIDE_CSS);
      doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
      return;
    }
  } catch (error) {
    // fall through to the <style> fallback
  }
  const style = doc.createElement('style');
  style.setAttribute('data-sab-style', '1');
  style.textContent = HIDE_CSS;
  (doc.head || doc.documentElement).appendChild(style);
}

// Bounds for a bare class-pattern hit on a general page: bigger than an ad unit means it is
// probably page layout (a feed, an app shell) that merely has an "ad-" token in its class.
const MAX_CLASS_ONLY_DESCENDANTS = 30;
const MAX_CLASS_ONLY_FOCUSABLE = 3;
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]';

function isLargeContainer(el) {
  if (el.querySelectorAll('*').length > MAX_CLASS_ONLY_DESCENDANTS) return true;
  if (el.querySelectorAll(FOCUSABLE).length > MAX_CLASS_ONLY_FOCUSABLE) return true;
  const win = el.ownerDocument.defaultView;
  const viewport = win ? win.innerWidth : 0;
  const rect = el.getBoundingClientRect();
  return Boolean(viewport && rect.width > viewport * 0.5 && rect.height > 300);
}

function classOnlyBlocked(el, hit, context) {
  if (hit.reason !== 'class') return false;
  if (context.classMatchDisabled) return true;
  return context.filter.id === 'general' && isLargeContainer(el);
}

function inspect(el, context) {
  if (!el.isConnected || categoryDisabled(el, context)) return null;
  if (el.closest(`[${HIDDEN_ATTR}]`)) return null;
  const hit = classify(el, context);
  if (!hit || classOnlyBlocked(el, hit, context) || isProtected(el, context)) return null;
  return { el, reason: hit.reason, domain: domainOf(el, hit) };
}

// A filter's own selectors must be queried too, or a container that is not a generic ad
// candidate (such as a :has() wrapper) would never be checked.
const candidateSelectors = new WeakMap();

function candidateSelectorFor(filter) {
  if (!filter || !filter.adSelectors.length) return CANDIDATES;
  if (!candidateSelectors.has(filter)) candidateSelectors.set(filter, `${CANDIDATES}, ${adSelectorFor(filter)}`);
  return candidateSelectors.get(filter);
}

export function findAdElements(root, context) {
  const nodes = [];
  const selector = candidateSelectorFor(context.filter);
  if (root.matches && root.matches(selector)) nodes.push(root);
  if (root.querySelectorAll) nodes.push(...root.querySelectorAll(selector));
  return nodes.map((el) => inspect(el, context)).filter(Boolean);
}

export function hideAdElements(root, context) {
  const removed = [];
  for (const found of findAdElements(root, context)) {
    if (!found.el.isConnected || found.el.closest(`[${HIDDEN_ATTR}]`)) continue;
    ensureHideStyle(found.el.ownerDocument);
    found.el.setAttribute(HIDDEN_ATTR, '1');
    removed.push({ reason: found.reason, domain: found.domain, tag: found.el.tagName.toLowerCase() });
  }
  return removed;
}

export function observeAds(root, context, onRemoved) {
  const handle = (target) => {
    // An unexpected DOM must never throw into the page or the extension error console.
    try {
      const removed = hideAdElements(target, context);
      if (removed.length) onRemoved(removed);
    } catch (error) {
      return;
    }
  };
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') handle(mutation.target);
      mutation.addedNodes.forEach((node) => node.nodeType === 1 && handle(node));
    }
  });
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src', 'class', 'id', 'data-ad-type'],
  });
  handle(root);
  return observer;
}
