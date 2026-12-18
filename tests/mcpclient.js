// FlowStream Tester
// Component: mcpclient.html
// A small MCP server (Streamable HTTP): JSON answers, Server-Sent Events and sessions.

const Http = require('http');

var sessions = new Set();
var log = [];

var server = Http.createServer(function(req, res) {

	var body = '';
	req.on('data', chunk => body += chunk);
	req.on('end', function() {

		if (req.headers.authorization !== 'Bearer mcp-token') {
			res.statusCode = 401;
			res.end();
			return;
		}

		if (req.method === 'DELETE') {
			sessions.delete(req.headers['mcp-session-id']);
			log.push('DELETE');
			res.end();
			return;
		}

		var msg = JSON.parse(body);
		log.push(msg.method);

		var json = function(result, headers) {
			res.writeHead(200, Object.assign({ 'content-type': 'application/json' }, headers));
			res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: result }));
		};

		if (msg.method === 'initialize') {
			var id = 'session-' + Date.now() + Math.random();
			sessions.add(id);
			json({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'test', version: '1' } }, { 'mcp-session-id': id });
			return;
		}

		if (!sessions.has(req.headers['mcp-session-id'])) {
			res.statusCode = 404;
			res.end();
			return;
		}

		if (msg.method === 'notifications/initialized') {
			res.statusCode = 202;
			res.end();
			return;
		}

		if (msg.method === 'tools/list') {
			if (!msg.params.cursor) {
				json({ tools: [{ name: 'search', description: 'Searches documents', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } }], nextCursor: 'page2' });
			} else
				json({ tools: [{ name: 'fail', description: 'Always fails', inputSchema: { type: 'object', properties: {} } }] });
			return;
		}

		if (msg.method === 'tools/call') {

			if (msg.params.name === 'fail') {
				json({ content: [{ type: 'text', text: 'Something broke' }], isError: true });
				return;
			}

			// The answer comes as an event, the stream stays open
			res.writeHead(200, { 'content-type': 'text/event-stream' });
			res.write('event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: { progress: 1 } }) + '\n\n');
			res.write('event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'Found: ' + msg.params.arguments.query }], structuredContent: { count: 1, query: msg.params.arguments.query } } }) + '\n\n');
			return;
		}

		res.writeHead(200, { 'content-type': 'application/json' });
		res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } }));
	});
});

var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

server.listen(0, '127.0.0.1', function() {

	var url = 'http://127.0.0.1:' + server.address().port + '/mcp';

	require('../tester')(async function(describe, done) {

		this.timeout = 20000;

		await describe('mcpclient', async function(test, next) {

			var msg;

			test.configure({ url: url, token: 'mcp-token', register: true, prefix: 'mcp_', allow: '', timeout: 5 });

			for (let i = 0; i < 50 && !(test.current_status && test.current_status.online); i++)
				await wait(100);

			test.ok(test.current_status && test.current_status.online && test.current_status.tools === 2, 'Connects and lists tools from all pages');

			msg = await test.input('input', { tool: 'search', arguments: { query: 'invoice' } });
			test.ok(msg.output === 'output' && msg.data.text === 'Found: invoice' && msg.data.structured.count === 1, 'Calls a tool (answer as an event)');

			msg = await test.input('input', { tool: 'fail' });
			test.ok(msg.output === 'error' && msg.data.error === 'Something broke', 'Tool error goes to Error');

			msg = await test.input('input', { method: 'tools/list' });
			test.ok(msg.output === 'output' && msg.data.length === 2 && msg.data[0].schema.required[0] === 'query', 'Lists tools');

			// The server forgets the session, the client makes a new one
			sessions.clear();
			msg = await test.input('input', { tool: 'search', arguments: { query: 'again' } });
			test.ok(msg.output === 'output' && msg.data.text === 'Found: again', 'New session after the old one expired');

			if (F.is5) {
				var action = F.actions.mcp_search;
				var tool = action && action.jsinput.toAITool('mcp_search');
				test.ok(action && action.istool && tool.function.parameters.required[0] === 'query' && tool.function.description === 'Searches documents', 'Tools registered for the AI Agent');
				var result = await new Promise(resolve => ACTION('mcp_search', { query: 'agent' }).callback((err, response) => resolve(err || response)));
				test.ok(result && result.query === 'agent', 'The AI Agent can run a registered tool');
			}

			test.configure({ url: url, token: 'wrong', register: true });
			for (let i = 0; i < 30 && !(test.current_status && test.current_status.error); i++)
				await wait(100);
			test.ok(test.current_status && test.current_status.error === 'Unauthorized' && !test.current_status.online, 'Wrong token');
			test.ok(!F.is5 || !F.actions.mcp_search, 'Reconfigure removes the registered tools');

			test.configure({ url: url, token: 'mcp-token', register: false });
			await wait(500);
			var count = log.filter(item => item === 'DELETE').length;
			test.instance.close();
			await wait(300);
			test.ok(log.filter(item => item === 'DELETE').length === count + 1, 'Close ends the session');

			server.close();
			next();
		});

		done();
	});
});
