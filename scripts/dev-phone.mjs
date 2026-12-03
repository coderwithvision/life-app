// Live-reload on a real Android phone: the app on the phone loads your PC's dev server, so every file
// change appears within a second, with no rebuild or reinstall.
//
//   1. Window A:  npm run dev
//   2. Window B:  npm run dev:phone
//
// Needs: phone + PC on the same Wi-Fi, USB debugging on, and the android/ project present (npm run mobile:add:android).
import os from 'os';
import fs from 'fs';
import { spawn } from 'child_process';

const PORT = Number(process.env.PORT) || 3000;

function lanIp() {
  const candidates = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && !i.internal && !/virtual|vmware|vbox|wsl|docker|hyper-v|loopback/i.test(name)) {
        candidates.push({ name, address: i.address });
      }
    }
  }
  // prefer typical home/office ranges
  return (candidates.find((c) => /^192\.168\./.test(c.address)) || candidates[0] || {}).address;
}

const ip = process.env.DEV_HOST || lanIp();
if (!ip) {
  console.error('Could not find this PC\'s Wi-Fi address. Run  ipconfig  and start again with:  set DEV_HOST=<your IPv4>  (PowerShell: $env:DEV_HOST="<your IPv4>")');
  process.exit(1);
}
if (!fs.existsSync('android')) {
  console.error('No android/ folder here. Run  npm run build:mobile  then  npm run mobile:add:android  first (or copy your existing android folder into this project).');
  process.exit(1);
}

try {
  const r = await fetch(`http://localhost:${PORT}/healthz`);
  if (!r.ok) throw new Error('bad status');
} catch {
  console.error(`The dev server is not running. Open another terminal in this folder, run  npm run dev  and wait for "Server running", then start this again.`);
  process.exit(1);
}

console.log(`\nPhone will load  http://${ip}:${PORT}  (your PC).  Press Ctrl+C here to stop.\n`);
const child = spawn('npx', ['cap', 'run', 'android', '--live-reload', '--host', ip, '--port', String(PORT)], { stdio: 'inherit', shell: true });
child.on('exit', (code) => process.exit(code ?? 0));
