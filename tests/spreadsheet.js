// FlowStream Tester
// Component: spreadsheet.html

const Zlib = require('zlib');
const Fs = require('fs');
const Path = require('path');
const Os = require('os');

// Reads the files of a ZIP archive from its central directory
var unzip = function(buffer) {
	var files = {};
	var end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
	var count = buffer.readUInt16LE(end + 10);
	var offset = buffer.readUInt32LE(end + 16);
	for (let i = 0; i < count; i++) {
		let size = buffer.readUInt32LE(offset + 20);
		let namelength = buffer.readUInt16LE(offset + 28);
		let local = buffer.readUInt32LE(offset + 42);
		let name = buffer.toString('utf8', offset + 46, offset + 46 + namelength);
		let start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
		files[name] = Zlib.inflateRawSync(buffer.subarray(start, start + size)).toString('utf8');
		offset += 46 + namelength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
	}
	return files;
};

var items = [
	{ name: 'Petra Nováková', age: 30, active: true, created: new Date(Date.UTC(2026, 0, 15, 12, 0, 0)), user: { email: 'petra@example.com' } },
	{ name: 'Jan "Honza" <Novák>', age: 41.5, active: false, created: null, user: { email: 'jan@example.com' } },
	{ name: '=HYPERLINK("http://evil")', age: -3, note: 'line 1\nline 2, comma' }
];

require('../tester')(async function(describe, done) {

	await describe('spreadsheet', async function(test, next) {

		var msg;

		test.configure({ format: 'xlsx', columns: 'name:Name, age:Age, active:Active, created:Created, user.email:Email', header: true, sheet: 'Users/2026', output: 'buffer' });
		msg = await test.input('input', items);
		test.ok(msg.output === 'output' && msg.data.rows === 3 && msg.data.data instanceof Buffer && msg.data.name === 'export.xlsx', 'Excel output');

		var files = unzip(msg.data.data);
		var sheet = files['xl/worksheets/sheet1.xml'] || '';
		test.ok(Object.keys(files).length === 6 && files['[Content_Types].xml'].indexOf('spreadsheetml.sheet.main') !== -1, 'Excel package');
		test.ok(sheet.indexOf('<c r="A1" s="2" t="inlineStr"><is><t xml:space="preserve">Name</t>') !== -1, 'Bold header');
		test.ok(sheet.indexOf('<c r="B2"><v>30</v></c>') !== -1 && sheet.indexOf('<c r="C2" t="b"><v>1</v></c>') !== -1, 'Numbers and booleans keep their type');
		test.ok(sheet.indexOf('<c r="D2" s="1"><v>46037.5</v></c>') !== -1, 'Date as an Excel date');
		test.ok(sheet.indexOf('Jan &quot;Honza&quot; &lt;Novák&gt;') !== -1 && sheet.indexOf('<c r="E2" t="inlineStr"><is><t xml:space="preserve">petra@example.com</t>') !== -1, 'Escaped text and nested property');
		test.ok(files['xl/workbook.xml'].indexOf('name="Users 2026"') !== -1, 'Sheet name without forbidden characters');

		test.configure({ format: 'csv', columns: '', header: true, delimiter: ';', bom: true, output: 'buffer' });
		msg = await test.input('input', items);
		var text = msg.data.data.toString('utf8');
		var lines = text.replace('\ufeff', '').split('\r\n');
		test.ok(text[0] === '\ufeff' && msg.data.format === 'csv', 'CSV with BOM');
		test.ok(lines[0] === 'name;age;active;created;user;note', 'All properties as columns');
		test.ok(lines[2].indexOf('"Jan ""Honza"" <Novák>";41.5;false;;') === 0, 'Quotes are escaped');
		test.ok(lines[3].indexOf('"\'=HYPERLINK(""http://evil"")";-3;') === 0, 'Formulas are disabled');
		test.ok(text.indexOf('"line 1\nline 2, comma"') !== -1, 'Line breaks are quoted');

		var root = Fs.mkdtempSync(Path.join(Os.tmpdir(), 'spreadsheet-'));
		test.configure({ format: 'xlsx', columns: 'name:Name', header: false, output: 'file', root: root });
		msg = await test.input('input', { items: items, filename: 'reports/users.xlsx' });
		test.ok(msg.output === 'output' && msg.data.filename === Path.join(root, 'reports/users.xlsx'), 'Save to a file');
		test.ok(Fs.existsSync(Path.join(root, 'reports/users.xlsx')) && unzip(Fs.readFileSync(Path.join(root, 'reports/users.xlsx')))['xl/worksheets/sheet1.xml'].indexOf('r="A1"') !== -1, 'Saved file is valid');

		msg = await test.input('input', { items: items, filename: '../escape.xlsx' });
		test.ok(msg.output === 'error' && msg.data.error === 'Access denied', 'Root directory');

		msg = await test.input('input', { anything: true });
		test.ok(msg.output === 'error', 'Input must be an array');

		Fs.rmSync(root, { recursive: true, force: true });
		next();
	});

	done();
});
