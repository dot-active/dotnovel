// Crawlers that bring no readers but each request renders a dynamic page and
// wakes the Neon compute (which then bills for 5+ minutes before suspending).
// AI-training scrapers and SEO-audit bots. AI search crawlers (OAI-SearchBot,
// ChatGPT-User, PerplexityBot) are allowed so AI search can cite the site.
// Regular search engines (Googlebot,
// Bingbot, Baiduspider, YandexBot, DuckDuckBot…) are deliberately not listed.
export const BLOCKED_BOTS = [
  'GPTBot',
  'ClaudeBot',
  'Claude-Web',
  'anthropic-ai',
  'CCBot',
  'Google-Extended',
  'Applebot-Extended',
  'Bytespider',
  'Amazonbot',
  'meta-externalagent',
  'FacebookBot',
  'Diffbot',
  'cohere-ai',
  'ImagesiftBot',
  'Omgilibot',
  'Timpibot',
  'AhrefsBot',
  'SemrushBot',
  'MJ12bot',
  'DotBot',
  'BLEXBot',
  'DataForSeoBot',
  'PetalBot',
  'serpstatbot',
  'MegaIndex',
  'Reflectionbot',
  'Amzn-SearchBot',
] as const

const blockedBotPattern = new RegExp(BLOCKED_BOTS.join('|'), 'i')

// Crawlers that disguise themselves as a browser. The iOS 13.2.3 Safari string
// below is sent verbatim by a crawler fleet on Tencent Cloud IPs (seen from
// 43.166.x, 49.51.x and 124.220.x); a real device on that 2019 iOS release is
// vanishingly rare, and these hits were waking the database on cache misses.
const disguisedBotPatterns = [/iPhone OS 13_2_3 like Mac OS X.*Version\/13\.0\.3 /]

export function isBlockedBot(userAgent: string | null): boolean {
  if (!userAgent) return false
  return blockedBotPattern.test(userAgent) || disguisedBotPatterns.some((p) => p.test(userAgent))
}

// Vulnerability scanners probing for WordPress / PHP / dotfiles. None of these
// exist here; answer 404 before auth and page rendering run.
const probePathPattern = /^\/(wp-|wordpress\/|xmlrpc|phpmyadmin)|\.php$|\/\.(env|git)(\/|$)/i

export function isProbePath(pathname: string): boolean {
  return probePathPattern.test(pathname)
}
