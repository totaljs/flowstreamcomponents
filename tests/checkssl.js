// FlowStream Tester
// Component: checkssl.html
// A local TLS server with a self-signed certificate (made with openssl).

const Tls = require('tls');
const Fs = require('fs');
const Path = require('path');
const Os = require('os');
const Child = require('child_process');

var dir = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'checkssl-'));

try {
	Child.execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', Path.join(dir, 'key.pem'), '-out', Path.join(dir, 'cert.pem'), '-days', '5', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' });
} catch (e) {
	console.log('[SKIPPED] Check SSL - openssl is not installed');
	process.exit(0);
}

var server = Tls.createServer({ key: Fs.readFileSync(Path.join(dir, 'key.pem')), cert: Fs.readFileSync(Path.join(dir, 'cert.pem')) }, socket => socket.end());

server.listen(0, '127.0.0.1', function() {

	var port = server.address().port;

	require('../tester')(async function(describe, done) {

		await describe('checkssl', async function(test, next) {

			var msg;

			test.configure({ host: 'localhost', port: port, days: 1, timeout: 3000 });
			msg = await test.input('input', null);
			test.ok(msg.output === 'error' && msg.data.valid === false && msg.data.subject === 'localhost' && msg.data.days >= 3 && msg.data.days <= 5, 'Self-signed certificate is not trusted');
			test.ok(msg.data.error.indexOf('not trusted') !== -1, 'Error message');

			msg = await test.input('input', { host: 'https://localhost:' + port + '/path', port: port });
			test.ok(msg.data.host === 'localhost', 'Host from URL');

			test.configure({ host: '', port: 1, timeout: 2000 });
			msg = await test.input('input', 'localhost');
			test.ok(msg.output === 'error' && msg.data.error.indexOf('ECONNREFUSED') !== -1, 'Closed port');

			test.configure({ host: '' });
			msg = await test.input('input', null);
			test.ok(msg.output === 'error' && msg.data.error.indexOf('No host') !== -1, 'No host');

			server.close();
			Fs.rmSync(dir, { recursive: true, force: true });
			next();
		});

		done();
	});
});
