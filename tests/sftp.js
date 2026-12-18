// FlowStream Tester
// Component: sftp.html
//
// It needs an SFTP server:
// docker run --rm -p 2222:22 atmoz/sftp petra:secret123:1001::upload
// SFTP_URL=sftp://petra:secret123@127.0.0.1:2222 node tests/sftp.js

const Net = require('net');
const Fs = require('fs');
const Path = require('path');
const Os = require('os');

const URL = new global.URL(process.env.SFTP_URL || 'sftp://petra:secret123@127.0.0.1:2222');
const ROOT = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'flowtest_sftp_'));
const DIR = '/upload/test_' + Date.now().toString(36);

var probe = Net.connect(+URL.port || 22, URL.hostname);

probe.on('error', function() {
	console.log('[SKIPPED] SFTP - no server at ' + URL.host);
	process.exit(0);
});

probe.on('connect', function() {

	probe.destroy();

	require('../tester')(async function(describe, done) {

		this.timeout = 60000;

		await describe('sftp', async function(test, next) {

			var msg;
			var base = { host: URL.hostname, port: +URL.port || 22, username: decodeURIComponent(URL.username), password: decodeURIComponent(URL.password), privatekey: '', passphrase: '', fingerprint: '', operation: 'list', path: DIR, root: ROOT, output: 'text', maxsize: 1, timeout: 10 };

			test.configure(base);

			msg = await test.input('input', { operation: 'mkdir' });
			test.ok(msg.output === 'output' && msg.data.path === DIR, 'Make folder');

			msg = await test.input('input', { operation: 'mkdir' });
			test.ok(msg.output === 'output', 'An existing folder is fine');

			var fp = test.current_status.fingerprint;
			test.ok((/^SHA256:[A-Za-z0-9+/]{43}$/).test(fp), 'The fingerprint is shown');

			msg = await test.input('input', { operation: 'put', path: 'report.csv', data: 'id;name\n1;Petra' });
			test.ok(msg.output === 'output' && msg.data.path === DIR + '/report.csv' && msg.data.size === 15, 'Put a relative path');

			Fs.writeFileSync(Path.join(ROOT, 'local.txt'), 'From the disk');
			msg = await test.input('input', { operation: 'put', path: DIR + '/', filename: 'local.txt' });
			test.ok(msg.output === 'output' && msg.data.path === DIR + '/local.txt', 'Put a local file into a folder');

			msg = await test.input('input', { operation: 'list' });
			test.ok(msg.output === 'output' && msg.data.length === 2 && msg.data[0].name === 'local.txt' && msg.data[1].type === 'file' && msg.data[1].size === 15, 'List');

			msg = await test.input('input', { operation: 'get', path: 'report.csv' });
			test.ok(msg.output === 'output' && msg.data.data === 'id;name\n1;Petra', 'Get as text');

			test.configure(Object.assign({}, base, { output: 'file' }));
			msg = await test.input('input', { operation: 'get', path: 'local.txt', target: 'downloads/copy.txt' });
			test.ok(msg.output === 'output' && Fs.readFileSync(Path.join(ROOT, 'downloads', 'copy.txt'), 'utf8') === 'From the disk', 'Get into a file');

			msg = await test.input('input', { operation: 'get', path: 'local.txt', target: '../escape.txt' });
			test.ok(msg.output === 'error' && msg.data.error.indexOf('outside') !== -1, 'Root directory');

			test.configure(base);
			msg = await test.input('input', { operation: 'put', path: 'big.bin', data: Buffer.alloc(2 * 1024 * 1024) });
			test.ok(msg.output === 'error' && msg.data.error === 'The file is larger than the limit', 'Size limit');

			msg = await test.input('input', { operation: 'rename', path: 'report.csv', to: 'done.csv' });
			test.ok(msg.output === 'output' && msg.data.to === DIR + '/done.csv', 'Rename');

			msg = await test.input('input', { operation: 'get', path: 'report.csv' });
			test.ok(msg.output === 'error' && msg.data.error === 'No such file', 'Missing file');

			msg = await test.input('input', { operation: 'stat', path: 'done.csv' });
			test.ok(msg.output === 'output' && msg.data.size === 15 && msg.data.type === 'file', 'Info');

			await test.input('input', { operation: 'delete', path: 'done.csv' });
			await test.input('input', { operation: 'delete', path: 'local.txt' });
			msg = await test.input('input', { operation: 'list' });
			test.ok(msg.output === 'output' && msg.data.length === 0, 'Delete');

			test.configure(Object.assign({}, base, { fingerprint: fp }));
			msg = await test.input('input', { operation: 'list' });
			test.ok(msg.output === 'output', 'The right fingerprint');

			test.configure(Object.assign({}, base, { fingerprint: 'SHA256:' + 'A'.repeat(43) }));
			msg = await test.input('input', { operation: 'list' });
			test.ok(msg.output === 'error' && msg.data.error.indexOf('not the configured one') !== -1, 'A wrong fingerprint is refused');

			test.configure(Object.assign({}, base, { password: 'wrong' }));
			msg = await test.input('input', { operation: 'list' });
			test.ok(msg.output === 'error', 'Wrong password');

			Fs.rmSync(ROOT, { recursive: true, force: true });
			next();
		});

		done();
	});
});
