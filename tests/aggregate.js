// FlowStream Tester
// Component: aggregate.html

require('../tester')(async function(describe, done) {

	var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

	await describe('aggregate', async function(test, next) {

		var received = [];
		test.output = msg => received.push(msg.data);

		test.configure({ interval: 0, path: 'temperature', group: '' });

		for (let value of [20, 22.5, '18', 'n/a', null, 25])
			test.tester.flowstream.trigger(test.instance.id + '__input', { temperature: value });

		await wait(50);
		test.instance.trigger();
		var stats = received[0];
		test.ok(stats && stats.count === 4 && stats.sum === 85.5 && stats.avg === 21.375 && stats.min === 18 && stats.max === 25 && stats.first === 20 && stats.last === 25, 'Statistics');
		test.ok(stats && stats.from instanceof Date && stats.to >= stats.from, 'Period');
		test.ok(test.current_status && test.current_status.ignored === 2, 'Values that are not numbers are ignored');

		test.instance.trigger();
		await wait(50);
		test.ok(received.length === 1, 'Empty interval sends nothing');

		test.configure({ interval: 0, path: 'value', group: 'sensor' });
		for (let item of [{ sensor: 'kitchen', value: 1 }, { sensor: 'garden', value: 10 }, { sensor: 'kitchen', value: 3 }])
			test.tester.flowstream.trigger(test.instance.id + '__input', item);
		await wait(50);
		test.instance.trigger();
		stats = received[1];
		test.ok(stats && stats.groups.kitchen.avg === 2 && stats.groups.kitchen.count === 2 && stats.groups.garden.max === 10, 'Group by');

		test.configure({ interval: 1000, path: '', group: '', empty: true });
		test.tester.flowstream.trigger(test.instance.id + '__input', 5);
		await wait(1200);
		stats = received[2];
		test.ok(stats && stats.count === 1 && stats.avg === 5, 'Interval');
		await wait(1000);
		test.ok(received[3] && received[3].count === 0, 'Empty interval with "Send empty intervals"');

		test.instance.close();
		next();
	});

	done();
});
