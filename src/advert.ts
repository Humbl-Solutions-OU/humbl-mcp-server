// The advert module's MCP tools. These predate the generic /api/mcp/<module>/tools/
// endpoints: Django exposes nine hand-written GET views under /api/mcp/advert/,
// so the tool schemas live here and each tool maps to one view. New modules do
// not follow this pattern; see modules.ts.
//
// Used by both entry points: index.ts (stdio) and http.ts (remote).

import { assistantHeaders } from "./modules.js";

// Wraps all Humbl API calls. Each method maps to one Django endpoint.
// Uses native fetch (Node 18+) — no external HTTP dependency needed.
export class HumblAdvertClient {
  private baseUrl: string;
  private headers: Record<string, string>;
  private assistant?: string;

  constructor(apiKey: string, apiUrl: string) {
    this.baseUrl = `${apiUrl}/api/mcp/advert`;
    this.headers = {
      "X-Api-Key": apiKey,
      "Content-Type": "application/json",
    };
  }

  private async get(path: string, params: Record<string, unknown>): Promise<string> {
    // Filter out undefined/null values so they don't appear as "undefined" in the query string
    const query = new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v != null)
        .reduce((acc, [k, v]) => ({ ...acc, [k]: String(v) }), {} as Record<string, string>)
    ).toString();

    const url = `${this.baseUrl}${path}${query ? `?${query}` : ""}`;

    const response = await fetch(url, { headers: { ...this.headers, ...assistantHeaders(this.assistant) } });
    const data = await response.json();

    if (!response.ok) {
      return JSON.stringify({ error: response.statusText, status: response.status, detail: data });
    }

    return JSON.stringify(data);
  }

  async call(toolName: string, input: Record<string, unknown>, assistant?: string): Promise<string> {
    // One client per ToolSet, and a ToolSet serves one caller (one HTTP
    // request remotely, one MCP client on stdio), so a field is safe here.
    this.assistant = assistant;
    try {
      switch (toolName) {
        case "market_share":
          return this.get("/market-share/", { location_id: input.location_id, engine: input.engine });

        case "competitors":
          return this.get("/competitors/", {
            keyword: input.keyword,
            location: input.location,
            device: input.device,
            date_from: input.date_from,
            date_to: input.date_to,
            engine: input.engine,
          });

        case "domain_data":
          return this.get("/domain-data/", { domain: input.domain, country: input.country });

        case "ppc_overview":
          return this.get("/ppc-overview/", {
            location_id: input.location_id,
            order_by: input.order_by ?? "newest",
          });

        case "blackhat_screenshots":
          return this.get("/blackhat-screenshots/", {
            site_id: input.site_id,
            date_from: input.date_from,
            date_to: input.date_to,
            limit: input.limit,
          });

        case "affiliate_links":
          return this.get("/affiliate-links/", {
            site_id: input.site_id,
            run_id: input.run_id,
            cached_only: input.cached_only,
          });

        case "brand_lookup":
          return this.get("/brand-lookup/", { brand_name: input.brand_name, country: input.country });

        case "general_search":
          return this.get("/general-search/", {
            query: input.query,
            date: input.date,
            engine: input.engine,
            page: input.page ?? 1,
          });

        case "live_search":
          return this.get("/live-search/", {
            keyword: input.keyword,
            location: input.location,
            device: input.device,
            engine: input.engine,
          });

        default:
          return JSON.stringify({ error: `Unknown tool: ${toolName}` });
      }
    } catch (error: unknown) {
      return JSON.stringify({ error: String(error) });
    }
  }
}

// Ad exposure only compares within one engine: Google is fetched six times a day,
// Bing and Meta once. So market_share and competitors answer for one engine, Google
// unless another is named, while general_search returns rows, each tagged with
// its engine, and filters only when asked.
const ENGINES = ["google", "bing", "meta"];

export const ADVERT_TOOLS = [
  {
    name: "market_share",
    description:
      "Get top domains by ad exposure (market share) for a specific location. Returns the 50 most exposed domains with their exposure count and percentage.",
    inputSchema: {
      type: "object",
      properties: {
        location_id: {
          type: "number",
          description: "The location ID (e.g., 20 for Amsterdam, Netherlands)",
        },
        engine: {
          type: "string",
          enum: ENGINES,
          description: "Ad engine whose market share to return (default: google). Each engine's shares add up to 100% on their own.",
        },
      },
      required: ["location_id"],
    },
  },
  {
    name: "competitors",
    description:
      "Find top advertising competitors for a keyword in a specific location and device over a date range. Returns domains ranked by ad exposure within one engine (Google unless another is given).",
    inputSchema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "Search keyword (e.g., 'casino')" },
        location: { type: "string", description: "Location name (e.g., 'Amsterdam, Netherlands')" },
        device: { type: "string", enum: ["mobile", "desktop"] },
        date_from: { type: "string", description: "Start date: YYYY-MM-DD HH:MM (UTC)" },
        date_to: { type: "string", description: "End date: YYYY-MM-DD HH:MM (UTC)" },
        engine: {
          type: "string",
          enum: ENGINES,
          description: "Ad engine to rank competitors on (default: google)",
        },
      },
      required: ["keyword", "location", "device", "date_from", "date_to"],
    },
  },
  {
    name: "domain_data",
    description:
      "Get cached ad exposure data for a domain across keywords and locations. Served from Redis, updated periodically.",
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string", description: "Domain name (e.g., 'example.com')" },
        country: { type: "string", description: "Optional ISO country code (e.g., 'US')" },
      },
      required: ["domain"],
    },
  },
  {
    name: "ppc_overview",
    description:
      "Get PPC site monitoring data for a location. Returns recently detected PPC sites with market share and licensing info.",
    inputSchema: {
      type: "object",
      properties: {
        location_id: { type: "number", description: "Location ID" },
        order_by: {
          type: "string",
          enum: ["newest", "market_share"],
          description: "Sort by creation date or market share (default: newest)",
        },
      },
      required: ["location_id"],
    },
  },
  {
    name: "blackhat_screenshots",
    description:
      "Get screenshot links of one blackhat PPC site from the last 30 days, newest first. Each uncloak run has an 'uncloaked' image (the page the site's ads target) and a 'public' image (the page shown to everyone else), each as a full-size URL and a thumbnail URL. If an uncloak failed, its 'uncloaked' image can show the public page. 'results' holds only the newest 'limit' runs (default 10); 'total_runs' counts every run in the window, so use date_from/date_to to see older ones. Take site_id from the 'id' field of ppc_overview results.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "number", description: "Blackhat PPC site ID (the 'id' in ppc_overview results)" },
        date_from: { type: "string", description: "Optional first day, YYYY-MM-DD (UTC), within the last 30 days" },
        date_to: { type: "string", description: "Optional last day, YYYY-MM-DD (UTC), inclusive" },
        limit: { type: "number", description: "How many runs to return, 1-50 (default: 10)" },
      },
      required: ["site_id"],
    },
  },
  {
    name: "affiliate_links",
    description:
      "Get the affiliate links on one blackhat PPC site's uncloaked page. Saved links return at once; otherwise this starts an extraction that takes 1-2 minutes and returns status 'in_progress'. Then call again after about a minute with cached_only=true and the returned run_id. If you can't wait, tell the user the extraction has started and check again when they ask. 'not_cached' means no links are saved, NOT that the site has none: the 'note' says whether the last extraction found no links, failed or never ran, and whether to retry. 'partial' means the extraction ran out of time and links may be missing. captured_at is when the page was screenshotted; extracted_at is when the links were read, which can be days later. New extractions are limited to 2 per minute and 50 per day. Take site_id from the 'id' field of ppc_overview results.",
    inputSchema: {
      type: "object",
      properties: {
        site_id: { type: "number", description: "Blackhat PPC site ID (the 'id' in ppc_overview results)" },
        run_id: { type: "number", description: "Optional run ID from blackhat_screenshots (default: the newest run)" },
        cached_only: { type: "boolean", description: "Only check for links, never start an extraction" },
      },
      required: ["site_id"],
    },
  },
  {
    name: "brand_lookup",
    description:
      "Search for recent appearances of a brand in ad listings. Looks back 1 day and deduplicates by site URL.",
    inputSchema: {
      type: "object",
      properties: {
        brand_name: { type: "string", description: "Brand name to search (e.g., 'Bet365')" },
        country: { type: "string", description: "Optional ISO country code" },
      },
      required: ["brand_name"],
    },
  },
  {
    name: "general_search",
    description:
      "Search the ad database by domain or keyword across the last 14 days. Returns paginated results (up to 20 pages).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Domain or keyword text" },
        date: { type: "string", description: "Optional: filter to a specific day (YYYY-MM-DD)" },
        engine: {
          type: "string",
          enum: ENGINES,
          description: "Optional: only this ad engine's results. Without it every engine is returned, each row with its engine.",
        },
        page: { type: "number", description: "Page number (1–20, default: 1)" },
      },
      required: ["query"],
    },
  },
  {
    name: "live_search",
    description:
      "Perform a live ad search via HumblSERP. Returns real-time (non-cached) ad results for a keyword/location/device/engine combination.",
    inputSchema: {
      type: "object",
      properties: {
        keyword: { type: "string", description: "Search keyword" },
        location: { type: "string", description: "Location name (e.g., 'Amsterdam, Netherlands')" },
        device: { type: "string", enum: ["mobile", "desktop"] },
        engine: { type: "string", enum: ["google", "bing", "meta"] },
      },
      required: ["keyword", "location", "device", "engine"],
    },
  },
];

