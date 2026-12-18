import { spawn } from 'node:child_process';

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log('Testing demo buttons in headless Chrome...');
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless',
      '--remote-debugging-port=9231',
      '--window-size=1280,800',
      '--disable-gpu',
      'http://localhost:8080/',
    ],
    { stdio: 'ignore' }
  );

  try {
    let pageTarget = null;
    for (let i = 0; i < 20; i++) {
      await sleep(400);
      try {
        const res = await fetch('http://127.0.0.1:9231/json/list');
        const list = await res.json();
        pageTarget = list.find((t) => t.type === 'page' && t.url.includes('8080'));
        if (pageTarget) break;
      } catch (e) {}
    }

    if (!pageTarget) throw new Error('Target not found');

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });

    let msgId = 1;
    function send(method, params = {}) {
      return new Promise((res, rej) => {
        const curId = msgId++;
        const handler = (evt) => {
          const data = JSON.parse(evt.data);
          if (data.id === curId) {
            ws.removeEventListener('message', handler);
            if (data.error) rej(data.error);
            else res(data.result);
          }
        };
        ws.addEventListener('message', handler);
        ws.send(JSON.stringify({ id: curId, method, params }));
      });
    }

    await send('Runtime.enable');
    await sleep(1500);

    // Check presence of demo button
    const evalRes = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const buttons = Array.from(document.querySelectorAll('button, a'));
          const demoButtons = buttons.filter(b => b.innerText && b.innerText.includes('démo'));
          return {
            count: demoButtons.length,
            labels: demoButtons.map(b => b.innerText.trim())
          };
        })()
      `,
      returnByValue: true,
    });

    console.log('Demo buttons found on landing page:', evalRes.result.value);

    // Click on the first demo button
    console.log('Clicking the hero demo button...');
    const clickRes = await send('Runtime.evaluate', {
      expression: `
        (() => {
          const heroBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Tester la démo'));
          if (heroBtn) {
            heroBtn.click();
            return 'Clicked hero button';
          }
          return 'Not found';
        })()
      `,
      returnByValue: true,
    });
    console.log('Click result:', clickRes.result.value);

    await sleep(1200);

    // Verify hash changed to #demo and demo shell loaded
    const stateRes = await send('Runtime.evaluate', {
      expression: `
        (() => {
          return {
            hash: window.location.hash,
            hasDemoShell: !!document.querySelector('.app-shell'),
            hasSidebar: !!document.querySelector('.sidebar'),
            heading: document.querySelector('.workspace-heading h1')?.innerText || 'None'
          };
        })()
      `,
      returnByValue: true,
    });
    console.log('App state after click:', stateRes.result.value);

    ws.close();
  } finally {
    chrome.kill('SIGKILL');
  }
}

main().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
