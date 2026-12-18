// FlowStream Tester
// Component: imap.html
//
// It needs a mail server with SMTP and IMAP, e.g. GreenMail:
// docker run --rm -p 3025:3025 -p 3143:3143 -e GREENMAIL_OPTS='-Dgreenmail.setup.test.all -Dgreenmail.hostname=0.0.0.0 -Dgreenmail.users=petra:secret123@example.com -Dgreenmail.users.login=email' greenmail/standalone

const Net = require('net');

const HOST = process.env.MAIL_HOST || '127.0.0.1';
const SMTP = +(process.env.MAIL_SMTP || 3025);
const IMAP = +(process.env.MAIL_IMAP || 3143);
const USER = 'petra@example.com';
const PASSWORD = 'secret123';

var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// A minimal SMTP client, so the test doesn't depend on another component
var sendmail = function(subject, body, attachment) {
	return new Promise(function(resolve, reject) {

		var boundary = 'b' + Date.now();
		var lines = ['From: Jan <jan@example.com>', 'To: Petra <' + USER + '>', 'Subject: ' + subject, 'Message-ID: <' + Date.now() + Math.random() + '@example.com>', 'MIME-Version: 1.0'];

		if (attachment) {
			lines.push('Content-Type: multipart/mixed; boundary="' + boundary + '"', '', '--' + boundary, 'Content-Type: text/plain; charset=utf-8', '', body, '--' + boundary, 'Content-Type: text/plain; name="note.txt"', 'Content-Disposition: attachment; filename="note.txt"', 'Content-Transfer-Encoding: base64', '', Buffer.from(attachment).toString('base64'), '--' + boundary + '--');
		} else
			lines.push('Content-Type: text/plain; charset=utf-8', '', body);

		var commands = ['EHLO test', 'MAIL FROM:<jan@example.com>', 'RCPT TO:<' + USER + '>', 'DATA', lines.join('\r\n') + '\r\n.', 'QUIT'];
		var socket = Net.connect(SMTP, HOST);
		var buffer = '';

		socket.on('data', function(chunk) {
			buffer += chunk;
			// Every complete answer (the last line has a space after the code) sends the next command
			while (/^\d{3} .*\r\n/m.test(buffer)) {
				buffer = buffer.replace(/^[\s\S]*?^\d{3} .*\r\n/m, '');
				var command = commands.shift();
				if (command)
					socket.write(command + '\r\n');
			}
		});

		socket.on('end', resolve);
		socket.on('error', reject);
	});
};

var probe = Net.connect(IMAP, HOST);

probe.on('error', function() {
	console.log('[SKIPPED] Email receive - no IMAP server at ' + HOST + ':' + IMAP);
	process.exit(0);
});

probe.on('connect', function() {

	probe.destroy();

	require('../tester')(async function(describe, done) {

		this.timeout = 40000;

		await describe('imap', async function(test, next) {

			var received = [];
			test.output = msg => received.push(msg.data);

			// Older emails in the mailbox are marked as read, so the test starts from zero
			const { ImapFlow } = require('imapflow');
			var client = new ImapFlow({ host: HOST, port: IMAP, secure: false, auth: { user: USER, pass: PASSWORD }, tls: { rejectUnauthorized: false }, logger: false });
			await client.connect();
			var mailbox = await client.mailboxOpen('INBOX');
			if (mailbox.exists)
				await client.messageFlagsAdd('1:*', ['\\Seen']);
			await client.logout();

			await sendmail('Order 1', 'Hello, I would like to order.', 'Attachment text');
			await wait(500);

			test.configure({ host: HOST, port: IMAP, secure: false, user: USER, password: PASSWORD, mailbox: 'INBOX', seen: true, interval: 60, attachments: 'base64', limit: 10, unauthorized: true });

			for (let i = 0; i < 100 && !received.length; i++)
				await wait(100);

			var mail = received[0];
			test.ok(mail && mail.subject === 'Order 1' && mail.from.address === 'jan@example.com' && mail.from.name === 'Jan' && mail.text.trim() === 'Hello, I would like to order.', 'Reads an unread email');
			test.ok(mail && mail.attachments.length === 1 && mail.attachments[0].filename === 'note.txt' && Buffer.from(mail.attachments[0].data, 'base64').toString() === 'Attachment text', 'Attachment');

			// A new email comes immediately thanks to IMAP IDLE
			await sendmail('Order 2', 'Second email');
			for (let i = 0; i < 100 && received.length < 2; i++)
				await wait(100);
			test.ok(received.length === 2 && received[1].subject === 'Order 2', 'New email while connected');

			// Emails are marked as read, so a new connection doesn't send them again
			test.instance.close();
			test.configure({ host: HOST, port: IMAP, secure: false, user: USER, password: PASSWORD, mailbox: 'INBOX', seen: true, interval: 60, attachments: 'none', limit: 10, unauthorized: true });
			await wait(2000);
			test.ok(received.length === 2, 'Read emails are not sent again');

			await sendmail('Order 3', 'Third email', 'More text');
			for (let i = 0; i < 100 && received.length < 3; i++)
				await wait(100);
			test.ok(received[2] && received[2].attachments[0].data === undefined && received[2].attachments[0].size === 9, 'Attachments as names only');

			test.instance.close();
			test.configure({ host: HOST, port: IMAP, secure: false, user: USER, password: 'wrong', mailbox: 'INBOX', unauthorized: true });
			for (let i = 0; i < 50 && !(test.current_status && test.current_status.error); i++)
				await wait(100);
			test.ok(test.current_status && !test.current_status.online && !!test.current_status.error, 'Wrong password');

			test.instance.close();
			next();
		});

		done();
	});
});
