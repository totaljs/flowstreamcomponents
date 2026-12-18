// FlowStream Tester
// Component: catch.html

require('../tester')(async function(describe, done) {

	var flow = this.flowstream;

	// A component which fails in two ways: instance.throw() and an exception
	flow.register('FAILING', function(instance) {
		instance.inputs = [{ id: 'input', name: 'Input' }];
		instance.message = function($) {
			if ($.data === 'throw') {
				instance.throw('Something went wrong');
				$.destroy();
			} else
				throw new Error('Unexpected exception');
		};
	});

	var add = function(id) {
		return new Promise(resolve => flow.insert({ [id]: { component: 'FAILING', connections: {} } }, resolve));
	};

	var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

	await describe('catch', async function(test, next) {

		var caught = [];
		test.output = msg => caught.push(msg.data);
		test.onError = NOOP;

		// An instance created before the Catch: Catch is closed and made again
		await add('failing_before');
		test.instance.close();
		test.instance.module.make(test.instance, test.instance.config);

		await add('failing_after');

		flow.trigger('failing_before__input', 'throw');
		await wait(50);
		test.ok(caught.length === 1 && caught[0].error === 'Something went wrong' && caught[0].id === 'failing_before' && caught[0].component === 'FAILING', 'instance.throw() of an older instance');

		flow.trigger('failing_after__input', 'throw');
		await wait(50);
		test.ok(caught.length === 2 && caught[1].id === 'failing_after', 'instance.throw() of a newer instance');

		flow.trigger('failing_after__input', 'exception');
		await wait(50);
		test.ok(caught.length === 3 && caught[2].error === 'Unexpected exception' && caught[2].id === 'failing_after' && !!caught[2].stack, 'Exception');

		test.configure({ components: 'failing_before' });
		flow.trigger('failing_after__input', 'throw');
		await wait(50);
		test.ok(caught.length === 3, 'Filter ignores other instances');

		flow.trigger('failing_before__input', 'throw');
		await wait(50);
		test.ok(caught.length === 4, 'Filter accepts the instance');

		test.configure({ components: '', limit: 2 });
		await wait(1000);
		for (let i = 0; i < 5; i++)
			flow.trigger('failing_before__input', 'throw');
		await wait(50);
		test.ok(caught.length === 6, 'Limit per second');

		// Closing the only Catch restores the original functions
		var original = flow.$catch.onerror;
		test.instance.close();
		test.ok(!flow.$catch && flow.meta.flow.failing_before.throw === original, 'Close restores the FlowStream');

		next();
	});

	done();
});
