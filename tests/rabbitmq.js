// FlowStream Tester
// Components: rabbitmqpublish.html, rabbitmqconsume.html
//
// It needs RabbitMQ:
// docker run --rm -p 5672:5672 rabbitmq:3-alpine
// RABBITMQ_URL=amqp://guest:guest@127.0.0.1:5672 node tests/rabbitmq.js

const Net = require('net');

const URL = process.env.RABBITMQ_URL || 'amqp://guest:guest@127.0.0.1:5672';
const QUEUE = 'flowtest_' + Date.now().toString(36);
const target = new global.URL(URL);

var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

var until = async function(fn, ms) {
	for (let i = 0; i < (ms || 5000) / 50; i++) {
		if (fn())
			return true;
		await wait(50);
	}
	return false;
};

var probe = Net.connect(+target.port || 5672, target.hostname);

probe.on('error', function() {
	console.log('[SKIPPED] RabbitMQ - no server at ' + target.host);
	process.exit(0);
});

probe.on('connect', function() {

	probe.destroy();

	require('../tester')(async function(describe, done) {

		this.timeout = 60000;

		// The consumer is created inside "describe" of the publisher, so both run at the same time
		await describe('rabbitmqconsume', async function(consumer, next) {

			var received = [];
			consumer.output = msg => received.push(msg);
			consumer.configure({ url: URL, queue: QUEUE, prefetch: 2, ack: 'manual', json: true });
			await until(() => consumer.current_status && consumer.current_status.online);

			// A publisher from amqplib, like another application
			const amqp = require('amqplib');
			var conn = await amqp.connect(URL);
			var ch = await conn.createChannel();
			await ch.assertQueue(QUEUE, { durable: true });

			ch.sendToQueue(QUEUE, Buffer.from(JSON.stringify({ order: 1 })), { contentType: 'application/json', headers: { source: 'shop' } });
			ch.sendToQueue(QUEUE, Buffer.from('plain text'));
			ch.sendToQueue(QUEUE, Buffer.from(JSON.stringify({ order: 3 })));

			consumer.ok(await until(() => received.length === 2), 'Receives');
			await wait(300);
			consumer.ok(received.length === 2, 'Prefetch: only 2 messages without ack');

			var first = received[0];
			consumer.ok(first.data.order === 1 && first.repo.rabbitmq.queue === QUEUE && first.repo.rabbitmq.headers.source === 'shop' && received[1].data === 'plain text', 'JSON, text and details');
			consumer.ok(consumer.current_status.waiting === 2, 'Two messages wait for ack');

			// The first message comes back to "ack", the second to "nack" (back to the queue)
			var instance = consumer.instance;
			instance.message({ input: 'ack', repo: first.repo, data: first.data, destroy: NOOP });
			instance.message({ input: 'nack', repo: received[1].repo, data: received[1].data, destroy: NOOP });

			consumer.ok(await until(() => received.length >= 4), 'More messages after ack');
			var again = received.slice(2).find(msg => msg.data === 'plain text');
			consumer.ok(again && again.repo.rabbitmq.redelivered === true, 'Nack sends the message again');

			for (let msg of received.slice(2))
				instance.message({ input: 'ack', repo: msg.repo, data: msg.data, destroy: NOOP });

			await wait(300);
			var check = await ch.checkQueue(QUEUE);
			consumer.ok(check.messageCount === 0 && consumer.current_status.waiting === 0, 'The queue is empty');

			instance.close();
			await ch.close();
			await conn.close();
			next();
		});

		await describe('rabbitmqpublish', async function(test, next) {

			var msg;

			test.configure({ url: URL, exchange: '', routingkey: QUEUE + '_out', persistent: true, dynamic: false });
			await until(() => test.current_status && test.current_status.online);

			msg = await test.input('input', { invoice: 'F-2026-1', total: 120 });
			test.ok(msg.output === 'output' && msg.data.routingkey === QUEUE + '_out', 'Confirmed by RabbitMQ');

			const amqp = require('amqplib');
			var conn = await amqp.connect(URL);
			var ch = await conn.createChannel();
			var got = await ch.get(QUEUE + '_out', { noAck: true });
			test.ok(got && JSON.parse(got.content.toString()).invoice === 'F-2026-1' && got.properties.contentType === 'application/json' && got.properties.deliveryMode === 2, 'JSON, persistent');

			test.configure({ url: URL, exchange: '', routingkey: QUEUE + '_out', persistent: false, dynamic: true });
			await until(() => test.current_status && test.current_status.online);
			await ch.assertQueue(QUEUE + '_other', { durable: true });
			msg = await test.input('input', { routingkey: QUEUE + '_other', headers: { a: 1 }, data: 'hello' });
			got = await ch.get(QUEUE + '_other', { noAck: true });
			test.ok(msg.output === 'output' && got && got.content.toString() === 'hello' && got.properties.headers.a === 1, 'The message chooses the queue');

			test.configure({ url: 'http://wrong', routingkey: 'x' });
			msg = await test.input('input', 'x');
			test.ok(msg.output === 'error', 'Only amqp://');

			await ch.deleteQueue(QUEUE);
			await ch.deleteQueue(QUEUE + '_out');
			await ch.deleteQueue(QUEUE + '_other');
			await ch.close();
			await conn.close();
			test.instance.close();
			next();
		});

		done();
	});
});
