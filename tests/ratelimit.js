// FlowStream Tester
// Component: ratelimit.html

require('../tester')(async function(describe, done) {

	var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

	await describe('ratelimit', async function(test, next) {

		var received = [];
		test.output = msg => received.push(msg);
		test.configure({ key: 'user.id', count: 2, period: 1 });

		var send = function(data) {
			test.tester.flowstream.trigger(test.instance.id + '__input', data);
		};

		send({ user: { id: 'petra' } });
		send({ user: { id: 'petra' } });
		send({ user: { id: 'petra' } });
		send({ user: { id: 'jan' } });
		send({ nobody: true });
		await wait(50);

		var outputs = received.map(msg => msg.output).join(',');
		test.ok(outputs === 'output,output,blocked,output,blocked', 'Two messages per key, then blocked');
		test.ok(received[2].repo.ratelimit && received[2].repo.ratelimit.key === 'petra' && received[2].repo.ratelimit.retry === 1, 'Retry time of a blocked message');
		test.ok(received[0].data.user.id === 'petra', 'Message continues unchanged');

		await wait(1000);
		received.length = 0;
		send({ user: { id: 'petra' } });
		await wait(50);
		test.ok(received[0] && received[0].output === 'output', 'Allowed again after the period');

		send({ user: { id: 'petra' } });
		send({ user: { id: 'petra' } });
		await wait(50);
		test.instance.trigger();
		send({ user: { id: 'petra' } });
		await wait(50);
		test.ok(received.map(msg => msg.output).join(',') === 'output,output,blocked,output', 'Reset');

		test.instance.close();
		next();
	});

	done();
});
