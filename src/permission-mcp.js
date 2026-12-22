// Small MCP server (stdio) that Claude Code runs to pass permission requests to the board.
import { createInterface } from 'node:readline';
import { askNeaps } from './ask-client.js';

const url = process.env.NEAPS_ASK_URL;
const send = (id, body) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...body })}\n`);

async function decide({ tool_name: tool, input }) {
  try {
    if (await askNeaps(url, tool, input)) return { behavior: 'allow', updatedInput: input };
    return { behavior: 'deny', message: 'The user denied this command. Find another way, or finish without it.' };
  } catch (e) {
    return { behavior: 'deny', message: `NEAPS could not be reached: ${e.message}` };
  }
}

createInterface({ input: process.stdin }).on('line', async (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return; // notifications get no reply
  if (m.method === 'initialize') {
    send(m.id, { result: {
      protocolVersion: m.params?.protocolVersion ?? '2025-06-18',
      capabilities: { tools: {} }, serverInfo: { name: 'neaps', version: '1.0.0' },
    } });
  } else if (m.method === 'tools/list') {
    send(m.id, { result: { tools: [{
      name: 'approve', description: 'Asks the user for permission on the NEAPS board.',
      inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } }, required: ['tool_name', 'input'] },
    }] } });
  } else if (m.method === 'tools/call') {
    send(m.id, { result: { content: [{ type: 'text', text: JSON.stringify(await decide(m.params?.arguments ?? {})) }] } });
  } else if (m.method === 'ping') send(m.id, { result: {} });
  else send(m.id, { error: { code: -32601, message: 'Not supported' } });
}).on('close', () => process.exit(0));
