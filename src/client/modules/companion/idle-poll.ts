import { React } from '../../runtime.ts'

/** 连续 idleRounds 次没有变化后的轮询间隔：每轮翻倍，直到 idleCapMs。 */
export function pollDelay(baseMs: number, idleRounds: number, idleCapMs: number): number {
  let delay = baseMs
  for (let round = 0; round < idleRounds && delay < idleCapMs; round += 1) delay *= 2
  return Math.min(delay, idleCapMs)
}

interface IdlePollOptions {
  /** 轮询总开关：首屏未完成、面板不可见或对应面板未打开时为 false。 */
  active: boolean
  /** 有变化时的轮询间隔。 */
  baseMs: number
  /** 连续无变化时允许放慢到的上限。 */
  idleCapMs: number
  /** 执行一次轮询并返回结果是否变化；必须自己处理错误。 */
  tick: () => Promise<boolean> | boolean
  /** 变化时立即重启轮询，用于换书或换其他数据作用域。 */
  resetKey?: unknown
}

/** 轮询调度：关闭时停止，开启时立刻补一次；连续无变化逐步放慢，出现变化回到基础间隔。 */
export function useIdlePoll({ active, baseMs, idleCapMs, tick, resetKey }: IdlePollOptions): void {
  const tickRef = React.useRef(tick)
  tickRef.current = tick

  React.useEffect(() => {
    if (!active) return
    let stopped = false
    let timer = 0
    let idleRounds = 0
    const run = async () => {
      const changed = await tickRef.current()
      if (stopped) return
      idleRounds = changed ? 0 : idleRounds + 1
      timer = window.setTimeout(run, pollDelay(baseMs, idleRounds, idleCapMs))
    }
    void run()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [active, baseMs, idleCapMs, resetKey])
}
