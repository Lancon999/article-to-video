import fs from 'node:fs/promises';
import path from 'node:path';

const pages = await fetch('http://127.0.0.1:9222/json').then((response) => response.json());
const page = pages.find((item) => item.type === 'page' && /5173|300\d/.test(item.url));
if (!page) throw new Error('Không tìm thấy trang Article2Video đang mở.');
const socket = new WebSocket(page.webSocketDebuggerUrl);
const result = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('CDP timeout')), 5000);
  socket.addEventListener('open', () => socket.send(JSON.stringify({id: 1, method: 'Runtime.evaluate', params: {expression: "localStorage.getItem('article2video-v2-project')", returnByValue: true}})));
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id !== 1) return;
    clearTimeout(timer);
    resolve(message.result?.result?.value);
  });
  socket.addEventListener('error', reject);
});
socket.close();
if (!result) throw new Error('Trình duyệt chưa có dự án đang lưu.');
const project = JSON.parse(result);
const target = path.resolve('temp', 'current-browser-project.json');
await fs.mkdir(path.dirname(target), {recursive: true});
await fs.writeFile(target, JSON.stringify(project, null, 2));
console.log(JSON.stringify({target, scenes: project.scenes?.length || 0, title: project.article?.title, duration: project.scenes?.reduce((sum, scene) => sum + Number(scene.duration || 0), 0)}, null, 2));
