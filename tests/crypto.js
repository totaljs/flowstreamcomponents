// FlowStream Tester
// Component: crypto.html

require('../tester')(async function(describe, done) {

	await describe('crypto', async function(test, next) {

		var msg;

		test.configure({ operation: 'hash', algorithm: 'sha256', encoding: 'hex' });
		msg = await test.input('input', 'abc');
		test.ok(msg.data === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'SHA256');

		test.configure({ operation: 'hmac', algorithm: 'sha256', encoding: 'hex', key: 'key' });
		msg = await test.input('input', 'The quick brown fox jumps over the lazy dog');
		test.ok(msg.data === 'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8', 'HMAC SHA256');

		test.configure({ operation: 'hash', algorithm: 'whirlpool' });
		msg = await test.input('input', 'abc');
		test.ok(msg.output === 'error' && msg.data.error === 'Unsupported algorithm', 'Unknown algorithm is refused');

		test.configure({ operation: 'encrypt', encoding: 'base64', key: 'my secret key' });
		msg = await test.input('input', { name: 'Petra', age: 30 });
		var encrypted = msg.data;
		test.ok(typeof(encrypted) === 'string' && encrypted.indexOf('Petra') === -1, 'Encrypt');

		msg = await test.input('input', { name: 'Petra', age: 30 });
		test.ok(msg.data !== encrypted, 'Encrypt uses a random IV');

		test.configure({ operation: 'decrypt', encoding: 'base64', key: 'my secret key' });
		msg = await test.input('input', encrypted);
		test.ok(msg.data && msg.data.name === 'Petra' && msg.data.age === 30, 'Decrypt');

		test.configure({ operation: 'decrypt', encoding: 'base64', key: 'another key' });
		msg = await test.input('input', encrypted);
		test.ok(msg.output === 'error' && msg.data.error === 'Unable to decrypt data', 'Decrypt with a wrong key fails');

		var tampered = Buffer.from(encrypted, 'base64');
		tampered[tampered.length - 1] ^= 1;
		test.configure({ operation: 'decrypt', encoding: 'base64', key: 'my secret key' });
		msg = await test.input('input', tampered.toString('base64'));
		test.ok(msg.output === 'error', 'Decrypt of changed data fails');

		test.configure({ operation: 'base64encode' });
		msg = await test.input('input', 'Hola');
		test.ok(msg.data === 'SG9sYQ==', 'Base64 encode');

		test.configure({ operation: 'base64decode' });
		msg = await test.input('input', 'SG9sYQ==');
		test.ok(msg.data === 'Hola', 'Base64 decode');

		test.configure({ operation: 'uuid' });
		msg = await test.input('input', null);
		test.ok((/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/).test(msg.data), 'UUID');

		test.configure({ operation: 'hash', algorithm: 'sha256', encoding: 'hex', path: 'user.password', target: 'user.hash' });
		msg = await test.input('input', { user: { password: 'abc' } });
		test.ok(msg.data.user.hash === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' && msg.data.user.password === 'abc', 'Path and target');

		next();
	});

	done();
});
