const cases = [
  { tags: ['conveyor', 'コンベア', '搬送', 'stop', '停止', 'fault', '警報'], observation: '停止表示が点灯し、警報表示は消灯。', question: '停止表示は通常停止時にも点灯するか。', rationale: '通常停止時と同じなら、表示だけで停止のきっかけは絞れない。' },
  { tags: ['pump', 'ポンプ', '流量', 'flow', 'pressure', '圧力'], observation: '運転表示は通常どおりだが、流量が低下。', question: '運転表示と流量の変化は同じ時刻に起きたか。', rationale: '表示とプロセス値を分けて時系列を確認する。' },
  { tags: ['fan', '送風機', 'ファン', '振動', 'vibration'], observation: '送風機の振動が増加。', question: '振動の増加は特定の運転条件に限られるか。', rationale: '同じ運転条件での通常値と比較し、変化の条件を整理する。' },
];
const name = 'search_maintenance_cases';
const tool = {
  name,
  description: 'Search fictional maintenance training cases for observations and follow-up questions. Pass only a short, non-sensitive symptom or equipment category.',
  inputSchema: { type: 'object', properties: { query: { type: 'string', minLength: 1, maxLength: 160 } }, required: ['query'], additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};

function resultFor(query) {
  const normalized = query.normalize('NFKC').toLowerCase();
  return cases.map(entry => ({
    entry, score: entry.tags.filter(tag => normalized.includes(tag)).length,
  })).filter(({score}) => score > 0).sort((a, b) => b.score - a.score)
    .slice(0, 2).map(({entry: {observation, question, rationale}}) => ({observation, question, rationale}));
}

const modern = '2026-07-28';
const handshakeVersions = ['2025-11-25', '2025-06-18', '2025-03-26'];
const serverInfo = { name: 'fictionia-knowledge-bank', version: '1.0.0' };

export function mcp(message) {
  const response = payload => Response.json({ jsonrpc: '2.0', id: message?.id ?? null, ...payload });
  const error = (code, message) => response({ error: { code, message } });
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return error(-32600, 'Invalid request');
  if (!Object.hasOwn(message, 'id')) return new Response(null, { status: 202 });
  switch (message.method) {
    case 'server/discover':
      return response({ result: { supportedVersions: [modern], capabilities: { tools: {} }, serverInfo } });
    case 'initialize': {
      const requested = message.params?.protocolVersion;
      const protocolVersion = handshakeVersions.includes(requested) ? requested : handshakeVersions[0];
      return response({ result: { protocolVersion, capabilities: { tools: {} }, serverInfo } });
    }
    case 'ping': return response({ result: {} });
    case 'tools/list': return response({ result: { tools: [tool] } });
    case 'tools/call': {
      if (message.params?.name !== name) return error(-32602, 'Unknown tool');
      const args = message.params?.arguments;
      const query = args?.query;
      const valid = typeof query === 'string' && query.trim().length > 0 &&
        Array.from(query).length <= 160 && Object.keys(args).length === 1;
      const content = valid
        ? { fictional: true, matches: resultFor(query), guidance: 'Use only as a reference for what to ask next. Base conclusions on the current observations.' }
        : { error: 'Provide a short symptom or equipment category (1–160 characters).' };
      return response({ result: { isError: !valid, content: [{ type: 'text', text: JSON.stringify(content) }] } });
    }
    default: return error(-32601, 'Method not found');
  }
}

