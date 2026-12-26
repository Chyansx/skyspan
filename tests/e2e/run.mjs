// SkySpan E2E 总入口：启动（或复用）vite preview + 无头 Chrome，顺序执行 scenarios/*.json 并汇总结果
// 运行：npm run test:e2e            （全部场景）
//      npm run test:e2e -- layout   （按名字筛选）
// 环境变量：CHROME_PATH 指定浏览器；E2E_BASE 复用已启动的服务地址；E2E_CDP 复用已启动的调试端口（如 9222）
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { runScenario } from './cdp.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SCEN_DIR = path.join(HERE, 'scenarios');
const OUT_DIR = path.join(HERE, 'out');
let base = process.env.E2E_BASE;
let port = Number(process.env.E2E_CDP);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const filter = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const scenarios = fs.readdirSync(SCEN_DIR).filter((f) => f.endsWith('.json')).sort()
  .filter((f) => !filter.length || filter.some((k) => f.includes(k)))
  .map((f) => ({ ...JSON.parse(fs.readFileSync(path.join(SCEN_DIR, f), 'utf8')), file: f }));
if (!scenarios.length) { console.error('未找到匹配的场景'); process.exit(2); }

function findChrome() {
  const cands = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).flatMap(root => ['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe']
        .map(exe => path.join(root,exe)))
  ].filter(Boolean);
  return cands.find((p) => fs.existsSync(p));
}

let server, chrome, tmpProfile;

async function launchBrowser() {
  const exe = findChrome();
  if (!exe) throw new Error('未找到 Chrome/Chromium/Edge，可通过 CHROME_PATH 指定');
  tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'skyspan-e2e-'));
  const args = [
    '--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + tmpProfile,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
    '--window-size=1440,900', '--enable-gpu'
  ];
  if (process.env.E2E_SOFTWARE === '1') args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  chrome = spawn(exe, [...args, 'about:blank'], { stdio:'ignore', windowsHide:true });
  let failed;
  chrome.once('error', e => { failed = e; });
  // 让浏览器自己分配空闲端口，避免连入用户或并行测试的调试会话。
  const file = path.join(tmpProfile, 'DevToolsActivePort');
  const until = Date.now() + 25000;
  while (Date.now() < until) {
    if (failed) throw failed;
    if (chrome.exitCode !== null) throw new Error('浏览器启动失败，退出码 ' + chrome.exitCode);
    if (fs.existsSync(file)) {
      const value = Number(fs.readFileSync(file, 'utf8').split('\n')[0]);
      if (value > 0) return value;
    }
    await sleep(80);
  }
  throw new Error('浏览器调试端口启动超时');
}

async function closeBrowser() {
  if (!chrome?.pid || chrome.exitCode !== null) return;
  const exited = new Promise(resolve => chrome.once('exit', resolve));
  try {
    const meta = await (await fetch('http://127.0.0.1:' + port + '/json/version', { signal: AbortSignal.timeout(1500) })).json();
    const ws = new WebSocket(meta.webSocketDebuggerUrl);
    ws.onopen = () => ws.send(JSON.stringify({ id:1, method:'Browser.close' }));
    ws.onerror = () => ws.close();
    await Promise.race([exited, sleep(2000)]);
    ws.close();
  } catch { /* 启动过程中退出时可能没有端口 */ }
  if (chrome.exitCode === null && !chrome.signalCode) {
    chrome.kill();
    await Promise.race([exited, sleep(2000)]);
  }
}

try {
  if (!globalThis.WebSocket) throw new Error('浏览器测试需要自带 WebSocket 的 Node.js 22 或更高版本');
  if (!base) {
    if (!process.argv.includes('--reuse-build')) await build({ root: ROOT });
    if (!fs.existsSync(path.join(ROOT,'dist/index.html'))) throw new Error('找不到站点构建产物');
    server = await preview({ root: ROOT, preview: { host:'127.0.0.1', port:4173, open:false } });
    base = server.resolvedUrls.local[0];
  }
  if (!port) port = await launchBrowser();
  console.log('预览地址 ' + base + '，浏览器调试端口 ' + port);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log(`E2E 场景 ${scenarios.length} 个 · 输出 ${path.relative(ROOT, OUT_DIR)}/`);
  const summary = [];
  for (const sc of scenarios) {
    console.log(`\n▶ ${sc.file}  ${sc.width || 1440}×${sc.height || 900}  ${sc.url}`);
    const t0 = Date.now();
    const r = await runScenario(sc, { port, base, outDir: OUT_DIR });
    summary.push({ ...r, ms: Date.now() - t0 });
  }
  const failed = summary.reduce((a, s) => a + s.failed, 0);
  const total = summary.reduce((a, s) => a + s.total, 0);
  console.log('\n================ E2E 汇总 ================');
  for (const s of summary) console.log(`${s.failed ? 'FAIL' : 'PASS'}  ${s.name.padEnd(22)} ${s.total - s.failed}/${s.total}  ${(s.ms / 1000).toFixed(1)}s`);
  console.log(`合计：${total - failed}/${total} 通过`);
  process.exitCode = failed ? 1 : 0;
} catch (e) {
  console.error('E2E 运行失败：' + e.message);
  process.exitCode = 1;
} finally {
  await closeBrowser();
  if (server) await server.close();
  // 只清理由本次 mkdtemp 返回的独立临时目录。
  if (tmpProfile && path.dirname(tmpProfile) === path.resolve(os.tmpdir()) &&
      path.basename(tmpProfile).startsWith('skyspan-e2e-')) {
    fs.rmSync(tmpProfile, { recursive:true, force:true, maxRetries:6, retryDelay:150 });
  }
}
