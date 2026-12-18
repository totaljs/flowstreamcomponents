// FlowStream Tester
// Components: redis.html, redissubscribe.html
//
// It needs a Redis server:
// REDIS_URL=redis://127.0.0.1:6379 node tests/redis.js

const URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const Net = require('net');

var target = new global.URL(URL);
var probe = Net.connect(+target.port || 6379, target.hostname);

probe.on('error', function() {
	console.log('[SKIPPED] Redis - no Redis server at ' + URL);
	process.exit(0);
});

probe.on('connect', function() {

	probe.destroy();

	require('../tester')(async function(describe, done) {

		this.timeout = 30000;

		var wait = ms => new Promise(resolve => setTimeout(resolve, ms));
		var key = 'flowtest:' + Date.now();

		// The component installs the "redis" package and connects asynchronously
		var ready = async function(test) {
			for (let i = 0; i < 100; i++) {
				if (test.current_status && test.current_status.online)
					return true;
				await wait(100);
			}
			return false;
		};

		await describe('redis', async function(test, next) {

			test.configure({ url: URL, command: 'SET', key: key, ttl: 60 });
			test.ok(await ready(test), 'Connected');

			var msg = await test.input('input', { name: 'Petra', age: 30 });
			test.ok(msg.output === 'output' && msg.data === 'OK', 'SET object');

			test.configure({ url: URL, command: 'GET', key: key });
			msg = await test.input('input', null);
			test.ok(msg.data && msg.data.name === 'Petra' && msg.data.age === 30, 'GET parses JSON');

			test.configure({ url: URL, command: 'TTL', key: key });
			msg = await test.input('input', null);
			test.ok(msg.data > 0 && msg.data <= 60, 'TTL from SET');

			test.configure({ url: URL, command: 'INCR', key: key + ':counter' });
			await test.input('input', null);
			msg = await test.input('input', null);
			test.ok(msg.data === 2, 'INCR');

			test.configure({ url: URL, command: 'HSET', key: '' });
			msg = await test.input('input', { key: key + ':hash', value: { name: 'Jan', city: 'Madrid' } });
			test.configure({ url: URL, command: 'HGETALL', key: key + ':hash' });
			msg = await test.input('input', null);
			test.ok(msg.data && msg.data.city === 'Madrid', 'HSET and HGETALL');

			msg = await test.input('input', { command: 'del', args: [key, key + ':counter', key + ':hash'] });
			test.ok(msg.data === 3, 'Any command');

			msg = await test.input('input', { command: 'NOTACOMMAND', args: [] });
			test.ok(msg.output === 'error', 'Unknown command goes to Error');

			test.configure({ url: URL, command: 'FLUSHALL', key: 'x' });
			msg = await test.input('input', null);
			test.ok(msg.output === 'error' && msg.data.error === 'Unsupported command', 'Configured command must be in the list');

			next();
		});

		await describe('redissubscribe', async function(test, next) {

			var received = [];
			test.output = msg => received.push(msg.data);
			test.configure({ url: URL, channel: key + ':*', pattern: true });

			for (let i = 0; i < 100 && !(test.current_status && test.current_status.online); i++)
				await wait(100);

			await wait(300);

			const { createClient } = require('redis');
			var client = createClient({ url: URL });
			await client.connect();
			await client.publish(key + ':orders', JSON.stringify({ id: 7 }));
			await client.publish('other', 'ignored');
			await wait(300);
			await client.quit();

			test.ok(received.length === 1 && received[0].channel === key + ':orders' && received[0].message.id === 7, 'Pattern subscription');

			test.instance.close();
			next();
		});

		done();
	});
});
