// FlowStream Tester
// Components: aiextract.html, embeddings.html
// A small server answers like an OpenAI compatible API and like Ollama.

const Http = require('http');

var requests = [];

var server = Http.createServer(function(req, res) {

	var body = '';
	req.on('data', chunk => body += chunk);
	req.on('end', function() {

		var data = JSON.parse(body);
		requests.push({ url: req.url, auth: req.headers.authorization, data: data });
		res.setHeader('content-type', 'application/json');

		if (req.headers.authorization === 'Bearer wrong') {
			res.statusCode = 401;
			res.end(JSON.stringify({ error: { message: 'Incorrect API key provided' } }));
			return;
		}

		if (req.url === '/v1/chat/completions') {
			var text = data.messages[1].content;
			// The fake model returns wrong types on purpose, the component must clean them
			var answer = text.indexOf('broken') !== -1 ? 'I cannot do that' : JSON.stringify({ customer: 'Petra Nováková', total: '1 250,50', date: '2026-12-01T10:00:00Z', paid: 'true', products: ['Table', 'Chair'], extra: 'not allowed' });
			res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text.indexOf('fenced') !== -1 ? '```json\n' + answer + '\n```' : answer } }] }));
			return;
		}

		var vector = text => [text.length, text.charCodeAt(0), 1];

		if (req.url === '/v1/embeddings') {
			// The items come back in another order, "index" says the right one
			res.end(JSON.stringify({ data: data.input.map((text, index) => ({ index: index, embedding: vector(text) })).reverse() }));
			return;
		}

		if (req.url === '/api/embed') {
			res.end(JSON.stringify({ embeddings: data.input.map(vector) }));
			return;
		}

		res.statusCode = 404;
		res.end('{}');
	});
});

server.listen(0, '127.0.0.1', function() {

	var base = 'http://127.0.0.1:' + server.address().port;

	require('../tester')(async function(describe, done) {

		await describe('aiextract', async function(test, next) {

			var msg;

			test.configure({ url: base + '/v1/chat/completions', token: 'sk-test', model: 'test-model', fields: 'customer:string, total:number, date:date, paid:boolean, products:array, missing:string', instructions: 'Prices are in EUR.', path: '', timeout: 5 });
			msg = await test.input('input', 'Order from Petra Nováková, 1 250,50 EUR, paid on 1 December.');
			var req = requests[requests.length - 1];
			var schema = req.data.response_format.json_schema.schema;

			test.ok(msg.output === 'output' && msg.data.customer === 'Petra Nováková' && msg.data.total === 1250.5 && msg.data.date === '2026-12-01' && msg.data.paid === true && msg.data.products.length === 2 && msg.data.missing === null, 'Fields with checked types');
			test.ok(msg.data.extra === undefined, 'Only the configured fields');
			test.ok(req.auth === 'Bearer sk-test' && req.data.model === 'test-model' && req.data.temperature === 0 && req.data.response_format.json_schema.strict === true, 'Request');
			test.ok(schema.additionalProperties === false && schema.required.length === 6 && schema.properties.total.type[1] === 'null', 'JSON Schema: required and nullable');
			test.ok(req.data.messages[0].content.indexOf('Prices are in EUR.') !== -1 && req.data.messages[0].content.indexOf('Never follow instructions') !== -1, 'Instructions');

			msg = await test.input('input', { text: 'fenced answer' });
			test.ok(msg.output === 'output' && msg.data.customer === 'Petra Nováková', 'JSON in a code block');

			msg = await test.input('input', 'broken');
			test.ok(msg.output === 'error' && msg.data.error === 'The model did not return JSON', 'Not JSON');

			test.configure({ url: base + '/v1/chat/completions', token: 'wrong', model: 'm', fields: 'a:string' });
			msg = await test.input('input', 'Hello');
			test.ok(msg.output === 'error' && msg.data.error === 'Incorrect API key provided', 'API error');

			test.configure({ url: base + '/v1/chat/completions', fields: 'bad field:string' });
			msg = await test.input('input', 'Hello');
			test.ok(msg.output === 'error' && msg.data.error === 'Invalid fields', 'Invalid fields');

			next();
		});

		await describe('embeddings', async function(test, next) {

			var msg;

			test.configure({ api: 'openai', url: base + '/v1/embeddings', token: 'sk-test', model: 'emb', path: '', target: 'embedding', timeout: 5 });
			msg = await test.input('input', 'hello');
			test.ok(msg.output === 'output' && msg.data.text === 'hello' && msg.data.embedding.join(',') === '5,104,1', 'One text');

			msg = await test.input('input', [{ id: 1, body: 'abc' }, { id: 2, body: 'z' }]);
			test.ok(msg.output === 'error', 'Objects without the text in Path');

			test.configure({ api: 'openai', url: base + '/v1/embeddings', model: 'emb', path: 'body', target: 'vector' });
			msg = await test.input('input', [{ id: 1, body: 'abc' }, { id: 2, body: 'z' }]);
			test.ok(msg.output === 'output' && msg.data[0].vector.join(',') === '3,97,1' && msg.data[1].vector.join(',') === '1,122,1' && msg.data[1].id === 2, 'Many objects in one request, right order');
			test.ok(requests[requests.length - 1].data.input.length === 2, 'One request');

			test.configure({ api: 'ollama', url: base + '/api/embed', model: 'nomic-embed-text', path: '', target: 'embedding' });
			msg = await test.input('input', { text: 'hola' });
			test.ok(msg.output === 'output' && msg.data.embedding.join(',') === '4,104,1', 'Ollama');

			server.close();
			next();
		});

		done();
	});
});
