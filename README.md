# Humbl.ai MCP Server

Connect your AI assistant (Claude Desktop, Cursor, Cline, etc.) directly to Humbl.ai's intelligence data. Once set up, you can ask questions in plain English and get real insights back — no dashboards, no exports, no manual queries.

## What Can You Do With This?

Once connected, just ask your AI assistant things like:

- *"Who are the top advertisers for 'casino' in Amsterdam this week?"*
- *"Show me the market share data for Netherlands on desktop"*
- *"Has Bet365 shown up in any ads recently?"*
- *"Search the ad database for anything related to poker"*
- *"Run a live Google search for 'online casino' ads in Stockholm on mobile"*

The assistant handles the rest — it knows which tool to use and how to interpret the results.

---

## Available Modules

One server, four modules. Connect to all of them or pick a subset.

### Adverts

| Tool | What It Does |
|---|---|
| **market_share** | Top 50 domains by ad exposure for a location, per ad engine (Google by default, or Bing or Meta) |
| **competitors** | Who's advertising for a keyword, where, and on which device (Google by default, or Bing or Meta) |
| **domain_data** | Full ad exposure history for a specific domain |
| **ppc_overview** | Recently detected PPC sites for a location |
| **blackhat_screenshots** | Screenshot links of one PPC site from the last 30 days, uncloaked and public page |
| **affiliate_links** | Affiliate links on one PPC site's uncloaked page (the first request can take 1-2 minutes) |
| **brand_lookup** | Has a specific brand appeared in ads in the last 24 hours? |
| **general_search** | Search the ad database by domain or keyword (last 14 days), optionally for one ad engine |
| **live_search** | Real-time ad results, pulled fresh from the web |

### Toplists

| Tool | What It Does |
|---|---|
| **query_toplist_market_share** | Brand share across affiliate toplists per market (default / licensed / unlicensed / sports / casino) |
| **query_toplist_positions** | Where a brand is listed on affiliate sites, or what a site lists |
| **query_toplist_sites** | Affiliate sites we track, by market, vertical, page type |
| **query_toplist_brands** | Resolve a brand name and its aliases |
| **explore_toplist_schema** | Valid countries, filter types, verticals, page types |

### Rankings

| Tool | What It Does |
|---|---|
| **query_rankings_locations** | Find a location_id |
| **query_rankings_keywords** | Find a keyword_id |
| **query_rankings_top_domains** | Who ranks for a keyword in a location |
| **query_rankings_domain_monitor** | Position history of one domain for one keyword |
| **query_rankings_domain_traffic** | Estimated search traffic for a domain |
| **query_rankings_domain_top_keywords** | What a domain ranks for |

### Games

| Tool | What It Does |
|---|---|
| **query_games_data** | Game positions and rankings across casino lobbies |
| **get_game_metadata** | Catalog lookups: a game's supplier, a supplier's games, operators, totals |
| **explore_games_schema** | Valid countries, operators, suppliers, sections |
| **query_market_analytics** | GGR estimates and market share |
| **query_new_games** | Newly released / first-seen games |
| **query_compliance** | Licensing status of games and suppliers per market |

Toplists, rankings and games tools are defined on the humbl.ai side and discovered at startup; new tools there show up here without an update.

---

## Installation

You'll need an API key first — ask your Humbl.ai administrator to generate one.

### Option A: Remote server (claude.ai web, Claude mobile, Cursor, anything that supports remote MCP)

No install. Add a remote MCP server (also called a "connector" or "integration") in your client with:

| Field | Value |
|---|---|
| URL | `https://mcp.humbl.ai/all` (or `/advert`, `/toplists`, `/rankings`, `/games` for one module) |
| Auth | Bearer token = your Humbl.ai API key |

On claude.ai, this needs the **Request headers** option of Claude's custom connector, which Anthropic has in beta for some organizations only. If you have it: **Customize > Connectors > + Add > Add custom connector**, URL as above, authentication **No sign-in**, request header `authorization` with the value `Bearer your-api-key-here`. If you don't, use Option B on Claude Desktop.

For clients that take a config file:

```json
{
  "mcpServers": {
    "humbl": {
      "url": "https://mcp.humbl.ai/all",
      "headers": { "Authorization": "Bearer your-api-key-here" }
    }
  }
}
```

### Option B: One-click install (Claude Desktop only)

Easiest way in. No terminal, no config files.

1. Download `humbl-mcp-server.mcpb` from the [latest release](https://github.com/Humbl-Solutions-OU/humbl-mcp-server/releases/latest)
2. In Claude Desktop, open **Settings > Extensions** (in some versions **Settings > Desktop app**, then **Manage** next to Extensions)
3. Select **Advanced settings**, then **Install Extension…** in the **Extension Developer** section, and choose the file
4. Paste your API key in the **API Key** field, select **Save**, and check that the extension is **Enabled**
5. In a chat, select **+ > Connectors** to see the Humbl tools

The extension loads every module your key allows. Versions before 2.1.0 stopped at startup ("Unable to connect to extension server") when the key did not include all four modules; install the latest file to fix that.

### Option C: npm install + config file (Cursor, Cline, Claude Desktop, and others)

**Step 1** — Install the server. This needs Node.js 18+ ([get it here](https://nodejs.org) if `node --version` doesn't work):

```bash
npm install -g @humblai/mcp-server
```

**Step 2** — Add this to your MCP config file, replacing `your-api-key-here`:

```json
{
  "mcpServers": {
    "humbl": {
      "command": "humbl-mcp-server",
      "args": [
        "--api-key=your-api-key-here"
      ]
    }
  }
}
```

Add `"--modules=advert,toplists"` to the args to load a subset.

**Config file locations:**

| Client | Path |
|---|---|
| Claude Desktop (Mac) | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Claude Desktop (Windows) | `%APPDATA%\Claude\claude_desktop_config.json` |
| Cursor | Settings → MCP → Edit config |
| Cline | VS Code settings → Cline → MCP Servers |

**Step 3** — Restart your AI client. The Humbl tools will appear automatically.

---

## Troubleshooting

**"--api-key is required"**
Check that `--api-key=your-key` is in the `args` array in your config.

**"Invalid or inactive API key"**
Ask your Humbl.ai administrator to verify the key is active.

**"Connection refused"**
The Humbl.ai API is unreachable. Check your internet connection or ask your admin if the server is running.

**"humbl-mcp-server: command not found"**
The install didn't finish, or npm's global folder isn't in your PATH. Re-run `npm install -g @humblai/mcp-server`. If it still fails, run `npm root -g` and point your config at the full path instead:

```json
"command": "node",
"args": ["<npm root -g output>/@humblai/mcp-server/dist/index.js", "--api-key=your-api-key-here"]
```

**"node: command not found"**
Node.js isn't installed or isn't in your PATH. Reinstall from [nodejs.org](https://nodejs.org).

**Tools don't appear in my AI client**
Restart the client after editing the config. Check for JSON syntax errors (missing commas, unclosed brackets).
