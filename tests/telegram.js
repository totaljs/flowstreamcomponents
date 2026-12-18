// FlowStream Tester
// Components: telegram.html, telegramreceive.html
// A small fake Telegram Bot API server answers the requests.

const Http = require('http');

var requests = [];
var updates = [
	{ update_id: 100, message: { message_id: 1, date: 1766000000, text: 'Hello bot', chat: { id: 111, type: 'private' }, from: { id: 111, first_name: 'Petra', username: 'petra' } } },
	{ update_id: 101, message: { message_id: 2, date: 1766000001, text: 'Spam', chat: { id: 999, type: 'private' }, from: { id: 999, first_name: 'Unknown' } } }
];

var server = Http.createServer(function(req, res) {

	var body = '';
	req.on('data', chunk => body += chunk);
	req.on('end', function() {

		var data = body ? JSON.parse(body) : {};
		var match = req.url.match(/^\/bot([^/]+)\/(\w+)$/);
		requests.push({ token: match && match[1], method: match && match[2], data: data });
		res.setHeader('Content-Type', 'application/json');

		if (!match || match[1] !== 'TOKEN123') {
			res.statusCode = 401;
			res.end(JSON.stringify({ ok: false, error_code: 401, description: 'Unauthorized' }));
			return;
		}

		if (match[2] === 'getUpdates') {
			var list = updates.filter(u => !data.offset || u.update_id >= data.offset);
			if (list.length)
				res.end(JSON.stringify({ ok: true, result: list }));
			else
				setTimeout(() => res.end(JSON.stringify({ ok: true, result: [] })), 300);
			return;
		}

		if (match[2] === 'sendMessage' && !data.text) {
			res.statusCode = 400;
			res.end(JSON.stringify({ ok: false, description: 'Bad Request: message text is empty' }));
			return;
		}

		res.end(JSON.stringify({ ok: true, result: { message_id: 55, chat: { id: data.chat_id }, text: data.text } }));
	});
});

server.listen(0, '127.0.0.1', function() {

	var api = 'http://127.0.0.1:' + server.address().port;

	require('../tester')(async function(describe, done) {

		this.timeout = 15000;

		await describe('telegram', async function(test, next) {

			var msg;

			test.configure({ token: 'TOKEN123', chatid: '111', parse: 'HTML', silent: true, preview: false, api: api });
			msg = await test.input('input', 'Hello <b>Petra</b>');
			var last = requests[requests.length - 1];
			test.ok(msg.output === 'output' && msg.data.message_id === 55, 'Send text');
			test.ok(last.method === 'sendMessage' && last.data.chat_id === '111' && last.data.parse_mode === 'HTML' && last.data.disable_notification === true && last.data.link_preview_options.is_disabled === true, 'Request parameters');

			msg = await test.input('input', { method: 'sendLocation', chatid: '222', latitude: 40.4, longitude: -3.7 });
			last = requests[requests.length - 1];
			test.ok(msg.output === 'output' && last.method === 'sendLocation' && last.data.chat_id === '222' && last.data.latitude === 40.4, 'Other method');

			msg = await test.input('input', { method: '../getMe' });
			test.ok(msg.output === 'error' && msg.data.error === 'Invalid method', 'Invalid method');

			test.configure({ token: 'WRONG', chatid: '111', api: api });
			msg = await test.input('input', 'Hello');
			test.ok(msg.output === 'error' && msg.data.error === 'Unauthorized', 'Wrong token');

			next();
		});

		await describe('telegramreceive', async function(test, next) {

			var received = [];
			test.output = msg => received.push(msg.data);
			test.configure({ token: 'TOKEN123', chats: '111', types: 'message', api: api });

			await new Promise(resolve => setTimeout(resolve, 1000));

			var polls = requests.filter(r => r.method === 'getUpdates');
			test.ok(received.length === 1 && received[0].text === 'Hello bot' && received[0].chatid === '111' && received[0].from.name === 'Petra', 'Receives allowed chat');
			test.ok(polls.length >= 2 && polls[polls.length - 1].data.offset === 102, 'Offset confirms read updates');

			test.instance.close();
			var count = requests.length;
			await new Promise(resolve => setTimeout(resolve, 800));
			test.ok(requests.length <= count + 1, 'Close stops polling');

			server.close();
			next();
		});

		done();
	});
});
