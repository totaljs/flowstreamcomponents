// FlowStream Tester
// Components: split.html, join.html

const Fs = require('fs');
const Path = require('path');

require('../tester')(async function(describe, done) {

	var flow = this.flowstream;
	var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

	// Processing of every item: later items are faster, so they come to Join in the reverse order
	flow.register('SLOWER', function(instance) {
		instance.inputs = [{ id: 'input', name: 'Input' }];
		instance.outputs = [{ id: 'output', name: 'Output' }];
		instance.message = function($) {
			if ($.data && $.data.drop) {
				$.destroy();
				return;
			}
			setTimeout(() => $.send('output', { name: $.data.name.toUpperCase() }), 100 - $.repo.split.index * 20);
		};
	});

	await describe('join', async function(test, next) {

		var received = [];
		test.output = msg => received.push(msg);
		test.configure({ timeout: 500 }, true);

		flow.add('split', Fs.readFileSync(Path.join(__dirname, '../components/split.html'), 'utf8'));

		await new Promise(resolve => flow.insert({
			split1: { component: 'split', config: { path: 'data.items' }, connections: { output: [{ id: 'slower1', index: 'input' }] } },
			slower1: { component: 'SLOWER', connections: { output: [{ id: test.instance.id, index: 'input' }] } }
		}, resolve));

		await wait(100);

		flow.trigger('split1__input', { data: { items: [{ name: 'ana' }, { name: 'jan' }, { name: 'petra' }] } });
		await wait(300);
		var msg = received[0];
		test.ok(msg && msg.output === 'output' && msg.data.map(item => item.name).join(',') === 'ANA,JAN,PETRA', 'Items keep the original order (Split path with a dot)');

		flow.trigger('split1__input', { data: { items: [{ name: 'ana' }, { drop: true }, { name: 'petra' }] } });
		await wait(700);
		msg = received[1];
		test.ok(msg && msg.output === 'incomplete' && msg.data.items.length === 2 && msg.data.missing[0] === 1 && msg.data.count === 3, 'Incomplete group after the timeout');

		test.ok(test.current_status && test.current_status.pending === 0 && test.current_status.joined === 1 && test.current_status.incomplete === 1, 'Status');

		received.length = 0;
		await test.input('input', 'alone');
		test.ok(received[0] && received[0].data.length === 1 && received[0].data[0] === 'alone', 'Message without Split');

		next();
	});

	done();
});
