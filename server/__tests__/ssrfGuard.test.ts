import assert from "node:assert/strict";
import test from "node:test";
import {
  assertSafePublicUrl,
  fetchTextWithLimit,
  isPrivateOrReservedIp,
  type DnsRecord,
} from "../feedConnectors.ts";

test("isPrivateOrReservedIp blocks all private, special-use, documentation, benchmarking, CGNAT, and mapped IPv6 ranges", () => {
  const blocked = [
    "0.0.0.0",
    "10.0.0.1",
    "127.0.0.1",
    "100.64.0.1",
    "100.127.255.254",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.254",
    "192.0.0.1",
    "192.0.2.1",
    "192.168.1.10",
    "198.18.0.1",
    "198.19.255.254",
    "198.51.100.42",
    "203.0.113.7",
    "224.0.0.1",
    "240.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "fe80::1",
    "fc00::1",
    "fd12:3456:789a::1",
    "2001:db8::1",
    "2001:0db8:85a3::8a2e:0370:7334",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:c000:0201",
    "::ffff:c612:0001",
    "::127.0.0.1",
    "::8.8.8.8",
    "::c0a8:0101",
    "2002:7f00:0001::1",
    "2002:0a00:0001::",
    "2001:0000:4136:e378:8000:63bf:3fff:fdd2",
    "64:ff9b::127.0.0.1",
    "64:ff9b::93.184.216.34",
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Expected ${ip} to be blocked`);
  }

  const allowed = [
    "1.1.1.1",
    "8.8.8.8",
    "93.184.216.34",
    "100.63.255.255",
    "100.128.0.1",
    "192.0.1.1",
    "192.0.3.1",
    "198.17.255.255",
    "198.20.0.1",
    "203.0.114.1",
    "2606:2800:220:1:248:1893:25c8:1946",
    "::ffff:93.184.216.34",
  ];
  for (const ip of allowed) {
    assert.equal(isPrivateOrReservedIp(ip), false, `Expected ${ip} to be allowed`);
  }
});

test("hostname resolving to a private or reserved address is refused", async () => {
  await assert.rejects(
    () =>
      assertSafePublicUrl("https://evil.example.org/rss.xml", async () => [
        { address: "198.51.100.10", family: 4 },
      ]),
    /restricted network address/
  );
  await assert.rejects(
    () =>
      assertSafePublicUrl("https://docs.example.org/feed", async () => [
        { address: "2001:db8::5", family: 6 },
      ]),
    /restricted network address/
  );
  for (const host of [
    "http://localhost./feed",
    "http://sub.localhost../feed",
    "https://printer.local./rss",
    "https://metadata.internal./latest",
  ]) {
    await assert.rejects(
      () => assertSafePublicUrl(host, async () => [{ address: "93.184.216.34", family: 4 }]),
      /Local or internal hostnames are not permitted/
    );
  }
});

test("DNS-rebinding resolver returning public then private IP pins connection to the first vetted IP", async () => {
  let dnsCalls = 0;
  const rebindingLookup = async (): Promise<DnsRecord[]> => {
    dnsCalls += 1;
    if (dnsCalls === 1) {
      return [{ address: "93.184.216.34", family: 4 }];
    }
    return [{ address: "127.0.0.1", family: 4 }];
  };

  let observedPinnedAddress = "";
  let observedLookupAddress = "";
  let observedHostHeader = "";

  const body = await fetchTextWithLimit(
    "https://feed.example.org/atom.xml",
    "application/atom+xml",
    {
      lookup: rebindingLookup,
      requestFn: async (req) => {
        observedPinnedAddress = req.pinned?.address ?? "";
        observedHostHeader = req.headers.Host;
        // Simulate Node's socket invoking custom lookup (and verify it ignores any DNS change)
        observedLookupAddress = await new Promise<string>((resolve, reject) => {
          req.lookup(req.url.hostname, { all: false }, (err, address) => {
            if (err) reject(err);
            else resolve(typeof address === "string" ? address : address[0].address);
          });
        });
        return {
          statusCode: 200,
          headers: { "content-type": "application/xml" },
          body: "<feed>ok</feed>",
        };
      },
    }
  );

  assert.equal(body, "<feed>ok</feed>");
  assert.equal(dnsCalls, 1, "DNS resolver must only be called once per hop");
  assert.equal(observedPinnedAddress, "93.184.216.34");
  assert.equal(observedLookupAddress, "93.184.216.34");
  assert.equal(observedHostHeader, "feed.example.org");
});

test("redirect to a private address is refused and redirect loops stop at maxRedirects", async () => {
  await assert.rejects(
    () =>
      fetchTextWithLimit("https://public.example.org/start", "text/xml", {
        lookup: async (host) => {
          if (host === "public.example.org") {
            return [{ address: "93.184.216.34", family: 4 }];
          }
          return [{ address: "10.0.0.5", family: 4 }];
        },
        requestFn: async () => ({
          statusCode: 302,
          headers: { location: "http://internal.example.org/secret" },
          body: "",
        }),
      }),
    /restricted network address/
  );

  await assert.rejects(
    () =>
      fetchTextWithLimit("https://loop.example.org/a", "text/xml", {
        maxRedirects: 2,
        lookup: async () => [{ address: "93.184.216.34", family: 4 }],
        requestFn: async () => ({
          statusCode: 302,
          headers: { location: "https://loop.example.org/next" },
          body: "",
        }),
      }),
    /Exceeded maximum redirect limit/
  );
});
