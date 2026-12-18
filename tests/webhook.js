// FlowStream Tester
// Component: webhook.html
// The test starts the Total.js web server and sends signed requests.

const Http = require('http');
const Crypto = require('crypto');

const PORT = 8000 + Math.floor(Math.random() * 1000);

var post = function(url, body, headers) {
	return new Promise(function(resolve) {
		var data = Buffer.from(body);
		headers = Object.assign({ 'content-type': 'application/json', 'content-length': data.length }, headers);
		var req = Http.request({ method: 'POST', host: '127.0.0.1', port: PORT, path: url, headers: headers }, function(res) {
			var text = '';
			res.on('data', chunk => text += chunk);
			res.on('end', () => resolve({ status: res.statusCode, body: text }));
		});
		req.on('error', err => resolve({ status: 0, body: err.message }));
		req.end(data);
	});
};

var hmac = (secret, data, encoding) => Crypto.createHmac('sha256', secret).update(data).digest(encoding || 'hex');
var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

require('../tester')(async function(describe, done) {

	this.timeout = 20000;

	if (F.is5)
		F.http({ ip: '127.0.0.1', port: PORT, load: 'none' });
	else
		F.http('release', { ip: '127.0.0.1', port: PORT });

	await wait(1000);

	await describe('webhook', async function(test, next) {

		var received = [];
		test.output = msg => received.push(msg);

		// The body is signed exactly as it comes, with spaces and the order of keys
		var body = '{ "action": "opened",  "number": 7 }';

		test.configure({ url: '/hooks/github/', provider: 'github', secret: 'gh-secret', tolerance: 300, limit: 1024 });
		await wait(100);
		var res = await post('/hooks/github/', body, { 'x-hub-signature-256': 'sha256=' + hmac('gh-secret', body) });
		await wait(50);
		test.ok(res.status === 200 && received.length === 1 && received[0].output === 'output' && received[0].data.body.number === 7, 'GitHub: valid signature');

		res = await post('/hooks/github/', body.replace('7', '8'), { 'x-hub-signature-256': 'sha256=' + hmac('gh-secret', body) });
		await wait(50);
		test.ok(res.status === 401 && received[1] && received[1].output === 'invalid', 'GitHub: changed body is refused');

		res = await post('/hooks/github/', body, {});
		await wait(50);
		test.ok(res.status === 401, 'GitHub: missing signature is refused');

		var now = Math.floor(Date.now() / 1000);
		test.configure({ url: '/hooks/stripe/', provider: 'stripe', secret: 'whsec_test', tolerance: 300, limit: 1024 });
		await wait(100);
		res = await post('/hooks/stripe/', body, { 'stripe-signature': 't=' + now + ',v1=' + hmac('whsec_test', now + '.' + body) + ',v0=abc' });
		test.ok(res.status === 200, 'Stripe: valid signature');

		res = await post('/hooks/stripe/', body, { 'stripe-signature': 't=' + (now - 600) + ',v1=' + hmac('whsec_test', (now - 600) + '.' + body) });
		test.ok(res.status === 401, 'Stripe: old timestamp is refused');

		res = await post('/hooks/github/', body, { 'x-hub-signature-256': 'sha256=' + hmac('gh-secret', body) });
		test.ok(res.status === 404, 'Reconfigure removes the old route');

		var verify = test.instance.module.verify;
		var raw = Buffer.from('token=abc&text=hi');

		test.ok(verify({ provider: 'slack', secret: 'slack-secret' }, { 'x-slack-request-timestamp': now + '', 'x-slack-signature': 'v0=' + hmac('slack-secret', 'v0:' + now + ':' + raw) }, raw) === '', 'Slack: valid signature');
		test.ok(verify({ provider: 'shopify', secret: 'shop' }, { 'x-shopify-hmac-sha256': hmac('shop', raw, 'base64') }, raw) === '', 'Shopify: valid signature');
		test.ok(verify({ provider: 'token', secret: 'gitlab-token', header: 'X-Gitlab-Token' }, { 'x-gitlab-token': 'gitlab-token' }, raw) === '', 'Token: valid');
		test.ok(verify({ provider: 'token', secret: 'gitlab-token', header: 'X-Gitlab-Token' }, { 'x-gitlab-token': 'other' }, raw) !== '', 'Token: wrong token');
		test.ok(verify({ provider: 'custom', secret: 's', header: 'X-Signature', algorithm: 'sha512', encoding: 'base64', prefix: 'v1=' }, { 'x-signature': 'v1=' + Crypto.createHmac('sha512', 's').update(raw).digest('base64') }, raw) === '', 'Custom HMAC');
		test.ok(verify({ provider: 'github', secret: '' }, {}, raw) === 'No secret', 'Secret is required');

		test.instance.close();
		next();
	});

	done();
});
