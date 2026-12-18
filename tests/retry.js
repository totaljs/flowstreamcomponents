// FlowStream Tester
// Component: retry.html

require('../tester')(async function(describe, done) {

	await describe('retry', async function(test, next) {

		var instance = test.instance;
		var sent = [];

		// A fake message, so the "repo" of one message chain goes back to the "Retry" input
		var message = function(input, data, repo) {
			return { input: input, data: data, repo: repo, send: (output, value) => sent.push({ output: output, data: value === undefined ? data : value, at: Date.now() }) };
		};

		test.configure({ attempts: 2, delay: 50, backoff: 2, maxdelay: 1000 });

		var repo = {};
		instance.message(message('input', { id: 1 }, repo));
		test.ok(sent.length === 1 && sent[0].output === 'output' && sent[0].data.id === 1, 'Input is sent next');

		var start = Date.now();
		instance.message(message('retry', { error: 'HTTP 500' }, repo));
		await new Promise(resolve => setTimeout(resolve, 80));
		test.ok(sent.length === 2 && sent[1].output === 'output' && sent[1].data.id === 1 && sent[1].at - start >= 45, 'First retry sends the original data after the delay');

		start = Date.now();
		instance.message(message('retry', { error: 'HTTP 500' }, repo));
		await new Promise(resolve => setTimeout(resolve, 70));
		test.ok(sent.length === 2, 'Second retry waits longer (backoff)');
		await new Promise(resolve => setTimeout(resolve, 60));
		test.ok(sent.length === 3 && sent[2].output === 'output' && sent[2].at - start >= 95, 'Second retry');

		instance.message(message('retry', { error: 'HTTP 503' }, repo));
		test.ok(sent.length === 4 && sent[3].output === 'failed' && sent[3].data.attempts === 2 && sent[3].data.data.id === 1 && sent[3].data.error.error === 'HTTP 503', 'Failed after all attempts');

		// A new message starts from zero
		var repo2 = {};
		instance.message(message('input', { id: 2 }, repo2));
		instance.message(message('retry', 'error', repo2));
		test.ok(repo2['retry_' + instance.id].attempt === 1, 'Counter is per message');

		// A message which didn't pass through the input
		instance.message(message('retry', 'error', {}));
		test.ok(sent[sent.length - 1].output === 'failed', 'Unknown message goes to Failed');

		instance.close();
		var count = sent.length;
		await new Promise(resolve => setTimeout(resolve, 80));
		test.ok(sent.length === count, 'Close cancels waiting retries');

		next();
	});

	done();
});
