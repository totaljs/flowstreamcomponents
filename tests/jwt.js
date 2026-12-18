// FlowStream Tester
// Component: jwt.html

const Crypto = require('crypto');

require('../tester')(async function(describe, done) {

	await describe('jwt', async function(test, next) {

		var secret = 'a-very-long-secret-key';
		var msg;

		test.configure({ operation: 'sign', algorithm: 'HS256', secret: secret, expire: '1 hour', issuer: 'flow', audience: 'app' });
		msg = await test.input('input', { id: 'user123' });
		var token = msg.data.token;
		test.ok(typeof(token) === 'string' && token.split('.').length === 3, 'Sign');

		var claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
		test.ok(claims.exp - claims.iat === 3600 && claims.iss === 'flow' && claims.aud === 'app', 'Sign adds exp, iss and aud');

		// The same token checked by an independent HMAC
		var parts = token.split('.');
		test.ok(Crypto.createHmac('sha256', secret).update(parts[0] + '.' + parts[1]).digest('base64url') === parts[2], 'Signature is standard');

		test.configure({ operation: 'verify', algorithm: 'HS256', secret: secret, issuer: 'flow', audience: 'app', leeway: 0 });
		msg = await test.input('input', 'Bearer ' + token);
		test.ok(msg.output === 'output' && msg.data.id === 'user123', 'Verify');

		msg = await test.input('input', { token: parts[0] + '.' + Buffer.from(JSON.stringify(Object.assign({}, claims, { id: 'admin' }))).toString('base64url') + '.' + parts[2] });
		test.ok(msg.output === 'error' && msg.data.error === 'Invalid signature', 'Changed claims are refused');

		var none = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url') + '.' + parts[1] + '.';
		msg = await test.input('input', none);
		test.ok(msg.output === 'error' && msg.data.error === 'Invalid algorithm', 'Algorithm "none" is refused');

		var hs512 = Buffer.from('{"alg":"HS512","typ":"JWT"}').toString('base64url') + '.' + parts[1];
		msg = await test.input('input', hs512 + '.' + Crypto.createHmac('sha512', secret).update(hs512).digest('base64url'));
		test.ok(msg.output === 'error' && msg.data.error === 'Invalid algorithm', 'Another algorithm is refused');

		test.configure({ operation: 'sign', algorithm: 'HS256', secret: secret, expire: '' });
		msg = await test.input('input', { id: 'old', exp: Math.floor(Date.now() / 1000) - 60 });
		test.configure({ operation: 'verify', algorithm: 'HS256', secret: secret, leeway: 0 });
		msg = await test.input('input', msg.data.token);
		test.ok(msg.output === 'error' && msg.data.error === 'Token expired', 'Expired token');

		test.configure({ operation: 'verify', algorithm: 'HS256', secret: secret, audience: 'other' });
		msg = await test.input('input', token);
		test.ok(msg.output === 'error' && msg.data.error === 'Invalid audience', 'Wrong audience');

		test.configure({ operation: 'verify', algorithm: 'HS256', secret: 'another-long-secret-key' });
		msg = await test.input('input', token);
		test.ok(msg.output === 'error' && msg.data.error === 'Invalid signature', 'Wrong secret');

		test.configure({ operation: 'sign', algorithm: 'HS256', secret: 'short' });
		msg = await test.input('input', { id: 1 });
		test.ok(msg.output === 'error', 'Short secret is refused');

		test.configure({ operation: 'verify', algorithm: 'HS256', secret: secret });
		msg = await test.input('input', 'not.a.token');
		test.ok(msg.output === 'error' && msg.data.error === 'Invalid token', 'Broken token');

		next();
	});

	done();
});
