// FlowStream Tester
// Component: pgvector.html
//
// It needs PostgreSQL with pgvector:
// docker run --rm -p 5432:5432 -e POSTGRES_PASSWORD=testpass pgvector/pgvector:pg17
// PGVECTOR_URL=postgresql://postgres:testpass@127.0.0.1:5432/postgres node tests/pgvector.js

const Net = require('net');

const URL = process.env.PGVECTOR_URL || 'postgresql://postgres:testpass@127.0.0.1:5432/postgres';
const TABLE = 'flowtest_' + Date.now().toString(36);

var target = new global.URL(URL);
var probe = Net.connect(+target.port || 5432, target.hostname);

probe.on('error', function() {
	console.log('[SKIPPED] pgvector - no PostgreSQL at ' + target.host);
	process.exit(0);
});

probe.on('connect', function() {

	probe.destroy();

	require('../tester')(async function(describe, done) {

		this.timeout = 30000;

		await describe('pgvector', async function(test, next) {

			var msg;

			test.configure({ connection: URL, table: TABLE, dimensions: 3, operation: 'store', limit: 5, minscore: 0 });

			msg = await test.input('input', [
				{ id: 'cat', content: 'The cat sleeps', metadata: { lang: 'en', topic: 'animals' }, embedding: [1, 0, 0] },
				{ id: 'dog', content: 'The dog runs', metadata: { lang: 'en', topic: 'animals' }, embedding: [0.9, 0.1, 0] },
				{ id: 'gato', content: 'El gato duerme', metadata: { lang: 'es', topic: 'animals' }, embedding: [0.95, 0, 0.05] },
				{ id: 'car', content: 'The car is fast', metadata: { lang: 'en', topic: 'cars' }, embedding: [0, 0, 1] }
			]);
			test.ok(msg.output === 'output' && msg.data.count === 4, 'Creates the table and stores');

			msg = await test.input('input', { operation: 'search', embedding: [1, 0, 0], limit: 3 });
			test.ok(msg.output === 'output' && msg.data.length === 3 && msg.data[0].id === 'cat' && msg.data[0].score === 1 && msg.data[2].id === 'dog', 'Search by similarity');

			msg = await test.input('input', { operation: 'search', embedding: [1, 0, 0], filter: { lang: 'es' } });
			test.ok(msg.data.length === 1 && msg.data[0].id === 'gato' && msg.data[0].metadata.lang === 'es', 'Filter by metadata');

			msg = await test.input('input', { operation: 'search', embedding: [1, 0, 0], minscore: 0.5 });
			test.ok(msg.data.length === 3 && !msg.data.find(item => item.id === 'car'), 'Minimum score');

			msg = await test.input('input', { operation: 'store', id: 'car', content: 'The car is red', embedding: [0, 1, 0] });
			msg = await test.input('input', { operation: 'search', embedding: [0, 1, 0], limit: 1 });
			test.ok(msg.data[0].id === 'car' && msg.data[0].content === 'The car is red', 'Store updates an existing ID');

			msg = await test.input('input', { operation: 'store', id: 'x', embedding: [1, 2] });
			test.ok(msg.output === 'error' && msg.data.error.indexOf('3 numbers') !== -1, 'Wrong dimensions');

			msg = await test.input('input', { operation: 'delete', id: ['cat', 'dog'] });
			test.ok(msg.output === 'output' && msg.data.count === 2, 'Delete');

			test.configure({ connection: URL, table: 'bad; DROP TABLE x', dimensions: 3, operation: 'search' });
			msg = await test.input('input', { embedding: [1, 0, 0] });
			test.ok(msg.output === 'error' && msg.data.error === 'Invalid table name', 'Table name is checked');

			// Cleaning
			const { Pool } = require('pg');
			var pool = new Pool({ connectionString: URL });
			await pool.query('DROP TABLE IF EXISTS "' + TABLE + '"');
			await pool.end();

			test.instance.close();
			next();
		});

		done();
	});
});
