// 简单超时包装：原生 Shell 在执行某些命令时可能长时间不返回，
// 这里统一给出超时兜底，避免页面状态永久卡死。

export function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
    return new Promise((resolve) => {
        let done = false;
        const timer = setTimeout(() => {
            if (done) { return; }
            done = true;
            resolve(fallback);
        }, ms) as unknown as number;
        promise.then((value) => {
            if (done) { return; }
            done = true;
            clearTimeout(timer);
            resolve(value);
        }, () => {
            if (done) { return; }
            done = true;
            clearTimeout(timer);
            resolve(fallback);
        });
    });
}

export function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
