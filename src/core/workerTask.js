// 启动期的一次性任务。成功、超时或脚本加载失败都释放线程，具体回退由调用方处理。
export async function workerTask(create, message, transfer = []) {
  const worker = create();
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('后台计算超时')), 20000);
      worker.onmessage = ({ data }) => {
        if (data?.ok) resolve(data);
        else reject(new Error(data?.error || '后台计算失败'));
      };
      worker.onerror = worker.onmessageerror = event => {
        event.preventDefault();
        reject(new Error(event.message || '计算线程不可用'));
      };
      worker.postMessage(message, transfer);
    });
  } finally {
    clearTimeout(timer);
    worker.terminate();
  }
}
