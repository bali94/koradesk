import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const OUTPUT_DIR = '/Users/x/development/koradesk/scripts/promo_assets';
mkdirSync(OUTPUT_DIR, { recursive: true });

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log('Launching headless Chrome on port 9228...');
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless',
      '--remote-debugging-port=9228',
      '--window-size=1920,1080',
      '--hide-scrollbars',
      '--disable-gpu',
      'http://localhost:8080/#demo',
    ],
    { stdio: 'ignore' }
  );

  try {
    let connected = false;
    let pageTarget = null;
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      try {
        const res = await fetch('http://127.0.0.1:9228/json/list');
        const list = await res.json();
        pageTarget = list.find((t) => t.type === 'page' && t.url.includes('#demo'));
        if (pageTarget) {
          connected = true;
          break;
        }
      } catch (e) {
        // waiting for port
      }
    }

    if (!connected || !pageTarget) {
      throw new Error('Could not connect to Chrome page target');
    }

    console.log('Connecting to WebSocket:', pageTarget.webSocketDebuggerUrl);
    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });

    let msgId = 1;
    function send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const curId = msgId++;
        const handler = (evt) => {
          const msg = JSON.parse(evt.data);
          if (msg.id === curId) {
            ws.removeEventListener('message', handler);
            if (msg.error) reject(msg.error);
            else resolve(msg.result);
          }
        };
        ws.addEventListener('message', handler);
        ws.send(JSON.stringify({ id: curId, method, params }));
      });
    }

    await send('Page.enable');
    await send('Runtime.enable');

    async function evaluate(code) {
      const res = await send('Runtime.evaluate', {
        expression: code,
        awaitPromise: true,
        returnByValue: true,
      });
      return res.result?.value;
    }

    async function capture(filename) {
      await sleep(1000);
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      const filePath = join(OUTPUT_DIR, filename);
      writeFileSync(filePath, Buffer.from(data, 'base64'));
      console.log(`Saved screenshot: ${filePath} (${Buffer.byteLength(data, 'base64')} bytes)`);
    }

    console.log('Waiting for Angular application to bootstrap...');
    await sleep(2500);

    async function clickNav(name) {
      return evaluate(`
        (() => {
          const btns = Array.from(document.querySelectorAll('.nav-item'));
          const b = btns.find(x => x.innerText.includes('${name}'));
          if (b) {
            b.click();
            return 'clicked ' + b.innerText;
          }
          return 'not found';
        })()
      `);
    }

    // 1. Dashboard
    console.log('Capturing Dashboard...');
    await clickNav('Tableau de bord');
    await capture('real_screen_dashboard.png');

    // 2. Board (Kanban)
    console.log('Capturing Board (Kanban)...');
    await clickNav('Board');
    await capture('real_screen_board.png');

    // 3. Projets
    console.log('Capturing Projets...');
    await clickNav('Projets');
    await capture('real_screen_projets.png');

    // 4. Journal (Pointage et Heures)
    console.log('Capturing Journal / Pointage...');
    await clickNav('Journal');
    await capture('real_screen_journal.png');

    // 5. Messagerie (Chat with active peer conversation)
    console.log('Capturing Messagerie (Chat)...');
    await clickNav('Messagerie');
    await sleep(800);
    await evaluate(`
      (() => {
        const peer = document.querySelector('.teams-peer-item');
        if (peer) peer.click();
      })()
    `);
    await capture('real_screen_messagerie.png');

    // 6. Tickets
    console.log('Capturing Tickets Table...');
    await clickNav('Tickets');
    await capture('real_screen_tickets.png');

    // 7. Drawer Open
    console.log('Capturing Ticket Drawer...');
    await evaluate(`
      (() => {
        const ticketLink = document.querySelector('.ticket-link') || document.querySelector('table tbody tr button');
        if (ticketLink) ticketLink.click();
      })()
    `);
    await capture('real_screen_drawer.png');

    console.log('All real screenshots captured successfully!');
    ws.close();
  } finally {
    chrome.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('Error during capture:', err);
  process.exit(1);
});
