import { React } from '../../runtime.ts'

/**
 * 首屏后延后加载与面板可见性。
 *
 * 打开书时正文与图片只依赖 `open` 与 `pageView`，其余调用排到首屏渲染之后；
 * 面板不可见时同样不放行，恢复可见时立刻补一次。
 */

/** 面板不可见时动作队列的兜底间隔；恢复可见时会立刻再取一次。 */
export const HIDDEN_POLL_INTERVAL_MS = 60_000

/** 后台标签页不触发 rAF，用定时器兜底放行首屏后的延后加载。 */
const FIRST_PAINT_FALLBACK_MS = 300

/** 文档是否可见；没有 `document`（测试、预渲染）时按可见处理。 */
export function documentVisible(): boolean {
  if (typeof document === 'undefined') return true
  return document.visibilityState !== 'hidden'
}

/**
 * 首屏渲染完成且面板可见时为 true。
 *
 * key 变化（换书）后重新等一次首屏，标签页隐藏期间为 false；
 * 状态带 key，换书的那一次渲染就已是关闭，不会沿用上一本书的放行结果。
 */
export function useBackgroundGate(key: string | null): boolean {
  const [painted, setPainted] = React.useState<{ key: string | null; done: boolean }>({ key: null, done: false })
  const [visible, setVisible] = React.useState(documentVisible)

  React.useEffect(() => {
    if (typeof window === 'undefined') {
      setPainted({ key, done: true })
      return
    }
    let done = false
    let second = 0
    const finish = () => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      setPainted({ key, done: true })
    }
    const timer = window.setTimeout(finish, FIRST_PAINT_FALLBACK_MS)
    const first = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(() => { second = requestAnimationFrame(finish) })
      : 0
    return () => {
      done = true
      window.clearTimeout(timer)
      if (typeof cancelAnimationFrame !== 'function') return
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [key])

  React.useEffect(() => {
    if (typeof document === 'undefined') return
    const onChange = () => setVisible(documentVisible())
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])

  return visible && painted.key === key && painted.done
}
