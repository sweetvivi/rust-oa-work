/** 东八区的今天：00:00 到当前时刻，时间戳为秒。 */
export function utc8Today(now = Date.now()) {
  const offset = 8 * 60 * 60 * 1000;
  const shifted = now + offset;
  const startOfDay = Math.floor(shifted / 86_400_000) * 86_400_000;
  return {
    start: Math.floor((startOfDay - offset) / 1000),
    end: Math.floor(now / 1000),
    date: new Date(startOfDay).toISOString().slice(0, 10),
  };
}
