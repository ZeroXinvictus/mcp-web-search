# Web Search MCP Server

This server uses the [Google search script](gsearch.cjs) by zeprh (slightly modified) to return search results.

## Dependencies

- `@modelcontextprotocol/sdk`
- `solveku` (for headless browsing)

## Running

```bash
cd servers/search
npm install
node server.js
```

## Tools

### search_web

- **query** (required)
- **num** (optional, default 10)
- **hl** (optional, default 'en')

Returns a plain text list of results.

## Notes

If Google blocks the simple HTTP request, the script automatically falls back to a headless browser via `solveku`. This may be slower but ensures results.
