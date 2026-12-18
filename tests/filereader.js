// FlowStream Tester
// Component: filereader.html

const Fs = require('fs');
const Path = require('path');
const Os = require('os');

require('../tester')(async function(describe, done) {

	var root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'filereader-'));
	Fs.writeFileSync(Path.join(root, 'hello.txt'), 'Hello\nWorld\n');
	Fs.writeFileSync(Path.join(root, 'data.json'), '{"a":1}');
	Fs.writeFileSync(Path.join(root, 'broken.json'), '{a:');
	Fs.writeFileSync(Path.join(Os.tmpdir(), 'filereader-outside.txt'), 'secret');

	await describe('filereader', async function(test, next) {

		var msg;

		test.configure({ root: root, type: 'text' });
		msg = await test.input('input', 'hello.txt');
		test.ok(msg.output === 'output' && msg.data.data === 'Hello\nWorld\n' && msg.data.size === 12 && msg.data.name === 'hello.txt', 'Text');

		msg = await test.input('input', { filename: 'hello.txt', type: 'lines' });
		test.ok(msg.data.data.length === 2 && msg.data.data[1] === 'World', 'Lines');

		msg = await test.input('input', { filename: 'data.json', type: 'json' });
		test.ok(msg.data.data.a === 1, 'JSON');

		msg = await test.input('input', { filename: 'hello.txt', type: 'base64' });
		test.ok(Buffer.from(msg.data.data, 'base64').toString() === 'Hello\nWorld\n', 'Base64');

		msg = await test.input('input', { filename: 'broken.json', type: 'json' });
		test.ok(msg.output === 'error' && msg.data.error === 'Invalid JSON', 'Broken JSON');

		msg = await test.input('input', 'missing.txt');
		test.ok(msg.output === 'error' && msg.data.error === 'File not found', 'Missing file');

		msg = await test.input('input', '../filereader-outside.txt');
		test.ok(msg.output === 'error' && msg.data.error === 'Access denied', 'Root can\'t be left with ../');

		msg = await test.input('input', Path.join(Os.tmpdir(), 'filereader-outside.txt'));
		test.ok(msg.output === 'error' && msg.data.error === 'Access denied', 'Root can\'t be left with an absolute path');

		test.configure({ root: '', filename: Path.join(root, 'hello.txt') });
		msg = await test.input('input', { anything: true });
		test.ok(msg.output === 'output' && msg.data.data === 'Hello\nWorld\n', 'Configured filename');

		test.configure({ root: root, limit: 0.000001 });
		msg = await test.input('input', 'hello.txt');
		test.ok(msg.output === 'error' && msg.data.error === 'File is too large', 'Limit');

		Fs.rmSync(root, { recursive: true, force: true });
		Fs.unlinkSync(Path.join(Os.tmpdir(), 'filereader-outside.txt'));
		next();
	});

	done();
});
