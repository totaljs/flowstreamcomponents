// FlowStream Tester
// Component: chatnotify.html
// A small fake server answers like the chat services.

const Http = require('http');

var requests = [];

var server = Http.createServer(function(req, res) {
	var body = '';
	req.on('data', chunk => body += chunk);
	req.on('end', function() {
		requests.push({ url: req.url, body: JSON.parse(body), type: req.headers['content-type'] });
		if (req.url === '/broken') {
			res.statusCode = 404;
			res.end('no_service');
		} else if (req.url === '/discord') {
			res.statusCode = 204;
			res.end();
		} else
			res.end('ok');
	});
});

server.listen(0, '127.0.0.1', function() {

	var base = 'http://127.0.0.1:' + server.address().port;

	require('../tester')(async function(describe, done) {

		await describe('chatnotify', async function(test, next) {

			var msg;

			test.configure({ service: 'slack', url: base + '/slack', username: 'Flow', title: 'Alert', timeout: 5000 });
			msg = await test.input('input', 'Server is down');
			var last = requests[requests.length - 1];
			test.ok(msg.output === 'output' && msg.data.status === 200 && last.body.text === '*Alert*\nServer is down' && last.body.username === 'Flow' && last.type === 'application/json', 'Slack');

			test.configure({ service: 'discord', url: base + '/discord', username: '', title: '' });
			msg = await test.input('input', { text: 'x'.repeat(2500), title: 'Long' });
			last = requests[requests.length - 1];
			test.ok(msg.output === 'output' && msg.data.status === 204 && last.body.content.length === 2000 && last.body.content.indexOf('**Long**') === 0, 'Discord limit of 2000 characters');

			test.configure({ service: 'teams', url: base + '/teams', title: 'Deploy' });
			msg = await test.input('input', 'Version 2 is live');
			last = requests[requests.length - 1];
			var card = last.body.attachments && last.body.attachments[0].content;
			test.ok(msg.output === 'output' && card.type === 'AdaptiveCard' && card.body[0].text === 'Deploy' && card.body[1].text === 'Version 2 is live', 'Teams Adaptive Card');

			test.configure({ service: 'googlechat', url: base + '/chat' });
			msg = await test.input('input', { text: 'Hi', title: '' });
			last = requests[requests.length - 1];
			test.ok(msg.output === 'output' && last.body.text === 'Hi', 'Google Chat');

			test.configure({ service: 'slack', url: base + '/broken' });
			msg = await test.input('input', 'Hello');
			test.ok(msg.output === 'error' && msg.data.error === 'HTTP 404: no_service', 'HTTP error');

			test.configure({ service: 'slack', url: 'file:///etc/passwd' });
			msg = await test.input('input', 'Hello');
			test.ok(msg.output === 'error' && msg.data.error === 'Invalid webhook URL', 'Only http and https');

			test.configure({ service: 'slack', url: base + '/slack' });
			msg = await test.input('input', { text: '' });
			test.ok(msg.output === 'error' && msg.data.error === 'No text', 'No text');

			server.close();
			next();
		});

		done();
	});
});
