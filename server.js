#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const gsearchPath = join(__dirname, 'gsearch.cjs');

const server = new Server(
  {
    name: 'web-search',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'search_web',
      description: 'Perform a web search on Google and return results (titles, URLs, snippets).',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query',
          },
          num: {
            type: 'number',
            description: 'Number of results (default 10)',
            default: 10,
          },
          hl: {
            type: 'string',
            description: 'Language code (e.g., en, id). Default en',
            default: 'en',
          },
        },
        required: ['query'],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name !== 'search_web') {
    throw new Error(`Unknown tool: ${request.params.name}`);
  }
  const { query, num = 10, hl = 'en' } = request.params.arguments;

  const env = { ...process.env, GSEARCH_NUM: String(num), GSEARCH_HL: String(hl) };

  const child = spawn('node', [gsearchPath, query], {
    cwd: __dirname,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
    env,
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (data) => { stdout += data; });
  child.stderr.on('data', (data) => { stderr += data; });

  const exitCode = await new Promise((resolve, reject) => {
    child.on('close', resolve);
    child.on('error', reject);
  });

  if (exitCode !== 0) {
    throw new Error(`Search failed: ${stderr}`);
  }

  const result = JSON.parse(stdout);
  if (!result.ok) {
    throw new Error(result.error?.message || 'Search error');
  }

  const text = result.results.map((item, index) => {
    return `[${index+1}] ${item.title}\n${item.url}\n${item.snippet || ''}\n`;
  }).join('\n');

  return {
    content: [
      {
        type: 'text',
        text,
      },
    ],
  };
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('MCP Web Search server running on stdio');
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});