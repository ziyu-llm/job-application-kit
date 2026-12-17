/**
 * 跨页面排队：浮窗、后台、每个主页面标签页各跑各的，只在自己页面里排队挡不住互相覆盖。
 * 用浏览器自带的锁（navigator.locks），同一个插件的所有页面共用；页面关掉时锁自动放开。
 */
export async function withLock<T>(name: string, work: () => Promise<T>): Promise<T> {
  return await navigator.locks.request(name, work);
}

export type Tried<T> = { ran: true; value: T } | { ran: false };
/** 拿得到锁才做；别处正占着就不等，返回 { ran: false } */
export async function tryLock<T>(name: string, work: () => Promise<T>): Promise<Tried<T>> {
  return await navigator.locks.request(name, { ifAvailable: true },
    async (lock): Promise<Tried<T>> => lock ? { ran: true, value: await work() } : { ran: false });
}
