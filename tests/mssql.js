// FlowStream Tester
// Component: mssql.html
//
// It needs SQL Server or Azure SQL Edge:
// docker run --rm -p 1433:1433 -e ACCEPT_EULA=1 -e MSSQL_SA_PASSWORD='Flow_Test_2026!' mcr.microsoft.com/azure-sql-edge
// MSSQL_URL='Server=127.0.0.1,1433;User Id=sa;Password=Flow_Test_2026!;Encrypt=true;TrustServerCertificate=true' node tests/mssql.js

const Net = require('net');

const URL = process.env.MSSQL_URL || 'Server=127.0.0.1,1433;User Id=sa;Password=Flow_Test_2026!;Encrypt=true;TrustServerCertificate=true';
const PORT = +((URL.match(/Server=[^,;]+,(\d+)/i) || [])[1] || 1433);
const TABLE = 'flowtest_' + Date.now().toString(36);

var probe = Net.connect(PORT, '127.0.0.1');

probe.on('error', function() {
	console.log('[SKIPPED] SQL Server - no server on port ' + PORT);
	process.exit(0);
});

probe.on('connect', function() {

	probe.destroy();

	require('../tester')(async function(describe, done) {

		this.timeout = 60000;

		await describe('mssql', async function(test, next) {

			var msg;
			var base = { connection: URL, query: '', first: false, path: '', timeout: 30 };

			test.configure(base);

			msg = await test.input('input', { query: 'CREATE TABLE ' + TABLE + ' (id INT PRIMARY KEY, name NVARCHAR(100), total DECIMAL(10,2), created DATETIME2, data NVARCHAR(MAX))' });
			test.ok(msg.output === 'output' && msg.data.affected === 0, 'Query from the message');

			test.configure(Object.assign({}, base, { query: 'INSERT INTO ' + TABLE + ' (id, name, total, created, data) VALUES (@id, @name, @total, @created, @data)' }));
			msg = await test.input('input', { id: 1, name: 'Petra Nováková', total: 120.5, created: new Date('2026-12-01T10:00:00Z'), data: { tags: ['a'] } });
			test.ok(msg.output === 'output' && msg.data.affected === 1, 'Insert with parameters');

			// A value which would break a joined SQL string is only a value
			msg = await test.input('input', { id: 2, name: "x'); DROP TABLE " + TABLE + '; --', total: 5 });
			test.ok(msg.output === 'output' && msg.data.affected === 1, 'A value can\'t change the query');

			test.configure(Object.assign({}, base, { query: 'SELECT id, name, total, created, data FROM ' + TABLE + ' WHERE id = @id -- @notaparameter\n', first: true }));
			msg = await test.input('input', { id: 1 });
			test.ok(msg.output === 'output' && msg.data.name === 'Petra Nováková' && msg.data.total === 120.5 && msg.data.created.toISOString() === '2026-12-01T10:00:00.000Z' && JSON.parse(msg.data.data).tags[0] === 'a', 'First row, types');

			msg = await test.input('input', { id: 2 });
			test.ok(msg.data.name.indexOf('DROP TABLE') !== -1 && msg.data.created === null, 'Stored as text, a missing value is NULL');

			test.configure(Object.assign({}, base, { query: 'SELECT COUNT(*) AS count FROM ' + TABLE + '; SELECT @@ROWCOUNT AS last', path: 'result' }));
			msg = await test.input('input', { customer: 'C-1' });
			test.ok(msg.output === 'output' && msg.data.customer === 'C-1' && msg.data.result.length === 2 && msg.data.result[0][0].count === 2, 'More SELECTs, Path, @@ROWCOUNT is not a parameter');

			test.configure(Object.assign({}, base, { query: 'SELECT * FROM not_a_table_xyz' }));
			msg = await test.input('input', {});
			test.ok(msg.output === 'error' && msg.data.error.indexOf('not_a_table_xyz') !== -1, 'SQL error');

			test.ok(test.instance.module.parameters("SELECT '@no', @a, @@VERSION, @b /* @c */, @a").join(',') === 'a,b', 'Parameters of a query');

			test.configure(Object.assign({}, base, { query: 'DROP TABLE ' + TABLE }));
			await test.input('input', {});

			test.configure(Object.assign({}, base, { connection: URL.replace(/Password=[^;]*/, 'Password=wrong') }));
			msg = await test.input('input', { query: 'SELECT 1' });
			test.ok(msg.output === 'error' && msg.data.error.indexOf('Login failed') !== -1, 'Wrong password');

			test.instance.close();
			next();
		});

		done();
	});
});
