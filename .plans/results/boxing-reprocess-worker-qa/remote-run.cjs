// QA launch control only; existing product browser assertions are unchanged.
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const root = process.argv[2];
function gate(name) {
  return new Promise(resolve => {
    const watcher = fs.watch(root, () => {
      if (fs.existsSync(path.join(root, name))) { watcher.close(); resolve(); }
    });
  });
}
(async () => {
  console.log('UNIT_READY', process.pid);
  await gate('launch-browser');
  const {chromium} = require(path.join(root, 'node_modules/playwright'));
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async options => {
    const browser = await launch({...options, executablePath:'/home/derrick/aerobeat-menu-int/.cache/ms-playwright/chromium-1234/chrome-linux/chrome', args:[...(options?.args || []),'--disable-gpu']});
    console.log('BROWSER_READY', process.pid);
    await gate('run-cases');
    return browser;
  };
  await import(pathToFileURL(path.join(root, 'scripts/validate-browser-authoring.js')).href);
})().catch(error => { console.error(error); process.exitCode = 1; });
