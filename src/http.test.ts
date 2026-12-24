// End-to-end tests for the remote (Streamable HTTP) server. A fake Django on an
// ephemeral port stands in for humbl.ai; a real MCP client talks to our server
// over HTTP, so the whole path (auth header -> X-Api-Key, module routing, tool
// discovery, tool call, error mapping) is exercised with no mocks in between.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startHttpServer } from "./http.js";

const KEY = "k1";
const NO_ADS = "k-no-ads";
const OLD_DJANGO = "k-old-django";
const NO_GAMES = "k-no-games";
const NO_PLAN = "k-no-plan";
const AFFILIATE_LINKS = {
  site_id: 7, run_id: 42, status: "ok", count: 1, cached: true,
  captured_at: "2026-12-20T08:00:00Z", extracted_at: "2026-12-23T09:00:00Z",
  results: [{ position: 1, tracking_link: "https://operator.test/?btag=1" }],
};
let django: http.Server;
let mcp: http.Server;
let mcpUrl: string;
const djangoCalls: {
  method: string; url: string; key: string | undefined; body: string; assistant: string | undefined;
}[] = [];

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
  });
}

before(async () => {
  django = http.createServer(async (req, res) => {
    const body = await readBody(req);
    const key = req.headers["x-api-key"] as string | undefined;
    djangoCalls.push({
      method: req.method!, url: req.url!, key, body,
      assistant: req.headers["x-mcp-client"] as string | undefined,
    });
    const json = (status: number, data: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    const url = req.url!;
    // NO_ADS: a real key whose client has no ads subscription.
    if (key === NO_ADS && url === "/api/mcp/advert/tools/") {
      return json(403, { detail: "This API key's account does not include the 'advert' module." });
    }
    // NO_GAMES: a real key whose client has every module except games.
    if (key === NO_GAMES && url === "/api/mcp/games/tools/") {
      return json(403, { detail: "This API key's account does not include the 'games' module." });
    }
    // NO_PLAN: a real key whose client has none of the modules.
    if (key === NO_PLAN && url.endsWith("/tools/")) {
      return json(403, { detail: "This API key's account does not include this module." });
    }
    // OLD_DJANGO: a Django from before the advert key check, which 404s here.
    if (key === OLD_DJANGO && url === "/api/mcp/advert/tools/") {
      return json(404, { detail: "Unknown MCP module 'advert'" });
    }
    if (key !== KEY && key !== NO_GAMES) return json(401, { detail: "Invalid or inactive MCP API key." });
    if (url === "/api/mcp/advert/tools/") return json(200, { tools: [] });
    if (url === "/api/mcp/rankings/tools/" || url === "/api/mcp/games/tools/") return json(200, { tools: [] });
    if (url === "/api/mcp/toplists/tools/") {
      return json(200, {
        tools: [
          { name: "echo", description: "Echo", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
          { name: "boom", description: "Fails", inputSchema: { type: "object", properties: {} } },
        ],
      });
    }
    if (url === "/api/mcp/toplists/tools/echo/") return json(200, { result: `echo:${JSON.parse(body).text}` });
    if (url === "/api/mcp/toplists/tools/boom/") return json(500, { detail: "kaboom" });
    if (url.startsWith("/api/mcp/advert/market-share/")) return json(200, [{ domain: "x.com", percentage: 1 }]);
    if (url.startsWith("/api/mcp/advert/blackhat-screenshots/")) return json(200, { site_id: 7, results: [] });
    if (url.startsWith("/api/mcp/advert/affiliate-links/")) return json(200, AFFILIATE_LINKS);
    return json(404, { detail: "nope" });
  });
  await new Promise<void>((r) => django.listen(0, "127.0.0.1", r));
  const djangoPort = (django.address() as { port: number }).port;

  mcp = await startHttpServer({ apiUrl: `http://127.0.0.1:${djangoPort}`, port: 0, host: "127.0.0.1" });
  mcpUrl = `http://127.0.0.1:${(mcp.address() as { port: number }).port}`;
});

after(() => {
  mcp.closeAllConnections();
  mcp.close();
  django.closeAllConnections();
  django.close();
});

async function connect(path: string, key: string | undefined = KEY, userAgent?: string) {
  const client = new Client({ name: "test", version: "0" });
  const headers: Record<string, string> = key ? { Authorization: `Bearer ${key}` } : {};
  if (userAgent) headers["User-Agent"] = userAgent;
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl + path), { requestInit: { headers } });
  await client.connect(transport);
  return client;
}

test("module endpoint lists the tools Django reports", async () => {
  const client = await connect("/toplists");
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["boom", "echo"]);
  assert.equal(tools.find((t) => t.name === "echo")!.inputSchema.required![0], "text");
  await client.close();
});

test("tool call forwards the bearer key as X-Api-Key and returns the result text", async () => {
  const client = await connect("/toplists");
  const result = await client.callTool({ name: "echo", arguments: { text: "hi" } });
  assert.deepEqual(result.content, [{ type: "text", text: "echo:hi" }]);
  const call = djangoCalls.find((c) => c.url === "/api/mcp/toplists/tools/echo/")!;
  assert.equal(call.key, KEY);
  assert.equal(call.body, JSON.stringify({ text: "hi" }));
  await client.close();
});

test("Django failure comes back as an MCP tool error, not a transport error", async () => {
  const client = await connect("/toplists");
  const result = await client.callTool({ name: "boom", arguments: {} });
  assert.equal(result.isError, true);
  assert.match((result.content as { text: string }[])[0].text, /500/);
  await client.close();
});

test("advert keeps its static tool set and GET-style proxying", async () => {
  const client = await connect("/advert");
  const { tools } = await client.listTools();
  assert.equal(tools.length, 9);
  const result = await client.callTool({ name: "market_share", arguments: { location_id: 1 } });
  assert.match((result.content as { text: string }[])[0].text, /x\.com/);
  const call = djangoCalls.find((c) => c.url.startsWith("/api/mcp/advert/market-share/"))!;
  assert.equal(call.url, "/api/mcp/advert/market-share/?location_id=1");
  await client.close();
});

test("engine is forwarded on market_share only when given", async () => {
  // Django answers for Google when no engine is sent, so leaving it out must not
  // add an empty one to the query string.
  const client = await connect("/advert");
  await client.callTool({ name: "market_share", arguments: { location_id: 2, engine: "bing" } });
  await client.callTool({ name: "market_share", arguments: { location_id: 3 } });
  const url = (id: number) => djangoCalls.find((c) => c.url.startsWith(`/api/mcp/advert/market-share/?location_id=${id}`))!.url;
  assert.equal(url(2), "/api/mcp/advert/market-share/?location_id=2&engine=bing");
  assert.equal(url(3), "/api/mcp/advert/market-share/?location_id=3");
  await client.close();
});

test("blackhat_screenshots forwards only the params it was given", async () => {
  // The URL path must match Django's URL name (blackhat-screenshots): MCP
  // telemetry records the tool under that name.
  const client = await connect("/advert");
  await client.callTool({ name: "blackhat_screenshots", arguments: { site_id: 7, limit: 3 } });
  const call = djangoCalls.find((c) => c.url.startsWith("/api/mcp/advert/blackhat-screenshots/"))!;
  assert.equal(call.url, "/api/mcp/advert/blackhat-screenshots/?site_id=7&limit=3");
  await client.close();
});

test("affiliate_links forwards only the params it was given and returns Django's payload", async () => {
  const client = await connect("/advert");
  const result = await client.callTool({ name: "affiliate_links", arguments: { site_id: 7 } });
  await client.callTool({ name: "affiliate_links", arguments: { site_id: 7, run_id: 42, cached_only: true } });
  assert.ok(!result.isError);
  assert.deepEqual(JSON.parse((result.content as { text: string }[])[0].text), AFFILIATE_LINKS);
  const urls = djangoCalls.map((c) => c.url).filter((u) => u.startsWith("/api/mcp/advert/affiliate-links/"));
  assert.deepEqual(urls, [
    "/api/mcp/advert/affiliate-links/?site_id=7",
    "/api/mcp/advert/affiliate-links/?site_id=7&run_id=42&cached_only=true",
  ]);
  await client.close();
});

test("affiliate_links offers no refresh", async () => {
  // Saved links are shared by all clients, so Django ignores refresh for MCP.
  const client = await connect("/advert");
  const { tools } = await client.listTools();
  const tool = tools.find((t) => t.name === "affiliate_links")!;
  assert.deepEqual(Object.keys(tool.inputSchema.properties!), ["site_id", "run_id", "cached_only"]);
  await client.close();
});

test("/all merges every module", async () => {
  const client = await connect("/all");
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  assert.ok(names.includes("market_share") && names.includes("echo"));
  await client.close();
});

// The SDK client hides HTTP status codes behind its auth flow, so the rejection
// cases are asserted on the raw HTTP response instead.
const INITIALIZE = JSON.stringify({
  jsonrpc: "2.0", id: 1, method: "initialize",
  params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } },
});

function rawPost(path: string, key?: string) {
  return fetch(mcpUrl + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
    },
    body: INITIALIZE,
  });
}

test("missing bearer token is rejected with 401 before touching Django", async () => {
  const before = djangoCalls.length;
  const res = await rawPost("/toplists");
  assert.equal(res.status, 401);
  assert.match(res.headers.get("www-authenticate") ?? "", /Bearer/);
  assert.equal(djangoCalls.length, before);
});

test("invalid key surfaces Django's 401", async () => {
  const res = await rawPost("/toplists", "wrong");
  assert.equal(res.status, 401);
});

// /advert used to list its 7 static tools for any bearer token.
test("advert rejects a fake key with 401 instead of listing tools", async () => {
  const res = await rawPost("/advert", "fake123");
  assert.equal(res.status, 401);
  assert.ok(djangoCalls.some((c) => c.url === "/api/mcp/advert/tools/" && c.key === "fake123"));
});

test("advert rejects a key without ads with 403", async () => {
  const res = await rawPost("/advert", NO_ADS);
  assert.equal(res.status, 403);
});

test("advert fails closed when Django can't confirm the key", async () => {
  const res = await rawPost("/advert", OLD_DJANGO);
  assert.equal(res.status, 502);
});

test("/all rejects a fake key too", async () => {
  const res = await rawPost("/all", "fake123");
  assert.equal(res.status, 401);
});

// A client without games used to crash the .mcpb bundle at startup: it loads
// every module, and the games 403 was fatal.
test("/all skips a module the key's plan doesn't include", async () => {
  const client = await connect("/all", NO_GAMES);
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  assert.ok(names.includes("market_share") && names.includes("echo"));
  await client.close();
});

test("a single module outside the plan still reports 403", async () => {
  const res = await rawPost("/games", NO_GAMES);
  assert.equal(res.status, 403);
});

test("/all with no module in the plan reports 403", async () => {
  const res = await rawPost("/all", NO_PLAN);
  assert.equal(res.status, 403);
});

test("unknown module is 404", async () => {
  const res = await rawPost("/nope", KEY);
  assert.equal(res.status, 404);
});

test("tool calls tell Django which assistant called, from the User-Agent's first word", async () => {
  const client = await connect("/all", KEY, "claude-code/2.1.309 (claude-desktop, agent-sdk/0.3.309)");
  await client.callTool({ name: "echo", arguments: { text: "a" } });
  await client.callTool({ name: "market_share", arguments: { location_id: 2 } });
  await client.close();
  const echo = djangoCalls.filter((c) => c.url === "/api/mcp/toplists/tools/echo/").at(-1)!;
  const advert = djangoCalls.filter((c) => c.url.startsWith("/api/mcp/advert/market-share/?location_id=2")).at(-1)!;
  assert.equal(echo.assistant, "claude-code");
  assert.equal(advert.assistant, "claude-code");
});

test("health endpoint needs no auth", async () => {
  const res = await fetch(mcpUrl + "/healthz");
  assert.equal(res.status, 200);
});
