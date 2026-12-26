import './ui/style.css';
import './ui/mobile.css';
import { loadElevation } from './core/elevationLoader.js';

const boot = document.getElementById('boot');
const status = document.getElementById('boot-status');
const retry = document.getElementById('boot-retry');
const root = document.getElementById('app');
const canvas = document.getElementById('scene');

function progress(message, value) {
  status.textContent = message;
  boot.style.setProperty('--stage', value);
  // 纹理按行分批生成，浏览器在下一批之前有机会绘制加载状态、处理输入。
  return new Promise(resolve => requestAnimationFrame(resolve));
}

function showError(message) {
  boot.classList.remove('done');
  root.inert = true;
  status.textContent = message;
  retry.hidden = false;
}

function reveal() {
  boot.style.setProperty('--stage', 1);
  boot.classList.add('done');
  root.inert = false;
}

async function start() {
  let failure = '无法启动 WebGL 2。请开启浏览器的硬件加速，或换用支持 WebGL 2 的浏览器。';
  try {
    const context = canvas.getContext('webgl2', {
      alpha: false, antialias: true, powerPreference: 'high-performance'
    });
    if (!context) return showError(failure);
    failure = '载入失败，请检查连接后重试。';
    await progress('正在载入高程和星表', 0.06);
    const [{ App }] = await Promise.all([
      import('./core/App.js'),
      loadElevation().catch(err => {
        failure = location.protocol === 'file:'
          ? '无法读取高程数据，请重新解压完整的离线文件。'
          : '高程文件缺失或不完整，请检查连接后重试。';
        throw err;
      })
    ]);
    failure = '场景未能启动，请关闭占用显存的标签页后重试。';
    const app = await App.create(canvas, context, progress);
    window.__solarApp = app;
    const lost = () => {
      app.contextLost = true;
      showError('图形连接中断，正在等待浏览器恢复。');
    };
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      lost();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      // Three.js 已重建上下文。沿用相机、日期和图层，只重建依赖帧尺寸的补丁。
      app.resize();
      app.lastTime = performance.now();
      app.contextLost = false;
      retry.hidden = true;
      requestAnimationFrame(() => { if (!app.contextLost) reveal(); });
    });
    if (context.isContextLost()) lost();
    else reveal();
    setupPWA();
  } catch (error) {
    console.error('[SkySpan]', error);
    showError(failure);
  }
}

start();

// PWA：注册 Service Worker，发现新版本时提示「立即刷新」
function setupPWA() {
  const offline = document.getElementById('offline-state');
  if (location.protocol === 'file:') { offline.textContent = '单文件版，所需数据已内置。'; return; }
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
    offline.textContent = '仅在支持离线存储的正式站点可用。';
    return;
  }
  const showUpdate = (reg) => {
    let bar = document.getElementById('update-bar');
    if (!bar) {
      bar = document.createElement('button');
      bar.id = 'update-bar';
      bar.type = 'button';
      bar.textContent = '发现新版本 · 立即刷新';
      document.getElementById('app').appendChild(bar);
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) return;
        reloading = true;
        location.reload();
      });
      bar.addEventListener('click', () => {
        const w = reg.waiting || reg.installing;
        if (w) w.postMessage({ type: 'SKIP_WAITING' });
        else location.reload();
      });
    }
    bar.classList.add('show');
  };
  let lastCheck = Date.now();
  void (async () => {
    try {
      const reg = await navigator.serviceWorker.register(new URL('./sw.js', document.baseURI));
      if (reg.waiting) showUpdate(reg);
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate(reg);
        });
      });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && Date.now() - lastCheck > 1800000) {
          lastCheck = Date.now();
          reg.update().catch(() => {});
        }
      });
    } catch { /* 注册失败不影响主功能 */ }
  })();
}
