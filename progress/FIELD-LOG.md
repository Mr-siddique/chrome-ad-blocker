# Field Log

Real-site evidence from the human running the built extension. Newest at the bottom.
Format: date | platform | build commit | result (blocked / escaped / breakage / noise) | captures.

## Captures So Far
- (pre-loop) YouTube | build 800bb03 | escaped: extension had no YouTube support; only doubleclick/googlesyndication trackers and ad_status.js blocked (`ERR_BLOCKED_BY_CLIENT`). Other blocker not ruled out.
- (pre-loop) Hotstar | build 800bb03 | escaped: ad stream `https://hesads.akamaized.net/ns/.../master.m3u8` loaded and played; only trackers blocked (twitter uwt.js, bing bat.js, doubleclick collect/trackimp/activity/viewthroughconversion). Host `hesads.akamaized.net` is absent from rules and corpus. Fix deferred by human.
- 2026-11-02 | LinkedIn (feed scroll) | build 4ebc3f7 | POSSIBLE BREAKAGE, cause unknown: console loops `GET chrome-extension://invalid/ net::ERR_FAILED` from a large third-party script (`window.fetch` wrapper, ~line 12009, randomized filename; not ours: youtube-main.js never calls fetch). LinkedIn feed shows "retry" while scrolling. Not yet isolated: need test with this extension disabled, and the failed request URL at the time of "retry". Suspects in our code (unverified): generic DOM removal via `el.remove()` on framework-managed nodes (src/content/player-ads.js:82), class pattern `^ad-` matching LinkedIn containers (e.g. ad-banner-container), general network rules (only ads.linkedin.com targets LinkedIn directly).
  - Fix attempt (UNVERIFIED IN FIELD): 05eda68 (hide instead of remove, no DOM removal), aceb9a2 (bounded class-only matching, linkedin.com class-match safety net, regression tests + confirmed fixture tests/fixtures/clean/regressions.json). Human to re-test LinkedIn feed scroll and confirm "retry"/removeChild error is gone; if it persists, test with the extension disabled to rule it out.
