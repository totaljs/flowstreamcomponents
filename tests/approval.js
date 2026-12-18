// FlowStream Tester
// Component: approval.html
// The test starts the Total.js web server and decides through the page.

const Http = require('http');

const PORT = 8000 + Math.floor(Math.random() * 1000);

var request = function(method, path, body) {
	return new Promise(function(resolve) {
		var data = body ? Buffer.from(body) : null;
		var headers = data ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': data.length } : {};
		var req = Http.request({ method: method, host: '127.0.0.1', port: PORT, path: path, headers: headers }, function(res) {
			var text = '';
			res.on('data', chunk => text += chunk);
			res.on('end', () => resolve({ status: res.statusCode, body: text, headers: res.headers }));
		});
		req.on('error', err => resolve({ status: 0, body: err.message }));
		req.end(data);
	});
};

var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

require('../tester')(async function(describe, done) {

	this.timeout = 20000;

	if (F.is5)
		F.http({ ip: '127.0.0.1', port: PORT, load: 'none' });
	else
		F.http('release', { ip: '127.0.0.1', port: PORT });

	await wait(1000);

	await describe('approval', async function(test, next) {

		var received = [];
		test.output = msg => received.push(msg);

		test.configure({ baseurl: 'https://flow.example.com/', url: '/approval/', title: 'Approval', timeout: 60 });
		await wait(200);

		await test.input('input', { title: 'Refund 120 EUR', text: 'Order <1234> asks for a refund.', amount: 120 });
		var req = received[0];
		var token = req && req.data.token;
		test.ok(req && req.output === 'request' && (/^[a-f0-9]{64}$/).test(token) && req.data.url === 'https://flow.example.com/approval/' + token + '/' && req.data.approve === 'approve:' + token, 'Request with a link and codes');

		var res = await request('GET', '/approval/' + token + '/');
		test.ok(res.status === 200 && res.body.indexOf('Refund 120 EUR') !== -1 && res.body.indexOf('Order &lt;1234&gt;') !== -1 && res.body.indexOf('<form method="POST">') !== -1, 'The page shows the question (escaped)');
		test.ok((res.headers['cache-control'] || '').indexOf('no-store') !== -1, 'The page is not cached');
		await wait(50);
		test.ok(received.length === 1, 'Opening the link decides nothing');

		res = await request('POST', '/approval/' + token + '/', 'decision=approve');
		await wait(50);
		var msg = received[1];
		test.ok(res.status === 200 && res.body.indexOf('Approved') !== -1 && msg && msg.output === 'approved' && msg.data.amount === 120 && msg.repo.approval.decision === 'approved' && msg.repo.approval.by.indexOf('web:') === 0, 'Approve through the page');

		res = await request('POST', '/approval/' + token + '/', 'decision=reject');
		await wait(50);
		test.ok(res.status === 404 && received.length === 2, 'A request is decided only once');

		res = await request('GET', '/approval/' + 'a'.repeat(64) + '/');
		test.ok(res.status === 404, 'Unknown token');

		// A decision from another channel, e.g. a Telegram button
		await test.input('input', 'Publish the article?');
		token = received[2].data.token;
		test.tester.flowstream.trigger(test.instance.id + '__decision', 'reject:' + token);
		await wait(50);
		test.ok(received[3] && received[3].output === 'rejected' && received[3].data === 'Publish the article?', 'Reject through the Decision input');

		test.configure({ baseurl: '', url: '/approval/', title: 'Approval', timeout: 1 });
		await test.input('input', { text: 'Too late' });
		await wait(1200);
		test.ok(received[5] && received[5].output === 'timeout', 'Timeout');
		test.ok(test.current_status && test.current_status.pending === 0, 'Nothing is waiting');

		test.instance.close();
		next();
	});

	done();
});
