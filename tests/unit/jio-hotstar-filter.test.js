import { BILLBOARD_SELECTORS, JIO_HOTSTAR_FILTER, JIO_HOTSTAR_RULE_SET } from '../../src/filters/jio-hotstar.js';
import { findAdElements } from '../../src/content/player-ads.js';
import { matchUrl, shouldBlockUrl } from '../../src/utils/filters.js';
import { validatePattern } from '../../src/utils/patterns.js';
import fs from 'fs';
import path from 'path';
import { compileRules, isBlockedByDnr } from '../harness/dnr-sim.js';
import { FIXTURES, scanFixture } from '../harness/corpus.js';

describe('Jio Hotstar filter list', () => {
  it('has at least 30 endpoint patterns with unique ids', () => {
    const ids = JIO_HOTSTAR_FILTER.rules.map((rule) => rule.id);
    expect(ids.length).toBeGreaterThanOrEqual(30);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('marks unverified rules as unconfirmed and live-observed rules as confirmed', () => {
    for (const rule of JIO_HOTSTAR_FILTER.rules) {
      expect(['spec', 'vendor-known', 'observed']).toContain(rule.confidence);
      expect(rule.confirmed).toBe(rule.confidence === 'observed');
    }
    const observed = JIO_HOTSTAR_FILTER.rules.filter((rule) => rule.confidence === 'observed');
    expect(observed.map((rule) => [rule.host, rule.path])).toEqual([
      ['shifu.hotstarext.com', undefined],
      ['service.hotstar.com', '/shifu/'],
    ]);
  });

  it('uses only valid patterns', () => {
    for (const rule of JIO_HOTSTAR_FILTER.rules) {
      expect(validatePattern(`${rule.host}${rule.path || ''}`).valid).toBe(true);
    }
  });

  it.each([
    ['https://ads.jiohotstar.com/v1/serve'],
    ['https://cdn-2.hotstar.com/ads/preroll/1.mp4'],
    ['https://pubads.g.doubleclick.net/gampad/ads'],
    ['https://inmobi.com/sdk'],
  ])('blocks named ad endpoint %s', (url) => {
    expect(shouldBlockUrl(url, JIO_HOTSTAR_RULE_SET)).toBe(true);
  });

  it.each([
    ['https://cdn-2.hotstar.com/video/vod/title/master.m3u8'],
    ['https://cdn-2.hotstar.com/adserver/x'],
    ['https://www.hotstar.com/in/movies/x'],
    ['https://www.jiohotstar.com/'],
    ['https://ads.jiohotstar.com.evil/x'],
    ['https://cdn-2.hotstar.com/ads/subs/en.vtt'],
    ['https://img1.hotstar.com/image/upload/poster.jpg'],
  ])('does not block content or lookalike %s', (url) => {
    expect(shouldBlockUrl(url, JIO_HOTSTAR_RULE_SET)).toBe(false);
  });

  it('returns the matching rule', () => {
    expect(matchUrl('https://ads.jiohotstar.com/x', JIO_HOTSTAR_RULE_SET).confidence).toBe('spec');
  });

  it.each([
    ['https://shifu.hotstarext.com/SOURCE/VOD/cd-2026-12-05/Brand_Tab-0000.jpg'],
    ['https://service.hotstar.com/shifu/redirection/api/v1/landing?id-type=ad&ad-id=AD0000000000'],
  ])('blocks billboard ad URL %s', (url) => {
    expect(shouldBlockUrl(url, JIO_HOTSTAR_RULE_SET)).toBe(true);
  });

  it.each([
    ['https://service.hotstar.com/244?content_id=123'],
    ['https://service.hotstar.com/'],
    ['https://service.hotstar.com/shifulike/x'],
    ['https://service.hotstar.com/redirection/shifu/x'],
  ])('does not block service.hotstar.com path outside /shifu/: %s', (url) => {
    expect(shouldBlockUrl(url, JIO_HOTSTAR_RULE_SET)).toBe(false);
  });

  it('blocks the billboard URLs and spares playback in the compiled DNR rules', () => {
    const compiled = compileRules(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../src/rules/streaming-rules.json'), 'utf8')));
    expect(isBlockedByDnr('https://service.hotstar.com/shifu/redirection/api/v1/landing?id-type=ad', compiled)).toBe(true);
    expect(isBlockedByDnr('https://shifu.hotstarext.com/SOURCE/VOD/x.jpg', compiled)).toBe(true);
    expect(isBlockedByDnr('https://service.hotstar.com/244?content_id=123', compiled)).toBe(false);
  });

  describe('billboard cosmetic selectors', () => {
    const billboardFixture = fs.readFileSync(path.join(FIXTURES, 'jio-hotstar', 'dom', '31-home-billboard.html'), 'utf8');
    const cleanDir = path.join(FIXTURES, 'clean', 'streaming-dom');
    const cleanFixtures = fs.readdirSync(cleanDir).filter((name) => name.startsWith('jio-hotstar-'));
    const context = { filter: JIO_HOTSTAR_FILTER, ruleSet: JIO_HOTSTAR_RULE_SET };

    it('finds the billboard markup in the new ad fixture', () => {
      const result = scanFixture(billboardFixture, JIO_HOTSTAR_FILTER, JIO_HOTSTAR_RULE_SET);
      expect(result).toMatchObject({ blocked: true, missed: 0, falsePositives: 0 });
    });

    it('hides the whole billboard container, not only its children', () => {
      document.body.innerHTML = billboardFixture;
      const found = findAdElements(document.body, context).map((entry) => entry.el);
      const wrapper = document.querySelector('[data-corpus-ad]');
      expect(found).toContain(wrapper);
      expect(found).toContain(document.querySelector('[data-testid="ad-media"]'));
      expect(found).toContain(document.querySelector('#bb-video-ad'));
    });

    it('hides the billboard wrapper and ad media when the ad video sits in the slot', () => {
      document.body.innerHTML = billboardFixture.replace(
        '<div id="bb-video-ad" aria-hidden="false"></div>',
        '<div id="bb-video-ad" aria-hidden="false"><video src="blob:ad-video"></video></div>'
      );
      const found = findAdElements(document.body, context).map((entry) => entry.el);
      expect(found).toContain(document.querySelector('[data-corpus-ad]'));
      expect(found).toContain(document.querySelector('[data-testid="ad-media"]'));
      expect(found).toContain(document.querySelector('[data-testid="ad-details"]'));
    });

    it('still protects a content video that is not in the billboard slot', () => {
      document.body.innerHTML = '<div data-testid="ad-media"><video src="blob:content"></video></div>';
      const found = findAdElements(document.body, context).map((entry) => entry.el);
      expect(found).not.toContain(document.querySelector('[data-testid="ad-media"]'));
    });

    it('matches nothing in the existing clean Jio Hotstar fixtures', () => {
      for (const name of cleanFixtures) {
        document.body.innerHTML = fs.readFileSync(path.join(cleanDir, name), 'utf8');
        for (const selector of BILLBOARD_SELECTORS) {
          expect([name, selector, document.querySelectorAll(selector).length]).toEqual([name, selector, 0]);
        }
      }
    });

    it('uses no hashed class names in any selector', () => {
      for (const selector of JIO_HOTSTAR_FILTER.adSelectors) {
        expect(selector).not.toMatch(/_[A-Za-z0-9]{6,}/);
      }
    });
  });
});
