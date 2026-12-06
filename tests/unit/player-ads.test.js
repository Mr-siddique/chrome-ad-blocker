import { getBannerContext } from '../../src/content/banner-ads.js';
import { PLATFORMS } from '../../src/content/platform-detect.js';
import {
  classify,
  describeElement,
  ensureHideStyle,
  HIDDEN_ATTR,
  findAdElements,
  isProtected,
  observeAds,
  hideAdElements,
} from '../../src/content/player-ads.js';

const context = PLATFORMS['prime-video'];

function mount(html) {
  document.body.innerHTML = html;
  return document.body;
}

describe('findAdElements with filter selectors', () => {
  it('finds a filter selector target that is not a generic ad candidate', () => {
    const body = mount('<section><div class="wrap"><p>Caption text</p></div><div id="billboard-box"><span>x</span></div></section>');
    const filter = { id: 'test', adSelectors: [':has(> #billboard-box)'], classPatterns: [] };
    const ruleSet = { exact: new Map(), wildcards: [], classPatterns: [], sizes: [] };
    const found = findAdElements(body, { filter, ruleSet }).map((entry) => entry.el.tagName);
    expect(found).toEqual(['SECTION']);
  });
});

describe('classify and describeElement', () => {
  it('describes an element', () => {
    const body = mount('<iframe class="a b" id="x" src="https://e.com/" width="300" height="250"></iframe>');
    expect(describeElement(body.firstChild)).toMatchObject({
      tag: 'iframe', id: 'x', className: 'a b', src: 'https://e.com/', width: 300, height: 250,
    });
  });

  it('classifies by selector, url and class', () => {
    const body = mount(
      '<div data-ad-type="x"></div><img src="https://securepubads.g.doubleclick.net/p.gif">' +
        '<div class="ad-overlay"></div><div class="content"></div>'
    );
    const [sel, img, cls, plain] = body.children;
    expect(classify(sel, context).reason).toBe('selector');
    expect(classify(img, context).reason).toBe('url');
    expect(classify(cls, context).reason).toBe('class');
    expect(classify(plain, context)).toBeNull();
  });
});

describe('isProtected', () => {
  it('protects html, body, content video, controls, sliders and subtitles', () => {
    const body = mount(
      '<video src="blob:x"></video><button>x</button><div role="slider"></div>' +
        '<div class="subtitles"></div><div aria-live="polite"></div><div class="player-controls"></div>'
    );
    expect(isProtected(document.documentElement, context)).toBe(true);
    expect(isProtected(body, context)).toBe(true);
    for (const el of body.children) expect(isProtected(el, context)).toBe(true);
  });

  it('does not protect an ad video or a plain ad container', () => {
    const body = mount(
      '<video src="https://aiv-cdn.amazon.com/ads/a.mp4"></video><div class="ad-overlay"><a href="#">x</a></div>'
    );
    expect(isProtected(body.children[0], context)).toBe(false);
    expect(isProtected(body.children[1], context)).toBe(false);
  });

  it('protects an ad-looking container that wraps the content video or subtitles', () => {
    const body = mount('<div class="ad-container"><video src="blob:x"></video></div>' +
      '<div class="ad-container"><div class="subtitles"></div></div>');
    expect(isProtected(body.children[0], context)).toBe(true);
    expect(isProtected(body.children[1], context)).toBe(true);
  });
});

describe('findAdElements and hideAdElements', () => {
  it('removes ads and reports reason, domain and tag', () => {
    const body = mount(
      '<video class="content" src="blob:x"></video><div class="subtitles">hi</div>' +
        '<iframe src="https://securepubads.g.doubleclick.net/a"></iframe><div class="ad-overlay"></div>'
    );
    const removed = hideAdElements(body, context);
    expect(removed).toEqual([
      { reason: 'url', domain: 'securepubads.g.doubleclick.net', tag: 'iframe' },
      { reason: 'class', domain: null, tag: 'div' },
    ]);
    expect(body.querySelector('video.content')).not.toBeNull();
    expect(body.querySelector('.subtitles')).not.toBeNull();
  });

  it('handles the root itself being the ad and skips disconnected nodes', () => {
    const body = mount('<div class="ad-overlay"></div>');
    const ad = body.firstChild;
    expect(findAdElements(ad, context)).toHaveLength(1);
    ad.remove();
    expect(findAdElements(ad, context)).toEqual([]);
  });

  it('uses the platform rule host as the domain for class matches by rule', () => {
    const body = mount('<script src="https://ad-tier-2.prd.primevideo.com/x.js"></script>');
    expect(hideAdElements(body, context)[0].domain).toBe('ad-tier-2.prd.primevideo.com');
  });

  it('leaves unknown DOM untouched and never throws', () => {
    const body = mount('<div class="x7f2 promo-slot">Sponsored</div><section><p>text</p></section>');
    expect(hideAdElements(body, context)).toEqual([]);
    expect(body.children).toHaveLength(2);
  });

  it('removes only the outer ad when nested ads match', () => {
    const body = mount('<div class="ad-container"><div class="ad-banner"></div></div>');
    expect(hideAdElements(body, context)).toHaveLength(1);
  });
});

describe('observeAds', () => {
  it('removes initial and later-added ads and calls back', async () => {
    const body = mount('<div class="ad-overlay"></div>');
    const onRemoved = jest.fn();
    const observer = observeAds(body, context, onRemoved);
    expect(onRemoved).toHaveBeenCalledTimes(1);
    body.insertAdjacentHTML('beforeend', '<div class="ad-banner"></div>');
    await Promise.resolve();
    expect(onRemoved).toHaveBeenCalledTimes(2);
    expect(body.querySelectorAll('[data-sab-hidden]')).toHaveLength(2);
    observer.disconnect();
  });

  it('catches an element whose src is switched to an ad url', async () => {
    const body = mount('<iframe src="about:blank"></iframe>');
    const onRemoved = jest.fn();
    const observer = observeAds(body, context, onRemoved);
    body.firstChild.setAttribute('src', 'https://securepubads.g.doubleclick.net/a');
    await Promise.resolve();
    expect(onRemoved).toHaveBeenCalledWith([expect.objectContaining({ tag: 'iframe' })]);
    observer.disconnect();
  });

  it('ignores text nodes and non-ad additions', async () => {
    const body = mount('');
    const onRemoved = jest.fn();
    const observer = observeAds(body, context, onRemoved);
    body.append('text', document.createElement('p'));
    await Promise.resolve();
    expect(onRemoved).not.toHaveBeenCalled();
    observer.disconnect();
  });
});

describe('non-destructive hiding (framework safety)', () => {
  const general = getBannerContext();

  it('never changes the tree: parent and position are kept and removeChild by a framework works', () => {
    const body = mount('<ul id="feed"><li>a</li><li class="ad-slot">ad</li><li>c</li></ul>');
    const parent = body.firstChild;
    const child = parent.children[1];
    const before = parent.innerHTML.replace(' data-sab-hidden="1"', '');
    const hidden = hideAdElements(body, general);
    expect(hidden).toHaveLength(1);
    expect(child.parentNode).toBe(parent);
    expect(Array.from(parent.children).indexOf(child)).toBe(1);
    expect(parent.innerHTML.replace(' data-sab-hidden="1"', '')).toBe(before);
    expect(() => parent.removeChild(child)).not.toThrow();
    expect(child.parentNode).toBeNull();
  });

  it('is idempotent and does not re-count hidden elements', () => {
    const body = mount('<div class="ad-slot"></div>');
    expect(hideAdElements(body, general)).toHaveLength(1);
    expect(hideAdElements(body, general)).toEqual([]);
    expect(findAdElements(body, general)).toEqual([]);
  });

  it('injects one hide rule only', () => {
    mount('<div class="ad-slot"></div>');
    hideAdElements(document.body, general);
    hideAdElements(document.body, general);
    const styled = document.querySelectorAll('style[data-sab-style]').length + (document.adoptedStyleSheets || []).length;
    expect(styled).toBeGreaterThanOrEqual(1);
    expect(styled).toBeLessThanOrEqual(1 + 0);
  });

  it('falls back to a style element when adoptedStyleSheets is unavailable', () => {
    const doc = document.implementation.createHTMLDocument('x');
    doc.body.innerHTML = '<div class="ad-slot"></div>';
    hideAdElements(doc.body, general);
    expect(doc.querySelectorAll('style[data-sab-style]')).toHaveLength(1);
    expect(doc.querySelector('.ad-slot').hasAttribute(HIDDEN_ATTR)).toBe(true);
  });

  it('uses adoptedStyleSheets when the document supports it', () => {
    const doc = document.implementation.createHTMLDocument('y');
    const replaceSync = jest.fn();
    global.CSSStyleSheet = function CSSStyleSheet() { this.replaceSync = replaceSync; };
    doc.adoptedStyleSheets = [];
    try {
      ensureHideStyle(doc);
      expect(doc.adoptedStyleSheets).toHaveLength(1);
      expect(replaceSync).toHaveBeenCalledWith(expect.stringContaining('display:none!important'));
      expect(doc.querySelector('style[data-sab-style]')).toBeNull();
    } finally {
      delete global.CSSStyleSheet;
    }
  });

  it('LinkedIn-style feed: a large ad-* container is left alone, a small ad unit is hidden', () => {
    const items = Array.from({ length: 12 }, (_, i) => `<li><article><h2>p${i}</h2><a href="/p${i}">o</a></article></li>`).join('');
    const body = mount(
      `<div class="ad-banner-container"><span class="ad-free-badge">Premium</span><ul>${items}</ul></div>` +
        '<div class="ad-slot"><a href="https://x.example/c">c</a></div>'
    );
    const result = hideAdElements(body, general);
    expect(result).toHaveLength(1);
    expect(body.children[0].hasAttribute(HIDDEN_ATTR)).toBe(false);
    expect(body.children[1].hasAttribute(HIDDEN_ATTR)).toBe(true);
  });

  it('keeps a container with several focusable elements and a viewport-wide tall one', () => {
    const body = mount(
      '<div class="ad-wrap"><a href="/1">1</a><a href="/2">2</a><button>3</button><input></div><div class="ad-hero"></div>'
    );
    window.innerWidth = 1000;
    Object.defineProperty(body.children[1], 'getBoundingClientRect', {
      value: () => ({ width: 900, height: 600 }),
    });
    expect(hideAdElements(body, general)).toEqual([]);
  });

  it('still matches class-only on streaming contexts regardless of size', () => {
    const body = mount('<div class="ad-overlay"><a href="/1">1</a><a href="/2">2</a><a href="/3">3</a><a href="/4">4</a></div>');
    expect(hideAdElements(body, PLATFORMS['prime-video'])).toHaveLength(1);
  });

  it('LinkedIn fixture (confirmed 2026-11-02 capture regression) is left untouched', () => {
    const fs = require('fs');
    const path = require('path');
    const clean = path.resolve(__dirname, '../fixtures/clean');
    const entry = JSON.parse(fs.readFileSync(path.join(clean, 'regressions.json'), 'utf8')).items[0];
    expect(entry.confirmed).toBe(true);
    expect(entry.capture).toContain('2026-11-02');
    const html = fs.readFileSync(path.join(clean, entry.fixture), 'utf8');
    document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
    const before = document.body.innerHTML;
    expect(hideAdElements(document.body, general)).toEqual([]);
    expect(document.body.innerHTML).toBe(before);
  });

  it('observer does not loop on its own hiding and does not throw', async () => {
    const body = mount('<ul id="f"><li class="ad-slot"></li></ul>');
    const onHidden = jest.fn();
    const observer = observeAds(body, general, onHidden);
    expect(onHidden).toHaveBeenCalledTimes(1);
    const records = [];
    const spy = new MutationObserver((m) => records.push(...m));
    spy.observe(body, { attributes: true, subtree: true, childList: true });
    body.firstChild.insertAdjacentHTML('beforeend', '<li class="ad-slot" id="second"></li>');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onHidden).toHaveBeenCalledTimes(2);
    // only our one marker write and the page's one insertion; no cascade
    expect(records.length).toBeLessThanOrEqual(3);
    expect(() => body.querySelector('#second').setAttribute('class', 'ad-slot x')).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onHidden).toHaveBeenCalledTimes(2);
    spy.disconnect();
    observer.disconnect();
  });
});
