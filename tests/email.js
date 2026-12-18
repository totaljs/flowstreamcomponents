// FlowStream Tester
// Component: email.html
// A small fake SMTP server receives the emails.

const Net = require('net');

var received = [];

var server = Net.createServer(function(socket) {

	var mail = { from: '', to: [], data: '' };
	var indata = false;
	var buffer = '';

	socket.write('220 localhost ESMTP test\r\n');

	socket.on('data', function(chunk) {

		buffer += chunk.toString('utf8');

		var index;
		while ((index = buffer.indexOf('\r\n')) !== -1) {

			var line = buffer.substring(0, index);
			buffer = buffer.substring(index + 2);

			if (indata) {
				if (line === '.') {
					indata = false;
					received.push(mail);
					mail = { from: '', to: [], data: '' };
					socket.write('250 OK queued\r\n');
				} else
					mail.data += line + '\n';
				continue;
			}

			var command = line.substring(0, 4).toUpperCase();

			if (command === 'EHLO' || command === 'HELO')
				socket.write('250-localhost\r\n250 AUTH PLAIN LOGIN\r\n');
			else if (command === 'AUTH') {
				mail.auth = line;
				socket.write('235 Authentication successful\r\n');
			} else if (command === 'MAIL') {
				mail.from = line;
				socket.write('250 OK\r\n');
			} else if (command === 'RCPT') {
				mail.to.push(line);
				socket.write('250 OK\r\n');
			} else if (command === 'DATA') {
				indata = true;
				socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
			} else if (command === 'QUIT') {
				socket.write('221 Bye\r\n');
				socket.end();
			} else
				socket.write('250 OK\r\n');
		}
	});

	socket.on('error', () => {});
});

server.listen(0, '127.0.0.1', function() {

	var port = server.address().port;

	require('../tester')(async function(describe, done) {

		this.timeout = 15000;

		await describe('email', async function(test, next) {

			var msg;
			var config = { server: '127.0.0.1', port: port, secure: false, starttls: false, user: 'flow', password: 'secret', from: 'flow@example.com', fromname: 'Flow', to: 'admin@example.com', subject: 'Default subject', type: 'html', timeout: 5000 };

			test.configure(config);
			msg = await test.input('input', '<b>Hello</b>');
			var mail = received[0];
			test.ok(msg.output === 'output' && msg.data.to[0] === 'admin@example.com', 'Sent output');
			test.ok(mail && mail.to[0].indexOf('admin@example.com') !== -1 && mail.from.indexOf('flow@example.com') !== -1, 'SMTP sender and recipient');
			test.ok(mail && (/Subject: Default subject/).test(mail.data) && mail.data.indexOf('<b>Hello</b>') !== -1 && (/text\/html/).test(mail.data), 'HTML body and subject');
			test.ok(mail && mail.auth && Buffer.from(mail.auth.split(' ').pop(), 'base64').toString().indexOf('secret') !== -1, 'Authentication');

			msg = await test.input('input', { to: ['petra@example.com', 'jan@example.com'], subject: 'Report', text: 'Line 1\nLine 2' });
			mail = received[1];
			test.ok(msg.output === 'output' && mail && mail.to.length === 2 && (/Subject: Report/).test(mail.data) && (/text\/plain/).test(mail.data), 'Plain text to two recipients');

			msg = await test.input('input', { to: 'not-an-email' });
			test.ok(msg.output === 'error' && msg.data.error.indexOf('Invalid email address') !== -1, 'Invalid recipient');

			test.configure(Object.assign({}, config, { to: '' }));
			msg = await test.input('input', 'Hello');
			test.ok(msg.output === 'error' && msg.data.error === 'No recipient', 'No recipient');

			test.configure(Object.assign({}, config, { port: 1 }));
			msg = await test.input('input', 'Hello');
			test.ok(msg.output === 'error', 'Unreachable server');

			test.ok(received.length === 2, 'Only valid emails were sent');

			server.close();
			next();
		});

		done();
	});
});
