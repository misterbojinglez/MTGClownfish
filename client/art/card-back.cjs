// Renders card-back.svg (written by card-back.py) to ../public/card-back.webp. From this folder:
//   python3 card-back.py && ../../desktop/node_modules/.bin/electron $PWD/card-back.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const fail = (e) => {
  console.error(e);
  app.exit(1);
};
setTimeout(() => fail('timed out'), 20000);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('data:text/html,<title>card back</title>');
  const svg = fs.readFileSync(path.join(__dirname, 'card-back.svg')).toString('base64');
  const url = await win.webContents.executeJavaScript(`(async () => {
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,${svg}';
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('the drawing did not load')); });
    const c = document.createElement('canvas');
    c.width = 976;
    c.height = 1360;
    c.getContext('2d').drawImage(img, 0, 0, 976, 1360);
    return c.toDataURL('image/webp', 0.9);
  })()`);
  fs.writeFileSync(path.join(__dirname, '../public/card-back.webp'), Buffer.from(url.split(',')[1], 'base64'));
  app.exit(0);
}).catch(fail);
