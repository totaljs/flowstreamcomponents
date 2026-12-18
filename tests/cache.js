// FlowStream Tester
// Component: cache.html

require('../tester')(async function(describe, done) {

	var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

	await describe('cache', async function(test, next) {

		var instance = test.instance;
		var sent = [];

		// Fake messages, so the "repo" of one message chain goes back to the "Store" input
		var message = function(input, data, repo) {
			return { input: input, data: data, repo: repo, send: (output, value) => sent.push({ output: output, data: value === undefined ? data : value }) };
		};

		test.configure({ key: 'id', ttl: 1, max: 2 });

		var repo = {};
		instance.message(message('input', { id: 1 }, repo));
		test.ok(sent[0].output === 'miss', 'First message is a miss');

		instance.message(message('store', { id: 1, name: 'Petra' }, repo));
		test.ok(sent[1].output === 'output' && sent[1].data.name === 'Petra', 'Stored result is sent next');

		instance.message(message('input', { id: 1, other: true }, {}));
		test.ok(sent[2].output === 'output' && sent[2].data.name === 'Petra', 'Second message is a hit');

		// Max items: 2
		for (let id of [2, 3]) {
			let r = {};
			instance.message(message('input', { id: id }, r));
			instance.message(message('store', { id: id }, r));
		}
		sent.length = 0;
		instance.message(message('input', { id: 1 }, {}));
		test.ok(sent[0].output === 'miss', 'The oldest item is removed when the cache is full');

		instance.message(message('input', { id: 3 }, {}));
		test.ok(sent[1].output === 'output', 'Newer item stays');

		await wait(1100);
		instance.message(message('input', { id: 3 }, {}));
		test.ok(sent[2].output === 'miss', 'TTL');

		instance.message(message('input', { name: 'no id' }, {}));
		test.ok(sent[3].output === 'miss', 'Message without the key is a miss');

		instance.message(message('store', 'not from the cache', {}));
		test.ok(sent[4].output === 'output' && test.current_status, 'Store without a pending key only sends next');

		instance.close();
		next();
	});

	done();
});
