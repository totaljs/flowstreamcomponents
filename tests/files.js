// FlowStream Tester
// Components: image.html, zip.html
// The image test needs GraphicsMagick ("gm"), the ZIP test checks archives with "unzip" when it is installed.

const Fs = require('fs');
const Path = require('path');
const Os = require('os');
const Zlib = require('zlib');
const { execSync } = require('child_process');

const ROOT = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'flowtest_files_'));

var has = function(cmd) {
	try {
		execSync('command -v ' + cmd, { stdio: 'ignore' });
		return true;
	} catch (e) {
		return false;
	}
};

// Test images made by GraphicsMagick: a 400x200 JPG with EXIF orientation 6 is not easy, so the size and format are tested
if (has('gm')) {
	execSync('gm convert -size 400x200 xc:red ' + JSON.stringify(Path.join(ROOT, 'red.jpg')));
	execSync('gm convert -size 100x50 xc:blue ' + JSON.stringify(Path.join(ROOT, 'blue.png')));
}

require('../tester')(async function(describe, done) {

	this.timeout = 30000;

	await describe('image', async function(test, next) {

		if (!has('gm')) {
			console.log('[SKIPPED] Image - GraphicsMagick is not installed');
			next();
			return;
		}

		var msg;
		var red = Fs.readFileSync(Path.join(ROOT, 'red.jpg'));

		test.configure({ mode: 'fit', width: 200, height: 200, enlarge: false, format: 'keep', quality: 80, background: 'white', grayscale: false, rotate: 0, strip: true, output: 'buffer', root: ROOT, maxsize: 5 });
		msg = await test.input('input', red);
		test.ok(msg.output === 'output' && msg.data.format === 'jpg' && msg.data.width === 200 && msg.data.height === 100 && msg.data.data instanceof Buffer, 'Fit keeps proportions');

		test.configure({ mode: 'cover', width: 100, height: 100, format: 'webp', quality: 80, output: 'base64', root: ROOT, strip: true, maxsize: 5 });
		msg = await test.input('input', { filename: 'red.jpg' });
		var webp = msg.data && Buffer.from(msg.data.data || '', 'base64');
		test.ok(msg.output === 'output' && msg.data.type === 'image/webp' && webp.toString('ascii', 8, 12) === 'WEBP' && msg.data.width === 100 && msg.data.height === 100, 'Cover to WebP from a file');

		test.configure({ mode: 'pad', width: 300, height: 300, format: 'png', output: 'file', root: ROOT, enlarge: false, background: '#00ff00', maxsize: 5 });
		msg = await test.input('input', { filename: 'blue.png', target: 'out/blue_300.png' });
		test.ok(msg.output === 'output' && msg.data.filename === Path.join('out', 'blue_300.png') && Fs.existsSync(Path.join(ROOT, 'out', 'blue_300.png')) && msg.data.width === 300 && msg.data.height === 300, 'Pad to a file');

		test.configure({ mode: 'fit', width: 50, height: 0, format: 'keep', output: 'buffer', root: ROOT, maxsize: 5 });
		msg = await test.input('input', { data: Fs.readFileSync(Path.join(ROOT, 'blue.png')).toString('base64') });
		test.ok(msg.output === 'output' && msg.data.format === 'png' && msg.data.width === 50 && msg.data.height === 25, 'Base64 input, only width');

		msg = await test.input('input', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><image href="file:///etc/passwd"/></svg>'));
		test.ok(msg.output === 'error' && msg.data.error.indexOf('Unsupported') === 0, 'SVG is refused');

		msg = await test.input('input', { filename: '../../etc/passwd' });
		test.ok(msg.output === 'error' && msg.data.error.indexOf('outside') !== -1, 'Root directory');

		test.configure({ mode: 'fit', width: 50, height: 50, output: 'buffer', root: ROOT, maxsize: 0.0001 });
		msg = await test.input('input', red);
		test.ok(msg.output === 'error' && msg.data.error === 'The image is too large', 'Size limit');

		next();
	});

	await describe('zip', async function(test, next) {

		var msg;

		Fs.writeFileSync(Path.join(ROOT, 'notes.txt'), 'Notes '.repeat(100));

		test.configure({ operation: 'zip', output: 'buffer', root: ROOT, filename: '', maxsize: 10, maxfiles: 100 });
		msg = await test.input('input', [{ name: 'hello.txt', data: 'Hello world' }, { name: '2026/data.json', data: { a: 1 } }, { name: 'hello.txt', data: Buffer.from('again') }, { name: 'notes.txt', filename: 'notes.txt' }]);
		var archive = msg.data.data;
		test.ok(msg.output === 'output' && msg.data.files === 4 && archive.readUInt32LE(0) === 0x04034b50, 'ZIP');

		if (has('unzip')) {
			Fs.writeFileSync(Path.join(ROOT, 'test.zip'), archive);
			var listing = execSync('unzip -t ' + JSON.stringify(Path.join(ROOT, 'test.zip'))).toString();
			test.ok(listing.indexOf('No errors detected') !== -1 && listing.indexOf('hello (2).txt') !== -1 && listing.indexOf('2026/data.json') !== -1, 'unzip accepts the archive, duplicate names numbered');
		}

		test.configure({ operation: 'unzip', output: 'text', root: ROOT, filename: '', maxsize: 10, maxfiles: 100 });
		msg = await test.input('input', archive);
		test.ok(msg.output === 'output' && msg.data.length === 4 && msg.data[0].data === 'Hello world' && msg.data[1].data === '{"a":1}' && msg.data[2].name === 'hello (2).txt' && msg.data[3].data.length === 600, 'Unzip');

		test.configure({ operation: 'unzip', output: 'file', root: ROOT, filename: 'unpacked', maxsize: 10, maxfiles: 100 });
		msg = await test.input('input', { base64: archive.toString('base64') });
		test.ok(msg.output === 'output' && Fs.readFileSync(Path.join(ROOT, 'unpacked', '2026', 'data.json'), 'utf8') === '{"a":1}', 'Unzip into files');

		// An archive with "../evil.txt"
		var evil = test.instance.module.zip([{ name: 'ok.txt', data: Buffer.from('ok') }, { name: 'xxxxxxxxxxx', data: Buffer.from('evil') }]);
		var index;
		while ((index = evil.indexOf('xxxxxxxxxxx')) !== -1)
			evil.write('../evil.txt', index);
		msg = await test.input('input', evil);
		test.ok(msg.output === 'error' && msg.data.error.indexOf('Unsafe file name') === 0 && !Fs.existsSync(Path.join(ROOT, 'evil.txt')), 'Path traversal in an archive');

		// A bomb: 50 MB of zeros, a few KB packed
		var bomb = test.instance.module.zip([{ name: 'zeros.bin', data: Buffer.alloc(50 * 1024 * 1024) }]);
		test.configure({ operation: 'unzip', output: 'buffer', root: ROOT, maxsize: 10, maxfiles: 100 });
		msg = await test.input('input', bomb);
		test.ok(bomb.length < 200000 && msg.output === 'error' && msg.data.error.indexOf('larger than the limit') !== -1, 'ZIP bomb stopped');

		// The sizes in the archive lie: the real data are larger
		var liar = Buffer.from(bomb);
		var central = liar.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
		liar.writeUInt32LE(1000, central + 24);
		msg = await test.input('input', liar);
		test.ok(msg.output === 'error', 'Wrong sizes in the archive');

		msg = await test.input('input', Buffer.from('not a zip at all, just text'));
		test.ok(msg.output === 'error' && msg.data.error === 'Not a ZIP archive', 'Not a ZIP');

		test.configure({ operation: 'gzip', output: 'buffer', root: ROOT, maxsize: 10 });
		msg = await test.input('input', 'Hello GZIP');
		test.ok(msg.output === 'output' && Zlib.gunzipSync(msg.data.data).toString() === 'Hello GZIP', 'GZIP');

		test.configure({ operation: 'gunzip', output: 'text', root: ROOT, maxsize: 10 });
		msg = await test.input('input', Zlib.gzipSync('Hello back'));
		test.ok(msg.output === 'output' && msg.data.data === 'Hello back', 'GUNZIP');

		msg = await test.input('input', Zlib.gzipSync(Buffer.alloc(20 * 1024 * 1024)));
		test.ok(msg.output === 'error' && msg.data.error.indexOf('larger than the limit') !== -1, 'GZIP bomb stopped');

		Fs.rmSync(ROOT, { recursive: true, force: true });
		next();
	});

	done();
});
