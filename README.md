# MCP Web Search

A Model Context Protocol (MCP) server that performs Google web searches using a headless browser (via solveku) and returns structured results.

## Features

- `search_web` tool: takes a query, optional result count and language, returns titles, URLs, and snippets.
- Falls back to headless browser when Google blocks the simple HTTP request.
- Outputs as plain text (but you can parse JSON from the underlying `gsearch.cjs` if needed).

## Installation

```bash
git clone https://github.com/ZeroXinvictus/mcp-web-search.git
cd mcp-web-search
npm install
```

## Running the server

```bash
node server.js
```

## Register with OpenCode

```bash
opencode mcp add web-search --global -- node /path/to/mcp-web-search/server.js
```

After that, the tool `search_web` will be available in your OpenCode sessions.

## Usage from an agent

The agent can call:

```json
{
  "name": "search_web",
  "arguments": {
    "query": "latest news about AI",
    "num": 5,
    "hl": "en"
  }
}
```

The response content is a plain text listing of results.

## How it works

- The server spawns `gsearch.cjs` (a standalone Google search script) with the given query.
- `gsearch.cjs` first attempts a simple HTTP fetch; if blocked, it uses `solveku` (headless browser) to fetch real results.
- Results are returned as JSON, which the server converts to a readable text block.

## Credits

Original search script by [zeprh](https://whatsapp.com/channel/0029Vb97VNUKGGGLCJzLVe0V) (shared via Pastebin). Adapted as MCP server by [ZeroXinvictus](https://github.com/ZeroXinvictus).

## License

MIT
