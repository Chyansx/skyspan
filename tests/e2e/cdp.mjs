// SkySpan E2E：Chrome DevTools Protocol 场景执行器（Node 22+ 内置 WebSocket / fetch）
// 场景 JSON：{ name, url, width, height, mobile, steps:[...] }
// 步骤：eval / check / wait / settle / shot / key / text / click / dblclick / tap / touch / move / down / up / wheel / reload / resize / download
//   check: { type:'check', label, expr, expect }  expect 支持原始值深比较，或 { approx, tol } / { min } / { max } / { includes } / { gte } / { lte } / { truthy } / { length }
import fs from 'node:fs';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SPEC_KEYS = ['approx', 'tol', 'min', 'max', 'gte', 'lte', 'includes', 'truthy', 'length'];
export function matchExpect(actual, expect) {
  if (expect !== null && typeof expect === 'object' && !Array.isArray(expect)) {
    const keys = Object.keys(expect);
    const isSpec = keys.length > 0 && keys.every((k) => SPEC_KEYS.includes(k));
    if (isSpec) {
      if ('approx' in expect) return typeof actual === 'number' && Math.abs(actual - expect.approx) <= (expect.tol ?? 1e-6);
      if ('truthy' in expect && !!actual !== !!expect.truthy) return false;
      if ('min' in expect && !(typeof actual === 'number' && actual >= expect.min)) return false;
      if ('max' in expect && !(typeof actual === 'number' && actual <= expect.max)) return false;
      if ('gte' in expect && !(typeof actual === 'number' && actual >= expect.gte)) return false;
      if ('lte' in expect && !(typeof actual === 'number' && actual <= expect.lte)) return false;
      if ('includes' in expect && !(typeof actual === 'string' && actual.includes(expect.includes))) return false;
      if ('length' in expect && (!actual || actual.length !== expect.length)) return false;
      return true;
    }
    // 普通对象：逐键递归匹配（actual 必须为对象且包含同名键）
    if (actual === null || typeof actual !== 'object') return false;
    return keys.every((k) => (k in actual) && matchExpect(actual[k], expect[k]));
  }
  if (Array.isArray(expect)) {
    return Array.isArray(actual) && actual.length === expect.length && expect.every((v, i) => matchExpect(actual[i], v));
  }
  return actual === expect;
}

export async function runScenario(scenario, { port = 9222, base = 'http://127.0.0.1:4173/', outDir = null } = {}) {
  const url = /^https?:/.test(scenario.url) ? scenario.url : base.replace(/\/$/, '') + '/' + scenario.url.replace(/^\//, '');
  const results = [];
  const events = [];
  let failed = 0;
  const record = (ok, label, detail) => {
    if (!ok) failed++;
    results.push({ ok, label, detail });
    console.log(`${ok ? '  ok  ' : '  FAIL'}  ${label}${detail ? '  ' + detail : ''}`);
  };

  const resp = await fetch(`http://127.0.0.1:${port}/json/version`);
  if (!resp.ok) throw new Error('读取浏览器调试信息失败，HTTP ' + resp.status);
  const ws = new WebSocket((await resp.json()).webSocketDebuggerUrl);
  const downloads = new Map();
  let context, sessionId;
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject, timer } = pending.get(msg.id);
      clearTimeout(timer);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method) {
      if (msg.method === 'Browser.downloadWillBegin') {
        downloads.set(msg.params.guid, { file:msg.params.suggestedFilename });
      } else if (msg.method === 'Browser.downloadProgress') {
        const download = downloads.get(msg.params.guid);
        if (download) download.complete = msg.params.state === 'completed';
      } else if (msg.method === 'Runtime.exceptionThrown') {
        events.push({ type: 'exception', text: msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text });
      } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
        events.push({ type: 'console.' + msg.params.type, text: msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ') });
      }
    }
  };
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onclose = () => {
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(new Error('浏览器调试连接关闭'));
    }
    pending.clear();
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    const timer = setTimeout(() => {
      pending.delete(mid);
      reject(new Error('CDP 超时 ' + method));
    }, 45000);
    pending.set(mid, { resolve, reject, timer });
    const channel = /^(Browser|Target)\./.test(method) ? undefined : sessionId;
    ws.send(JSON.stringify({ id: mid, method, params, sessionId:channel }));
  });

  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('页面表达式异常：' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  };

  async function until(read, label, timeout = 30000) {
    const end = Date.now() + timeout;
    do {
      try {
        const value = await read();
        if (value) return value;
      } catch (e) {
        if (!/context was destroyed|Cannot find context|Inspected target navigated/.test(e.message)) throw e;
      }
      await sleep(60);
    } while (Date.now() < end);
    throw new Error('等待超时 ' + label);
  }
  const settle = () => until(() => evaluate(`(() => {
    const a = window.__solarApp;
    if (!a || window.__leaving || !document.querySelector('#boot.done')) return false;
    if (a.camTrace || a.cam.distTarget != null || a.surf.trace ||
        a.earthBlend !== a.surfBlend || a._pendingCity) return false;
    if (a.surfBlend && (a.detail._dirty || a.detail.busyState ||
        (a.earth.patchEnabled && a.earth._elevMeta?.q !== 1))) return false;
    return a.playing || a._nextIdleFrame > 0;
  })()`), '场景就绪', 60000);

  // 坐标从实际可点击区域取得。遮挡、收起或溢出时不能用 DOM.click 绕过。
  async function point(selector) {
    return until(() => evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el || el.disabled || !el.getClientRects().length || el.closest('[inert]')) return false;
      el.scrollIntoView({behavior:'instant',block:'nearest',inline:'nearest'});
      const r = el.getBoundingClientRect();
      const x = Math.round(r.left + r.width/2), y = Math.round(r.top + r.height/2);
      return el.contains(document.elementFromPoint(x,y)) && {x,y};
    })()`),selector,6000);
  }

  const BTN = { left: 1, right: 2, middle: 4 };
  const mouse = { x: 0, y: 0, buttons: 0 };
  const move = async (x, y, extra = {}) => {
    mouse.x = x; mouse.y = y;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: mouse.buttons, ...extra });
  };

  try {
    // 独立无痕上下文，复用调试端口时也不清空用户的存储或关闭已有标签。
    const { browserContextId } = await send('Target.createBrowserContext', { disposeOnDetach:true });
    context = browserContextId;
    const { targetId } = await send('Target.createTarget',{ url:'about:blank', browserContextId });
    sessionId = (await send('Target.attachToTarget',{ targetId, flatten:true })).sessionId;
    if (outDir) await send('Browser.setDownloadBehavior',{
      behavior:'allow', browserContextId, downloadPath:outDir, eventsEnabled:true
    });
    await send('Page.enable');
    await send('Runtime.enable');
    try { await send('Emulation.setFocusEmulationEnabled', { enabled: true }); } catch { /* 部分版本无 */ }
    try { await send('Page.setWebLifecycleState', { state: 'active' }); } catch { /* 可选 */ }
    let W = scenario.width || 1440, H = scenario.height || 900;
    const mobile = !!scenario.mobile;
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile });
    if (mobile) await send('Emulation.setTouchEmulationEnabled',{ enabled:true, maxTouchPoints:5 });
    await send('Page.bringToFront');
    // 分享验证记录写入值，不改动本机剪贴板。
    await send('Page.addScriptToEvaluateOnNewDocument',{ source:
      "Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.__copied=s}}})"
    });
    await send('Page.navigate', { url });
    await settle();

    for (const st of scenario.steps || []) {
      try {
        if (st.type === 'eval') {
          const v = await evaluate(st.expr);
          if (st.print !== false) console.log(`  eval  ${st.label || ''} => ${JSON.stringify(v)}`);
          if (st.expect !== undefined) record(matchExpect(v, st.expect), st.label || 'eval', JSON.stringify(v));
        } else if (st.type === 'check') {
          const v = await evaluate(st.expr);
          record(matchExpect(v, st.expect), st.label, `${JSON.stringify(v)}${st.note ? '  (' + st.note + ')' : ''}`);
        } else if (st.type === 'wait') {
          await until(() => evaluate(st.expr), st.label || st.expr, st.timeout);
        } else if (st.type === 'settle') {
          await settle();
        } else if (st.type === 'resize') {
          W = st.width;
          H = st.height;
          await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile });
          await until(() => evaluate(`innerWidth===${W} && innerHeight===${H}`), '视口方向切换');
          await settle();
        } else if (st.type === 'reload') {
          await evaluate('window.__leaving=true');
          await send('Page.reload');
          await settle();
        } else if (st.type === 'download') {
          const file = await until(() => Array.from(downloads.values()).find(d => d.complete && d.file.endsWith('.png')), '下载 PNG');
          const bytes = fs.readFileSync(path.join(outDir,path.basename(file.file)));
          const size = [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
          record(bytes.toString('ascii',1,4)==='PNG' && size[0]>=W && size[1]>=H, st.label, size.join('×'));
        } else if (st.type === 'shot') {
          // 等当前界面的入场和淡出过渡完成，不阻塞在地标脉冲之类的循环动画上。
          await evaluate(`Promise.allSettled(document.getAnimations()
            .filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime))
            .map(a => a.finished)).then(() => true)`);
          const r = await send('Page.captureScreenshot', { format: 'png' });
          const file = outDir ? path.join(outDir, st.path) : st.path;
          fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
          console.log(`  shot  ${file}`);
        } else if (st.type === 'move') {
          await move(st.x, st.y, st.mods ? { modifiers: st.mods } : {});
          if (st.steps) {
            for (let k = 1; k <= st.steps; k++) {
              await sleep(st.stepMs || 16);
              await move(st.x + (st.x2 - st.x) * k / st.steps, st.y + (st.y2 - st.y) * k / st.steps);
            }
          }
        } else if (st.type === 'down') {
          mouse.buttons |= BTN[st.button || 'left'];
          await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: st.x ?? mouse.x, y: st.y ?? mouse.y, button: st.button || 'left', buttons: mouse.buttons, clickCount: 1, modifiers: st.mods || 0 });
        } else if (st.type === 'up') {
          mouse.buttons &= ~BTN[st.button || 'left'];
          await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: st.x ?? mouse.x, y: st.y ?? mouse.y, button: st.button || 'left', buttons: mouse.buttons, clickCount: st.clickCount || 1, modifiers: st.mods || 0 });
        } else if (st.type === 'wheel') {
          // 若未给 x/y，则落在视口中心（画布上）
          for (let i = 0; i < (st.repeat ?? 1); i++) {
            await send('Input.dispatchMouseEvent', {
              type: 'mouseWheel', x: st.x ?? Math.round(W / 2), y: st.y ?? Math.round(H / 2),
              deltaX: st.dx || 0, deltaY: st.dy || 0, modifiers: st.mods || 0
            });
          }
        } else if (st.type === 'touch' || st.type === 'tap') {
          const frames = st.type === 'tap' ? [[st.selector ? await point(st.selector) : {x:st.x,y:st.y}]] : st.frames;
          for (const [i,frame] of frames.entries()) {
            const touchPoints = frame.map((pt,id) => ({id,x:pt.x ?? pt[0],y:pt.y ?? pt[1]}));
            await send('Input.dispatchTouchEvent',{ type:i ? 'touchMove':'touchStart',touchPoints });
            if (frames.length > 1) await sleep(20);
          }
          await send('Input.dispatchTouchEvent',{ type:'touchEnd', touchPoints:[] });
        } else if (st.type === 'click' || st.type === 'dblclick') {
          const n = st.type === 'dblclick' ? 2 : 1;
          const {x,y} = st.selector ? await point(st.selector) : { x:st.x ?? mouse.x, y:st.y ?? mouse.y };
          await move(x, y, st.mods ? { modifiers: st.mods } : {});
          for (let c = 1; c <= n; c++) {
            await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: st.button || 'left', buttons: BTN[st.button || 'left'], clickCount: c, modifiers: st.mods || 0 });
            await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: st.button || 'left', buttons: 0, clickCount: c, modifiers: st.mods || 0 });
          }
        } else if (st.type === 'key') {
          const base = { key: st.key, code: st.code || ('Key' + st.key.toUpperCase()), windowsVirtualKeyCode: st.vk || st.key.toUpperCase().charCodeAt(0), nativeVirtualKeyCode: st.vk || st.key.toUpperCase().charCodeAt(0), modifiers: st.mods || 0 };
          if (st.phase !== 'up') await send('Input.dispatchKeyEvent', { type: st.text ? 'keyDown' : 'rawKeyDown', ...base, text: st.text });
          if (st.phase !== 'down') await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
        } else if (st.type === 'text') {
          await send('Input.insertText', { text: st.text });
        } else {
          record(false, `未知步骤类型 ${st.type}`);
        }
      } catch (e) {
        record(false, st.label || st.type, '步骤异常：' + e.message);
        break;
      }
    }
  } finally {
    try { if (context) await send('Target.disposeBrowserContext',{ browserContextId:context }); }
    finally { ws.close(); }
  }

  // 页面异常 / 控制台 error / warning 一律判失败（three.js 着色器编译错误以 console.error 输出）
  if (events.length) {
    failed++;
    for (const ev of events) console.log(`  FAIL  [${ev.type}] ${String(ev.text).slice(0, 300)}`);
  } else {
    console.log('  ok    [events] 无页面异常 / 控制台错误');
  }
  return { name: scenario.name || path.basename(scenario.file || ''), total: results.length + 1, failed, events, results };
}
