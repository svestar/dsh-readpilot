interface SessionEventSource {
  getSnapshot(): { entries: any[]; hasMore: boolean }
  subscribe(listener: () => void): () => void
}

interface SessionEventSink {
  nativeMode: boolean
  setEventSeq: (seq: number) => void
  setEntries: (entries: any[]) => void
  setHasMore: (value: boolean) => void
}

/** 原生模式的序号合并窗口：高频事件只推进一次 state。 */
const NATIVE_SEQ_THROTTLE_MS = 500

/**
 * 订阅一个会话的事件源并返回清理函数。
 * 原生渲染只推进事件序号（按 500ms 合并），折叠模式把条目镜像到本地状态。
 */
export function subscribeSessionEvents(source: SessionEventSource, sink: SessionEventSink): () => void {
  const seqOf = (entries: any[]) => (entries.length ? entries[entries.length - 1]?.event?.seq ?? 0 : 0)
  if (!sink.nativeMode) {
    const update = () => {
      const value = source.getSnapshot()
      sink.setEntries(value.entries)
      sink.setHasMore(value.hasMore)
      sink.setEventSeq(seqOf(value.entries))
    }
    update()
    return source.subscribe(update)
  }
  let lastSeq = -1
  let lastAt = 0
  let timer = 0
  const flush = () => {
    timer = 0
    if (lastSeq >= 0) sink.setEventSeq(lastSeq)
  }
  const update = () => {
    const seq = seqOf(source.getSnapshot().entries)
    if (seq === lastSeq) return
    lastSeq = seq
    const now = Date.now()
    if (now - lastAt >= NATIVE_SEQ_THROTTLE_MS) {
      lastAt = now
      sink.setEventSeq(seq)
      return
    }
    if (!timer) timer = window.setTimeout(flush, Math.max(0, NATIVE_SEQ_THROTTLE_MS - (now - lastAt)))
  }
  const unsubscribe = source.subscribe(update)
  update()
  return () => {
    unsubscribe()
    if (timer) window.clearTimeout(timer)
  }
}
