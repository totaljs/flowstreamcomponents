// FlowStream Tester
// Components: websocketclient.html, tcp.html, udp.html

const Net = require('net');
const Dgram = require('dgram');

const PORT = 8000 + Math.floor(Math.random() * 1000);

var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

var until = async function(fn, ms) {
	for (let i = 0; i < (ms || 3000) / 50; i++) {
		if (fn())
			return true;
		await wait(50);
	}
	return false;
};

var freeport = function() {
	return new Promise(function(resolve) {
		var server = Net.createServer();
		server.listen(0, '127.0.0.1', function() {
			var port = server.address().port;
			server.close(() => resolve(port));
		});
	});
};

require('../tester')(async function(describe, done) {

	this.timeout = 30000;

	// WebSocket server: Total.js answers every message
	var headers = {};

	if (F.is5) {
		F.http({ ip: '127.0.0.1', port: PORT, load: 'none' });
		ROUTE('SOCKET /ws/', function($) {
			$.autodestroy();
			$.on('open', client => headers = client.headers);
			$.on('message', (client, data) => client.send({ echo: data }));
		});
	} else {
		F.http('release', { ip: '127.0.0.1', port: PORT });
		WEBSOCKET('/ws/', function() {
			this.autodestroy();
			this.on('open', client => headers = client.req.headers);
			this.on('message', (client, data) => client.send({ echo: data }));
		}, ['json']);
	}

	await wait(1000);

	await describe('websocketclient', async function(test, next) {

		var received = [];
		test.output = msg => received.push(msg);

		test.configure({ url: 'ws://127.0.0.1:' + PORT + '/ws/', type: 'json', headers: 'X-Token: secret-123\nBad Header: no', protocol: '', reconnect: 1, verify: true });

		test.ok(await until(() => test.current_status && test.current_status.online), 'Connects');
		test.ok(received[0] && received[0].output === 'status' && received[0].data.online === true, 'Status output');
		test.ok(headers['x-token'] === 'secret-123', 'Sends the headers');

		test.input('input', { hello: 'world' });
		test.ok(await until(() => received.find(msg => msg.output === 'output')), 'Receives');
		var msg = received.find(msg => msg.output === 'output');
		test.ok(msg.data.echo.hello === 'world', 'JSON in both directions');

		test.configure({ url: 'http://example.com', type: 'json' });
		await wait(50);
		test.ok(test.current_status.error.indexOf('ws://') !== -1 && !test.current_status.online, 'Only ws:// and wss://');

		test.instance.close();
		next();
	});

	await describe('tcp', async function(test, next) {

		var received = [];
		var port = await freeport();
		test.output = msg => received.push(msg);

		// Server mode, a plain socket is the client
		test.configure({ mode: 'server', host: '127.0.0.1', port: port, delimiter: '\\n', encoding: 'utf8', json: true, reconnect: 0, maxclients: 10 });
		test.ok(await until(() => test.current_status && test.current_status.online), 'Server listens');

		var lines = '';
		var client = Net.connect(port, '127.0.0.1');
		client.on('data', chunk => lines += chunk);
		await until(() => test.current_status.clients === 1);

		// One message split in two chunks, two messages in one chunk
		client.write('{"temp":2');
		await wait(30);
		client.write('1.5}\nhello\n');

		test.ok(await until(() => received.filter(msg => msg.output === 'output').length === 2), 'Messages split by the delimiter');
		var data = received.filter(msg => msg.output === 'output');
		test.ok(data[0].data.data.temp === 21.5 && data[1].data.data === 'hello' && data[0].data.client === '1', 'JSON is parsed, client ID');

		test.input('input', { client: '1', data: { ok: true } });
		test.input('input', 'to all');
		test.ok(await until(() => lines === '{"ok":true}\nto all\n'), 'Answers one client and all clients');

		client.destroy();
		test.ok(await until(() => test.current_status.clients === 0), 'Client disconnected');

		// Client mode, a plain server is the peer
		var sockets = [];
		var serverlines = '';
		var peer = Net.createServer(function(socket) {
			sockets.push(socket);
			socket.on('data', chunk => serverlines += chunk);
			socket.write('ready\r\n');
		});
		var peerport = await new Promise(resolve => peer.listen(0, '127.0.0.1', () => resolve(peer.address().port)));

		received = [];
		test.configure({ mode: 'client', host: '127.0.0.1', port: peerport, delimiter: '\\r\\n', encoding: 'utf8', json: false, reconnect: 1, maxclients: 10 });
		test.ok(await until(() => received.find(msg => msg.output === 'output' && msg.data === 'ready')), 'Client connects and receives');

		test.input('input', 'PING');
		test.ok(await until(() => serverlines === 'PING\r\n'), 'Client sends with the delimiter');

		sockets[0].destroy();
		test.ok(await until(() => received.find(msg => msg.output === 'status' && msg.data.online === false)), 'Status when the connection closes');
		test.ok(await until(() => sockets.length === 2, 3000), 'Reconnects');

		test.instance.close();
		for (let socket of sockets)
			socket.destroy();
		peer.close();
		next();
	});

	await describe('udp', async function(test, next) {

		var received = [];
		var port = await freeport();
		test.output = msg => received.push(msg);

		var peer = Dgram.createSocket('udp4');
		var peermessages = [];
		peer.on('message', (buffer, info) => peermessages.push({ text: buffer.toString(), port: info.port }));
		var peerport = await new Promise(resolve => peer.bind(0, '127.0.0.1', () => resolve(peer.address().port)));

		test.configure({ listen: true, bind: '127.0.0.1', port: port, host: '127.0.0.1', target: peerport, encoding: 'utf8', json: true, broadcast: false });
		test.ok(await until(() => test.current_status && test.current_status.online), 'Listens');

		peer.send('{"sensor":"a","value":7}', port, '127.0.0.1');
		test.ok(await until(() => received.length === 1), 'Receives');
		test.ok(received[0].data.data.value === 7 && received[0].data.port === peerport && received[0].data.address === '127.0.0.1', 'Data, address and port');

		test.input('input', { reading: 1 });
		test.ok(await until(() => peermessages.length === 1) && peermessages[0].text === '{"reading":1}' && peermessages[0].port === port, 'Sends to the target');

		// The received item can be sent back as an answer
		test.input('input', { address: '127.0.0.1', port: peerport, data: 'ACK' });
		test.ok(await until(() => peermessages.length === 2) && peermessages[1].text === 'ACK', 'Answers to an address');

		test.input('input', Buffer.alloc(70000));
		await wait(50);
		test.ok(test.current_status.error === 'The datagram is too large', 'Datagram size');

		test.instance.close();
		peer.close();
		next();
	});

	done();
});
