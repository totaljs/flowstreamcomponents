// FlowStream Tester
// Component: opcua.html
// It starts an OPC UA server of node-opcua (npm install node-opcua-client node-opcua-server).

var UA;

try {
	// The test needs a few parts of node-opcua which "node-opcua-server" doesn't export
	// They are loaded next to the server, so the server and the test use the same copies
	let server = require.resolve('node-opcua-server');
	let near = name => require(require.resolve(name, { paths: [server] }));
	UA = Object.assign({}, require(server), near('node-opcua-variant'), near('node-opcua-status-code'), near('node-opcua-certificate-manager'));
	require('node-opcua-client');
} catch (e) {
	console.log('[SKIPPED] OPC UA - install "node-opcua-client" and "node-opcua-server"');
	process.exit(0);
}

const Path = require('path');
const Os = require('os');

const PORT = 26000 + Math.floor(Math.random() * 1000);

var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

var until = async function(fn, ms) {
	for (let i = 0; i < (ms || 5000) / 50; i++) {
		if (fn())
			return true;
		await wait(50);
	}
	return false;
};

var temperature = 21.5;
var setpoint = 20;
var running = true;
var name = 'Press 1';

(async function() {

	var server = new UA.OPCUAServer({
		port: PORT,
		resourcePath: '/UA/Flow',
		allowAnonymous: true,
		serverCertificateManager: new UA.OPCUACertificateManager({ rootFolder: Path.join(Os.tmpdir(), 'flowtest_opcua_pki'), automaticallyAcceptUnknownCertificate: true }),
		userManager: { isValidUser: (user, password) => user === 'petra' && password === 'secret123' }
	});

	await server.initialize();

	var space = server.engine.addressSpace;
	var ns = space.getOwnNamespace();
	var machine = ns.addObject({ organizedBy: space.rootFolder.objects, browseName: 'Machine' });
	var variable = (id, type, get, set) => ns.addVariable({ componentOf: machine, nodeId: 's=' + id, browseName: id, dataType: type, accessLevel: set ? 'CurrentRead | CurrentWrite' : 'CurrentRead', userAccessLevel: set ? 'CurrentRead | CurrentWrite' : 'CurrentRead', value: { get: () => new UA.Variant({ dataType: UA.DataType[type], value: get() }), set: set ? function(variant) { set(variant.value); return UA.StatusCodes.Good; } : undefined } });

	variable('Temperature', 'Double', () => temperature);
	variable('Setpoint', 'Double', () => setpoint, value => setpoint = value);
	variable('Running', 'Boolean', () => running, value => running = value);
	variable('Name', 'String', () => name, value => name = value);

	await server.start();

	var endpoint = 'opc.tcp://127.0.0.1:' + PORT + '/UA/Flow';
	var nsindex = ns.index;
	var node = id => 'ns=' + nsindex + ';s=' + id;

	require('../tester')(async function(describe, done) {

		this.timeout = 60000;

		await describe('opcua', async function(test, next) {

			// Every run starts without trusted servers
			require('fs').rmSync(PATH.databases('opcua_pki'), { recursive: true, force: true });

			var msg;
			var base = { endpoint: endpoint, security: 'None', policy: 'None', username: '', password: '', operation: 'read', nodes: node('Temperature') + '\n' + node('Running'), interval: 100, timeout: 10 };

			test.configure(base);
			await wait(300);

			msg = await test.input('input', {});
			test.ok(msg.output === 'output' && msg.data.length === 2 && msg.data[0].value === 21.5 && msg.data[0].status === 'Good' && msg.data[1].value === true, 'Reads the configured nodes');
			test.ok(test.current_status.online, 'Online');

			msg = await test.input('input', { node: node('Name') });
			test.ok(msg.output === 'output' && msg.data.value === 'Press 1', 'Reads one node');

			msg = await test.input('input', { operation: 'write', node: node('Setpoint'), value: '22.5' });
			test.ok(msg.output === 'output' && setpoint === 22.5 && msg.data.type === 'Double', 'Writes with the type of the node');

			msg = await test.input('input', { operation: 'write', node: node('Running'), value: false });
			test.ok(msg.output === 'output' && running === false, 'Writes a Boolean');

			msg = await test.input('input', { operation: 'write', node: node('Temperature'), value: 99 });
			test.ok(msg.output === 'error' && msg.data.error.indexOf('Bad') !== -1 && temperature === 21.5, 'A read-only node');

			msg = await test.input('input', { node: 'ns=' + nsindex + ';s=Missing' });
			test.ok(msg.output === 'output' && msg.data.status === 'BadNodeIdUnknown', 'A missing node');

			// User name
			test.configure(Object.assign({}, base, { username: 'petra', password: 'wrong' }));
			await wait(300);
			msg = await test.input('input', {});
			test.ok(msg.output === 'error', 'Wrong password');

			test.configure(Object.assign({}, base, { username: 'petra', password: 'secret123' }));
			await wait(300);
			msg = await test.input('input', {});
			test.ok(msg.output === 'output' && msg.data[0].value === 21.5, 'User name and password');

			// Subscription: every change comes to the output
			var received = [];
			test.output = item => received.push(item);
			test.configure(Object.assign({}, base, { operation: 'subscribe', nodes: node('Temperature') }));
			test.ok(await until(() => received.find(item => item.output === 'output' && item.data.value === 21.5)), 'Subscribe: the first value');
			temperature = 23.75;
			test.ok(await until(() => received.find(item => item.output === 'output' && item.data.value === 23.75)), 'Subscribe: a change');

			// Encrypted: an unknown server is refused, then trusted
			var ask = () => new Promise(resolve => test.instance.message({ data: {}, send: (output, data) => resolve({ output: output, data: data }) }));
			test.configure(Object.assign({}, base, { security: 'SignAndEncrypt', policy: 'Basic256Sha256', accept: false, operation: 'read' }));
			await wait(300);
			var result = await ask();
			test.ok(result.output === 'error' && result.data.error.indexOf('BadCertificateUntrusted') !== -1, 'An unknown server is refused');

			test.configure(Object.assign({}, base, { security: 'SignAndEncrypt', policy: 'Basic256Sha256', accept: true, operation: 'read' }));
			await wait(300);
			result = await ask();
			test.ok(result.output === 'output' && result.data[0].value === 23.75, 'Sign and encrypt');

			test.configure(Object.assign({}, base, { endpoint: 'http://wrong' }));
			await wait(100);
			test.ok(test.current_status.error.indexOf('opc.tcp://') !== -1, 'Only opc.tcp://');

			test.instance.close();
			await wait(300);
			await server.shutdown(0);
			require('fs').rmSync(PATH.databases('opcua_pki'), { recursive: true, force: true });
			next();
		});

		done();
	});

})();
