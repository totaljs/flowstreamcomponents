// FlowStream Tester
// Components: modbus.html, serialport.html
// A small Modbus TCP server and the mock binding of serialport (no hardware).

const Net = require('net');

var wait = ms => new Promise(resolve => setTimeout(resolve, ms));

var until = async function(fn, ms) {
	for (let i = 0; i < (ms || 3000) / 50; i++) {
		if (fn())
			return true;
		await wait(50);
	}
	return false;
};

// Modbus TCP server: 100 holding registers, 100 coils, unit 1 only, no answer for unit 9
var registers = new Array(100).fill(0);
var coils = new Array(100).fill(false);
var requests = [];

registers[10] = 0x4366; registers[11] = 0x6666; // 230.4 as float32
registers[20] = 0xFFFE; // -2 as int16

var server = Net.createServer(function(socket) {
	var buffer = Buffer.alloc(0);
	socket.on('data', function(chunk) {
		buffer = Buffer.concat([buffer, chunk]);
		while (buffer.length >= 7 && buffer.length >= 6 + buffer.readUInt16BE(4)) {
			let length = buffer.readUInt16BE(4);
			let frame = buffer.subarray(0, 6 + length);
			buffer = buffer.subarray(6 + length);
			let unit = frame[6];
			let pdu = frame.subarray(7);
			let fn = pdu[0];
			let address = pdu.readUInt16BE(1);
			let response;

			requests.push(fn);

			if (unit === 9)
				continue;

			var exception = code => Buffer.from([fn | 0x80, code]);

			switch (fn) {
				case 3:
				case 4: {
					let count = pdu.readUInt16BE(3);
					if (address + count > registers.length) {
						response = exception(2);
						break;
					}
					response = Buffer.alloc(2 + count * 2);
					response[0] = fn;
					response[1] = count * 2;
					for (let i = 0; i < count; i++)
						response.writeUInt16BE(registers[address + i], 2 + i * 2);
					break;
				}
				case 1:
				case 2: {
					let count = pdu.readUInt16BE(3);
					let bytes = Math.ceil(count / 8);
					response = Buffer.alloc(2 + bytes);
					response[0] = fn;
					response[1] = bytes;
					for (let i = 0; i < count; i++)
						coils[address + i] && (response[2 + (i >> 3)] |= 1 << (i & 7));
					break;
				}
				case 5:
					coils[address] = pdu.readUInt16BE(3) === 0xFF00;
					response = Buffer.from(pdu);
					break;
				case 6:
					registers[address] = pdu.readUInt16BE(3);
					response = Buffer.from(pdu);
					break;
				case 15: {
					let count = pdu.readUInt16BE(3);
					for (let i = 0; i < count; i++)
						coils[address + i] = !!(pdu[6 + (i >> 3)] & (1 << (i & 7)));
					response = pdu.subarray(0, 5);
					break;
				}
				case 16: {
					let count = pdu.readUInt16BE(3);
					for (let i = 0; i < count; i++)
						registers[address + i] = pdu.readUInt16BE(6 + i * 2);
					response = pdu.subarray(0, 5);
					break;
				}
				default:
					response = exception(1);
			}

			let header = Buffer.from(frame.subarray(0, 7));
			header.writeUInt16BE(response.length + 1, 4);
			// The answer comes in two pieces, the component must join them
			let all = Buffer.concat([header, response]);
			socket.chain = (socket.chain || Promise.resolve()).then(function() {
				socket.write(all.subarray(0, 3));
				return wait(5);
			}).then(() => socket.write(all.subarray(3)));
		}
	});
	socket.on('error', () => {});
});

server.listen(0, '127.0.0.1', function() {

	var port = server.address().port;

	require('../tester')(async function(describe, done) {

		this.timeout = 30000;

		await describe('modbus', async function(test, next) {

			var msg;
			var base = { host: '127.0.0.1', port: port, unit: 1, operation: 'holding', address: 10, count: 1, type: 'float32', wordorder: 'big', interval: 0, timeout: 500 };

			test.configure(base);

			msg = await test.input('input', {});
			test.ok(msg.output === 'output' && msg.data.value === 230.4 && msg.data.values.length === 1, 'float32 from two registers');

			msg = await test.input('input', { address: 20, type: 'int16' });
			test.ok(msg.output === 'output' && msg.data.value === -2, 'int16');

			msg = await test.input('input', { operation: 'writeregister', address: 30, type: 'float32', wordorder: 'little', value: [12.5, -1] });
			test.ok(msg.output === 'output' && msg.data.written === 4, 'Write float32 with swapped words');

			msg = await test.input('input', { operation: 'holding', address: 30, count: 2, type: 'float32', wordorder: 'little' });
			test.ok(msg.data.values[0] === 12.5 && msg.data.values[1] === -1, 'Read them back');

			msg = await test.input('input', { operation: 'writeregister', address: 5, type: 'uint16', value: 1500 });
			test.ok(msg.output === 'output' && registers[5] === 1500 && requests[requests.length - 1] === 6, 'Write one register (function 6)');

			msg = await test.input('input', { operation: 'writecoil', address: 3, value: true });
			test.ok(msg.output === 'output' && coils[3] === true && requests[requests.length - 1] === 5, 'Write one coil (function 5)');

			msg = await test.input('input', { operation: 'writecoil', address: 8, value: [true, false, true] });
			test.ok(msg.output === 'output' && coils[8] && !coils[9] && coils[10] && requests[requests.length - 1] === 15, 'Write coils (function 15)');

			msg = await test.input('input', { operation: 'coils', address: 0, count: 11 });
			test.ok(msg.output === 'output' && msg.data.values.length === 11 && msg.data.values[3] === true && msg.data.values[10] === true && msg.data.values[0] === false, 'Read coils');

			msg = await test.input('input', { address: 99, count: 5, type: 'uint16' });
			test.ok(msg.output === 'error' && msg.data.error === 'Modbus exception 2: illegal data address', 'Modbus exception');

			msg = await test.input('input', { unit: 9 });
			test.ok(msg.output === 'error' && msg.data.error === 'Timeout', 'Timeout');

			// Many requests at the same time: every answer goes to its request
			var results = await Promise.all([1, 2, 3].map(i => new Promise(resolve => test.instance.message({ data: { address: 30, count: 1, type: 'float32', wordorder: 'little' }, send: (output, data) => resolve(data) }))));
			test.ok(results.every(item => item.value === 12.5), 'Parallel requests');

			msg = await test.input('input', { operation: 'writeregister', address: 1 });
			test.ok(msg.output === 'error' && msg.data.error === 'No value to write', 'No value');

			// Interval
			var received = [];
			test.output = item => received.push(item);
			test.configure(Object.assign({}, base, { interval: 0.1 }));
			test.ok(await until(() => received.filter(item => item.output === 'output').length >= 2), 'Reads with an interval');

			test.configure(Object.assign({}, base, { port: 1 }));
			received = [];
			test.instance.trigger();
			test.ok(await until(() => received.find(item => item.output === 'error')), 'No server');

			test.instance.close();
			server.close();
			next();
		});

		await describe('serialport', async function(test, next) {

			var MockBinding;
			try {
				MockBinding = require('@serialport/binding-mock').MockBinding;
				require('serialport');
			} catch (e) {
				console.log('[SKIPPED] Serial port - install "serialport" and "@serialport/binding-mock"');
				next();
				return;
			}

			MockBinding.createPort('/dev/ttyFLOW', { echo: true, record: true, manufacturer: 'FTDI' });
			test.instance.module.binding = MockBinding;

			var received = [];
			test.output = msg => received.push(msg);

			test.configure({ path: '/dev/ttyFLOW', baudrate: 115200, databits: 8, parity: 'none', stopbits: 1, delimiter: '\\r\\n', encoding: 'utf8', json: true, reconnect: 0 });
			test.ok(await until(() => received.find(msg => msg.output === 'status' && msg.data.online)), 'Opens the port');

			// The mock port sends back what it receives
			test.input('input', { temp: 21.5 });
			test.input('input', 'OK');
			test.ok(await until(() => received.filter(msg => msg.output === 'output').length === 2), 'Sends and receives');
			var data = received.filter(msg => msg.output === 'output');
			test.ok(data[0].data.temp === 21.5 && data[1].data === 'OK', 'Split by the delimiter, JSON');

			received = [];
			test.input('input', { list: true });
			test.ok(await until(() => received.find(msg => msg.output === 'output' && msg.data instanceof Array)), 'Lists ports');
			var list = received.find(msg => msg.data instanceof Array);
			test.ok(list.data[0].path === '/dev/ttyFLOW' && list.data[0].manufacturer === 'FTDI', 'Port info');

			received = [];
			test.configure({ path: '/dev/ttyMISSING', baudrate: 9600, reconnect: 0, delimiter: '' });
			await wait(200);
			test.ok(!test.current_status.online && test.current_status.error.length > 0, 'A missing port');

			test.instance.close();
			MockBinding.reset();
			next();
		});

		done();
	});
});
