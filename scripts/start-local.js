import net from 'node:net';
import {spawn} from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const available = (port) => new Promise((resolve) => {
  const server = net.createServer();
  server.once('error', () => resolve(false));
  server.once('listening', () => server.close(() => resolve(true)));
  server.listen(port, '127.0.0.1');
});

let port = 3001;
while (!(await available(port)) && port < 3021) port += 1;
if (port >= 3021) throw new Error('Không tìm thấy cổng trống từ 3001 đến 3020.');

const child = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: {...process.env, PORT: String(port)},
  stdio: 'inherit',
});
setTimeout(() => {
  const opener = spawn('cmd.exe', ['/c', 'start', '', `http://localhost:${port}`], {detached: true, stdio: 'ignore'});
  opener.unref();
}, 1800).unref();
const stop = () => child.kill('SIGTERM');
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => process.exit(code ?? 0));
