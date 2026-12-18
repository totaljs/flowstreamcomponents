// FlowStream Tester
// Component: s3.html
//
// 1. The signature is checked with the examples from the AWS documentation.
// 2. Operations run against an S3 compatible server, e.g. SeaweedFS:
//    S3_ENDPOINT=http://127.0.0.1:9010 S3_ACCESSKEY=... S3_SECRETKEY=... node tests/s3.js

const Http = require('http');
const Fs = require('fs');
const Path = require('path');
const Os = require('os');

const ENDPOINT = process.env.S3_ENDPOINT || 'http://127.0.0.1:9010';
const ACCESSKEY = process.env.S3_ACCESSKEY || 'testaccesskey';
const SECRETKEY = process.env.S3_SECRETKEY || 'testsecretkey123';
const BUCKET = 'flowtest' + Date.now().toString(36);

require('../tester')(async function(describe, done) {

	this.timeout = 30000;

	await describe('s3', async function(test, next) {

		var sign = test.instance.module.sign;

		// https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
		var example = { region: 'us-east-1', accesskey: 'AKIAIOSFODNN7EXAMPLE', secretkey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', date: new Date('2013-05-24T00:00:00Z'), host: 'examplebucket.s3.amazonaws.com' };

		var signed = sign(Object.assign({ method: 'GET', path: '/test.txt', headers: { range: 'bytes=0-9' } }, example));
		test.ok(signed.signature === 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41', 'AWS example: GET object');

		signed = sign(Object.assign({ method: 'GET', path: '/', query: { lifecycle: '' } }, example));
		test.ok(signed.signature === 'fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543', 'AWS example: GET bucket lifecycle');

		signed = sign(Object.assign({ method: 'GET', path: '/', query: { 'max-keys': '2', prefix: 'J' } }, example));
		test.ok(signed.signature === '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7', 'AWS example: list objects');

		// https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
		signed = sign(Object.assign({ method: 'GET', path: '/test.txt', presign: 86400 }, example));
		test.ok(signed.signature === 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404', 'AWS example: presigned URL');

		// Is there a server?
		var endpoint = new URL(ENDPOINT);
		var online = await new Promise(function(resolve) {
			var headers = sign({ method: 'PUT', host: endpoint.host, path: '/' + BUCKET, region: 'us-east-1', accesskey: ACCESSKEY, secretkey: SECRETKEY }).headers;
			headers.host = endpoint.host;
			var req = Http.request({ method: 'PUT', host: endpoint.hostname, port: endpoint.port, path: '/' + BUCKET, headers: headers }, res => {
				res.resume();
				resolve(res.statusCode < 300);
			});
			req.on('error', () => resolve(false));
			req.end();
		});

		if (!online) {
			console.log('[SKIPPED] S3 storage - no S3 server at ' + ENDPOINT);
			next();
			return;
		}

		var config = { endpoint: ENDPOINT, region: 'us-east-1', bucket: BUCKET, accesskey: ACCESSKEY, secretkey: SECRETKEY, pathstyle: true, operation: 'get', type: 'buffer', expire: 600, limit: 1, timeout: 10000, root: '' };
		var msg;

		test.configure(config);

		msg = await test.input('input', { operation: 'put', key: 'docs/hello world.txt', data: 'Hola Petra' });
		test.ok(msg.output === 'output' && msg.data.size === 10 && !!msg.data.etag, 'Put text (key with a space)');

		msg = await test.input('input', { operation: 'put', key: 'docs/data.json', data: { a: 1, ñ: 'ü' } });
		test.ok(msg.output === 'output', 'Put JSON');

		msg = await test.input('input', { key: 'docs/hello world.txt', output: 'text' });
		test.ok(msg.output === 'output' && msg.data.data === 'Hola Petra' && msg.data.type.indexOf('text/plain') === 0, 'Get text');

		msg = await test.input('input', { key: 'docs/data.json', output: 'json' });
		test.ok(msg.data.data && msg.data.data.a === 1 && msg.data.data['ñ'] === 'ü', 'Get JSON');

		var tmp = Fs.mkdtempSync(Path.join(Os.tmpdir(), 's3-'));
		var big = Buffer.alloc(1.5 * 1024 * 1024, 7);
		Fs.writeFileSync(Path.join(tmp, 'big.bin'), big);

		msg = await test.input('input', { operation: 'put', key: 'big.bin', filename: Path.join(tmp, 'big.bin') });
		test.ok(msg.output === 'output' && msg.data.size === big.length, 'Put a file (streamed)');

		msg = await test.input('input', 'big.bin');
		test.ok(msg.output === 'error' && msg.data.error.indexOf('limit') !== -1, 'Limit for objects in messages');

		msg = await test.input('input', { key: 'big.bin', filename: Path.join(tmp, 'copy.bin') });
		test.ok(msg.output === 'output' && Fs.readFileSync(Path.join(tmp, 'copy.bin')).equals(big), 'Get into a file');

		test.configure(Object.assign({}, config, { root: tmp }));
		msg = await test.input('input', { key: 'big.bin', filename: '../escape.bin' });
		test.ok(msg.output === 'error' && msg.data.error === 'Access denied', 'Root directory');
		test.configure(config);

		msg = await test.input('input', { operation: 'list', prefix: 'docs/' });
		var keys = msg.data.items ? msg.data.items.map(item => item.key).sort() : [];
		test.ok(msg.output === 'output' && keys.length === 2 && keys[0] === 'docs/data.json' && keys[1] === 'docs/hello world.txt', 'List with prefix');

		msg = await test.input('input', { operation: 'url', key: 'docs/hello world.txt', expire: 60 });
		var body = await new Promise(resolve => Http.get(msg.data.url, res => {
			var data = '';
			res.on('data', chunk => data += chunk);
			res.on('end', () => resolve(res.statusCode + ' ' + data));
		}).on('error', e => resolve(e.message)));
		test.ok(body === '200 Hola Petra', 'Presigned URL downloads the object');

		msg = await test.input('input', { operation: 'delete', key: 'docs/hello world.txt' });
		test.ok(msg.output === 'output', 'Delete');

		msg = await test.input('input', { key: 'docs/hello world.txt' });
		test.ok(msg.output === 'error', 'Deleted object is gone');

		test.configure(Object.assign({}, config, { secretkey: 'wrong-secret' }));
		msg = await test.input('input', 'docs/data.json');
		test.ok(msg.output === 'error', 'Wrong secret key is refused');

		test.configure(config);
		for (let key of ['docs/data.json', 'big.bin'])
			await test.input('input', { operation: 'delete', key: key });

		Fs.rmSync(tmp, { recursive: true, force: true });
		next();
	});

	done();
});
