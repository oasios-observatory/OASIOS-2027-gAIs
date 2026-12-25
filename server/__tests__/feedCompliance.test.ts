import assert from "node:assert/strict";
import test from "node:test";
import {
  FEED_USER_AGENT,
  MAX_EXCERPT_LENGTH,
  clearRobotsCache,
  fetchFeedItems,
  isPathAllowedByRobots,
  parseRobotsTxt,
  parseXmlFeed,
} from "../feedConnectors.ts";

const PUBLIC_DNS = async () => [{ address: "93.184.216.34", family: 4 }];

test("FEED_USER_AGENT clearly identifies OASIOS excerpt-only reader", () => {
  assert.match(FEED_USER_AGENT, /^OASIOS-Observatory\//);
  assert.match(FEED_USER_AGENT, /excerpt-only/i);
  assert.match(FEED_USER_AGENT, /robots\.txt/i);
});

test("parseRobotsTxt and isPathAllowedByRobots honor specific group, Allow override, and wildcards", () => {
  const rules = parseRobotsTxt(`
    User-agent: *
    Disallow: /private/
    Disallow: /feeds/*.xml$
    Allow: /feeds/public.xml$

    User-agent: OASIOS-Observatory
    Disallow: /blocked/
    Allow: /feeds/allowed.xml
  `);

  // Specific group overrides wildcard group when present
  assert.equal(isPathAllowedByRobots(rules, "/blocked/rss.xml"), false);
  assert.equal(isPathAllowedByRobots(rules, "/feeds/allowed.xml"), true);
  assert.equal(isPathAllowedByRobots(rules, "/private/rss.xml"), true);

  const wildcardOnly = parseRobotsTxt(`
    User-agent: *
    Disallow: /feeds/
    Allow: /feeds/open.xml$
  `);
  assert.equal(isPathAllowedByRobots(wildcardOnly, "/feeds/secret.xml"), false);
  assert.equal(isPathAllowedByRobots(wildcardOnly, "/feeds/open.xml"), true);
  assert.equal(isPathAllowedByRobots(wildcardOnly, "/other/rss.xml"), true);
});

test("fetchFeedItems blocks generic RSS/Atom feeds disallowed by robots.txt", async () => {
  clearRobotsCache();
  let feedRequested = false;

  await assert.rejects(
    () =>
      fetchFeedItems(
        {
          id: "blocked_test",
          name: "Blocked Test",
          category: "Custom Feeds",
          kind: "rss_atom",
          url: "https://blocked.example.com/private/feed.xml",
          description: "Test feed.",
          enabled: true,
          builtin: false,
          last_synced_at: null,
          last_status: "idle",
          last_error: null,
          last_fetched_count: 0,
          last_ingested_count: 0,
          last_duplicate_count: 0,
        },
        {
          lookup: PUBLIC_DNS,
          retryDelayMs: 0,
          skipHostSpacing: true,
          requestFn: async (req) => {
            if (req.url.pathname === "/robots.txt") {
              return {
                statusCode: 200,
                headers: {},
                body: "User-agent: *\nDisallow: /private/\n",
              };
            }
            feedRequested = true;
            return { statusCode: 200, headers: {}, body: "<rss/>" };
          },
        }
      ),
    /robots\.txt/i
  );

  assert.equal(feedRequested, false);
});

test("parseXmlFeed prefers RSS description over content:encoded and caps excerpts with attribution", () => {
  const longBody = "Full article body text. ".repeat(40);
  const shortDesc = "Short publisher excerpt intended for RSS syndication.";
  const xml = `
    <rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
      <channel>
        <item>
          <title>Sample Research Brief</title>
          <link>https://publisher.example.com/articles/1</link>
          <pubDate>2026-12-20T00:00:00Z</pubDate>
          <description>${shortDesc}</description>
          <content:encoded><![CDATA[<p>${longBody}</p>]]></content:encoded>
        </item>
        <item>
          <title>Fallback Long Excerpt</title>
          <link>https://publisher.example.com/articles/2</link>
          <content:encoded><![CDATA[<p>${longBody}</p>]]></content:encoded>
        </item>
      </channel>
    </rss>
  `;

  const items = parseXmlFeed(xml, "publisher_example", "feed_article", 5);
  assert.equal(items.length, 2);
  assert.equal(items[0].content, shortDesc);
  assert.equal(items[0].source_name, "publisher_example");
  assert.equal(items[0].source_url, "https://publisher.example.com/articles/1");
  assert.ok(items[1].content.length <= MAX_EXCERPT_LENGTH);
  assert.equal(items[1].content.endsWith("..."), true);
});
