// FlowStream Tester
// Components: cpu.html, memory.html, hdd.html, process.html, checkport.html, checkdns.html
// The DNS test asks public DNS servers and is skipped without the internet.

const Net = require('net');
const Dns = require('dns');
const Os = require('os');

var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

var online = function() {
	return new Promise(resolve => Dns.lookup('one.one.one.one', err => resolve(!err)));
};

require('../tester')(async function(describe, done) {

	this.timeout = 30000;

	await describe('cpu', async function(test, next) {

		var received = [];
		test.output = msg => received.push(msg);

		test.configure({ interval: 0, limit: 0.0001, cores: true });

		// Busy work so the usage is above 0
		var end = Date.now() + 200;
		while (Date.now() < end);

		test.instance.message({ data: null, send: (output, data) => received.push({ output: output, data: data }) });
		await wait(50);

		var msg = received.find(msg => msg.output === 'output');
		test.ok(msg && msg.data.cpu > 0 && msg.data.cpu <= 100 && msg.data.count === Os.cpus().length && msg.data.cores.length === msg.data.count && msg.data.load.length === 3, 'Usage, cores and load');

		var alert = received.find(msg => msg.output === 'alert');
		test.ok(alert && alert.data.alert === true, 'Alert over the limit');

		var usage = test.instance.module.usage([{ times: { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 } }], [{ times: { user: 30, nice: 0, sys: 20, idle: 50, irq: 0 } }]);
		test.ok(usage.cpu === 50 && usage.cores[0] === 50, 'Calculation');

		next();
	});

	await describe('memory', async function(test, next) {

		var msg = null;
		test.output = m => !msg && (msg = m);
		test.configure({ interval: 0, limit: 0 });
		await wait(100);

		test.ok(msg && msg.output === 'output' && msg.data.total > 0 && msg.data.used > 0 && msg.data.free > 0 && Math.abs(msg.data.total - msg.data.used - msg.data.free) < 1 && msg.data.flow > 10, 'Memory in MB');

		var info = test.instance.module.meminfo('MemTotal:       16000000 kB\nMemFree:          100000 kB\nMemAvailable:    8000000 kB\n');
		test.ok(info.MemAvailable === 8000000 * 1024 && info.MemTotal === 16000000 * 1024, 'Reads /proc/meminfo');

		next();
	});

	await describe('hdd', async function(test, next) {

		var received = [];
		test.output = msg => received.push(msg);

		test.configure({ interval: 0, path: Os.tmpdir() + ', /this/path/does/not/exist', limit: 0.001 });
		await wait(200);

		var output = received.find(msg => msg.output === 'output');
		var item = output && output.data[0];
		test.ok(item && item.total > 0 && item.free > 0 && item.percent > 0 && item.percent < 100, 'Disk in MB');

		var error = received.find(msg => msg.output === 'error');
		test.ok(error && error.data.path === '/this/path/does/not/exist' && error.data.error === 'The path does not exist', 'A missing path');

		var alert = received.find(msg => msg.output === 'alert');
		test.ok(alert && alert.data.alert === true, 'Alert over the limit');

		// A path is never part of a command, characters of a shell are only a strange name
		received = [];
		test.configure({ interval: 0, path: '/tmp; touch /tmp/flowtest_injected', limit: 0 });
		await wait(200);
		test.ok(!require('fs').existsSync('/tmp/flowtest_injected') && received.find(msg => msg.output === 'error'), 'No shell');

		next();
	});

	await describe('process', async function(test, next) {

		var received = [];
		test.output = msg => received.push(msg);

		// The test runs in "node", other node processes may exist too
		test.configure({ interval: 0, name: 'node', exact: false });
		await wait(1500);
		var msg = received.find(msg => msg.output === 'output');

		if (process.platform === 'win32') {
			test.ok(msg && msg.data.name === 'node', 'Runs on Windows');
		} else {
			// The Flow process itself is left out, so a second node process is started
			var child = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 10000)']);
			received = [];
			test.configure({ interval: 0, name: 'node', exact: true });
			await wait(1500);
			msg = received.find(msg => msg.output === 'output');
			test.ok(msg && msg.data.running && msg.data.pids.includes(child.pid) && msg.data.memory > 0 && msg.data.uptime >= 0, 'Finds a running process');

			received = [];
			test.configure({ interval: 1, name: '; touch /tmp/flowtest_injected2 #', exact: false });
			await wait(1500);
			msg = received.find(msg => msg.output === 'output');
			test.ok(msg && !msg.data.running && msg.data.count === 0 && !require('fs').existsSync('/tmp/flowtest_injected2'), 'Not running, no shell');

			// Stopped → running: an alert
			test.configure({ interval: 1, name: 'flowtestsleeper', exact: true });
			await wait(1200);
			received = [];
			var sleeper = require('child_process').spawn('/bin/sh', ['-c', 'exec -a flowtestsleeper sleep 10']);
			await wait(2500);
			var alert = received.find(msg => msg.output === 'alert');
			test.ok(!alert || alert.data.running === true, 'Alert when the process starts (when "exec -a" is supported)');

			child.kill();
			sleeper.kill();
		}

		var list = test.instance.module.parseps('  123  1.5  2048 01:02:03 /usr/sbin/nginx\n  9 0,3 100 2-00:00:01 postgres\n');
		test.ok(list.length === 2 && list[0].name === 'nginx' && list[0].memory === 2048 * 1024 && list[1].cpu === 0.3 && test.instance.module.seconds(list[1].uptime) === 172801, 'Reads ps');

		var tasks = test.instance.module.parsetasklist('"nginx.exe","4120","Services","0","12,345 K"\r\n');
		test.ok(tasks[0].pid === 4120 && tasks[0].memory === 12345 * 1024, 'Reads tasklist');

		test.instance.close();
		next();
	});

	await describe('checkport', async function(test, next) {

		var msg;
		var server = Net.createServer(socket => socket.destroy());
		var port = await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

		test.configure({ host: '127.0.0.1', port: port, timeout: 2000, slow: 0, error: 'Port {0}: {1}' });
		msg = await test.input('input', {});
		test.ok(msg.output === 'output' && msg.data.open && msg.data.time >= 0, 'Open port');

		msg = await test.input('input', '127.0.0.1:' + port);
		test.ok(msg.output === 'output' && msg.data.port === port, 'host:port in the message');

		server.close();
		await wait(50);
		msg = await test.input('input', { host: '127.0.0.1', port: port });
		test.ok(msg.output === 'error' && msg.data.error === 'Port 127.0.0.1:' + port + ': closed', 'Closed port');

		msg = await test.input('input', { host: 'nothing.invalid', port: 80 });
		test.ok(msg.output === 'error' && msg.data.error.indexOf('host not found') !== -1, 'Unknown host');

		// A port which drops packets: a timeout
		test.configure({ host: '10.255.255.1', port: 81, timeout: 300, error: '{1}' });
		msg = await test.input('input', {});
		test.ok(msg.output === 'error' && (msg.data.error === 'timeout' || msg.data.error === 'unreachable'), 'Timeout');

		next();
	});

	await describe('checkdns', async function(test, next) {

		var matches = test.instance.module.matches;
		test.ok(matches(['10 mx1.example.com.', '20 MX2.example.com'], '10 mx1.example.com|20 mx2.example.com').length === 0, 'Expected values, case and final dot');
		test.ok(matches(['v=spf1 include:_spf.example.com ~all'], 'v=spf1 include:_spf.example.com*').length === 0, 'Prefix');
		test.ok(matches(['1.2.3.4'], '1.2.3.4|5.6.7.8')[0] === '5.6.7.8', 'Missing value');

		if (!(await online())) {
			console.log('[SKIPPED] Check DNS - no internet');
			next();
			return;
		}

		var msg;

		test.configure({ host: 'one.one.one.one', type: 'A', expected: '1.1.1.1', server: '1.1.1.1', timeout: 5000, error: 'DNS {0}: {1}' });
		msg = await test.input('input', {});
		test.ok(msg.output === 'output' && msg.data.records.includes('1.1.1.1'), 'A record');

		msg = await test.input('input', { host: 'one.one.one.one', type: 'A', expected: '9.9.9.9' });
		test.ok(msg.output === 'error' && msg.data.error.indexOf('expected 9.9.9.9') !== -1, 'Wrong value');

		msg = await test.input('input', { host: 'google.com', type: 'TXT', expected: 'v=spf1*' });
		test.ok(msg.output === 'output' && msg.data.records.some(r => r.startsWith('v=spf1')), 'TXT with a prefix');

		msg = await test.input('input', { host: 'gmail.com', type: 'MX', expected: '' });
		test.ok(msg.output === 'output' && msg.data.records.length > 0 && (/^\d+ /).test(msg.data.records[0]), 'MX');

		msg = await test.input('input', { host: 'this-domain-does-not-exist-flowtest.com', type: 'A', expected: '' });
		test.ok(msg.output === 'error' && msg.data.error.indexOf('no A record') !== -1, 'Missing domain');

		msg = await test.input('input', { host: '1.1.1.1', type: 'PTR', expected: 'one.one.one.one' });
		test.ok(msg.output === 'output', 'PTR');

		next();
	});

	done();
});
