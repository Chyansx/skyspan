// 离线状态以当前作用域中实际缓存的文件为准。安装到桌面由浏览器决定是否提供。
let installPrompt;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  const button = document.getElementById('install');
  if (button) button.hidden = false;
});

function queryWorker(worker, type) {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const finish = ready => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(ready);
    };
    const timer = setTimeout(() => finish(false), type === 'RESTORE' ? 60000 : 3000);
    channel.port1.onmessage = event => finish(!!event.data?.ready);
    try { worker.postMessage({ type }, [channel.port2]); }
    catch { finish(false); }
  });
}

export async function setupPWA(app) {
  const status = document.getElementById('offline-state');
  const install = document.getElementById('install');
  const action = document.getElementById('offline-action');
  if (location.protocol === 'file:' || import.meta.env.MODE === 'portable') {
    status.textContent = '单文件版已包含全部数据。移动文件后，浏览器可能会使用新的收藏记录。';
    return;
  }
  const service = navigator.serviceWorker;
  if (!import.meta.env.PROD || !service) {
    status.textContent = import.meta.env.DEV ? '开发预览不缓存站点。' : '此浏览器或地址不支持离线缓存。';
    return;
  }

  install.hidden = !installPrompt;
  install.onclick = async () => {
    if (!installPrompt) return;
    try { await installPrompt.prompt(); }
    catch { app.ui.toast('可以通过浏览器菜单添加到主屏幕'); }
    finally { installPrompt = null; install.hidden = true; }
  };
  window.addEventListener('appinstalled', () => {
    install.hidden = true;
    installPrompt = null;
  });

  let reg, applying = false, announced = null, check = 0;
  function show(message, label, onClick) {
    status.textContent = message;
    action.hidden = !label;
    action.textContent = label || '';
    action.onclick = onClick || null;
  }
  function applyUpdate() {
    if (!reg.waiting) return inspect();
    if (!app.stableView()) { app.ui.toast('镜头到达后再更新'); return; }
    // 仅在这个标签页明确选择更新后刷新，先将当前相机和图层写入地址。
    history.replaceState(null, '', app.buildShareURL());
    applying = true;
    show('正在切换版本…');
    reg.waiting.postMessage({ type: 'APPLY_UPDATE' });
  }
  async function inspect(restore = false) {
    const current = ++check;
    if (applying) return;
    // 首次安装也会短暂进入 waiting，只有已有活动版本时才是可切换的更新。
    if (reg.active && reg.waiting) {
      show('新版本已下载。更新时会保留当前视角。', '更新并重新打开', applyUpdate);
      if (announced !== reg.waiting) app.ui.toast('新版本已就绪，可在帮助中更新');
      announced = reg.waiting;
      return;
    }
    if (!reg.active || reg.active.state !== 'activated') {
      if (reg.installing || reg.waiting || reg.active) show('正在保存离线数据…');
      else show('离线数据未能保存，请检查连接和可用空间。', '重试', retry);
      return;
    }
    if (restore) show('正在补充离线数据…');
    const ready = await queryWorker(reg.active, restore ? 'RESTORE' : 'OFFLINE_STATUS');
    if (current !== check || applying) return;
    if (ready) show('已保存到此浏览器。断网时也能打开本站和视角链接。');
    else show('离线数据不完整，请联网后重新保存。', '重新保存', () => inspect(true));
  }
  function watch(worker) {
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (['activated', 'installed', 'redundant'].includes(worker.state)) inspect();
    });
  }
  async function retry() {
    show('正在检查离线缓存…');
    try {
      reg = await service.register(new URL('sw.js', document.baseURI), { updateViaCache: 'none' });
      reg.onupdatefound = () => watch(reg.installing);
      watch(reg.installing || reg.waiting || reg.active);
      inspect();
    } catch { show('本站暂时无法保存离线数据，请联网后重试。', '重试', retry); }
  }
  service.addEventListener('controllerchange', () => {
    if (applying) { location.reload(); return; }
    if (reg) inspect();
  });
  await retry();
  let lastCheck = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && reg && Date.now() - lastCheck > 1800000) {
      lastCheck = Date.now();
      reg.update().catch(() => {});
    }
  });
  document.getElementById('help').addEventListener('click', () => { if (reg) inspect(); });
}
