const BLOCKED_RESOURCE_TYPES = [
  'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object',
  'xmlhttprequest', 'ping', 'media', 'websocket', 'other',
];

// DNR resolves by priority, then allow beats block. Host rules outrank the player-resource
// allow rules so an ad-host manifest is still blocked, while heuristic (VAST/VPAID) rules
// do not. Subtitles outrank everything.
export const PRIORITY = { heuristic: 1, allowPlayer: 2, host: 3, allowSubtitle: 4 };

const SUBTITLE_FILTERS = [
  '.vtt^', '.srt^', '.ttml^', '.dfxp^', '/subtitles/', '/subtitle/', '/captions/', '/caption/', '/timedtext/',
];
const PLAYER_FILTERS = ['.mpd^', '.m3u8^', '.ism^', '.m4s^'];

// A trailing `.*` in a host pattern is a TLD. A bare `||host.` filter would also match
// lookalikes such as primevideo.com.evil.io, so common TLDs are listed explicitly and
// terminated with the `^` separator.
export const TLD_EXPANSION = [
  'com', 'net', 'org', 'co.uk', 'de', 'fr', 'es', 'it', 'jp', 'co.jp', 'in', 'ca', 'com.au', 'com.br', 'com.mx',
  'ae', 'sg', 'co.in', 'nl', 'se', 'pl', 'sa', 'ie', 'co.za', 'com.tr',
];

export function ruleToUrlFilters(rule) {
  const wildcardTld = rule.host.endsWith('.*');
  const hosts = wildcardTld
    ? TLD_EXPANSION.map((tld) => `${rule.host.slice(0, -1)}${tld}`)
    : [rule.host];
  // A path ending in "/" is a directory prefix; a "^" after it would need a separator there.
  return hosts.map((host) => {
    if (!rule.path) return `||${host}^`;
    return rule.path.endsWith('/') ? `||${host}${rule.path}` : `||${host}${rule.path}^`;
  });
}

function makeRule(id, urlFilter, priority, type, resourceTypes) {
  return {
    id,
    priority,
    action: { type },
    condition: { urlFilter, resourceTypes },
  };
}

function uniqueFilters(entries) {
  const seen = new Set();
  return entries.filter((entry) => {
    const key = `${entry.priority}|${entry.action}|${entry.urlFilter}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function collectEntries({ filters, vast }) {
  const hostEntries = filters.flatMap((filter) => filter.rules).flatMap(ruleToUrlFilters).map((urlFilter) => ({
    urlFilter, priority: PRIORITY.host, action: 'block',
  }));
  const vastEntries = vast.signatures.map((signature) => ({
    urlFilter: signature.urlFilter, priority: PRIORITY.heuristic, action: 'block',
  }));
  const allow = (list, priority) => list.map((urlFilter) => ({ urlFilter, priority, action: 'allow' }));
  return [
    ...hostEntries,
    ...vastEntries,
    ...allow(PLAYER_FILTERS, PRIORITY.allowPlayer),
    ...allow(vast.docAllowFilters || [], PRIORITY.allowPlayer),
    ...allow(SUBTITLE_FILTERS, PRIORITY.allowSubtitle),
  ];
}

export function buildStreamingRules(sources) {
  return uniqueFilters(collectEntries(sources)).map((entry, index) =>
    makeRule(index + 1, entry.urlFilter, entry.priority, entry.action, BLOCKED_RESOURCE_TYPES)
  );
}

export function buildGeneralRules(filters) {
  return buildStreamingRules({ filters, vast: { signatures: [] } });
}

export { BLOCKED_RESOURCE_TYPES };
