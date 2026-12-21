/** CommonMark 行内代码 span：连续 N 个反引号开启，由下一个恰好 N 个反引号闭合。 */
export interface CodeSpan {
  /** 开启反引号 run 的起点。 */
  start: number
  /** 闭合 run 之后的偏移（不含）。 */
  end: number
  /** 两侧 run 的反引号个数。 */
  ticks: number
}

/**
 * 先单次扫描收集所有反引号 run，再按长度索引「同长度的下一个 run」，
 * 因此整体是线性的：大量不同长度且无闭合的输入不会退化为平方。
 * 找不到等长闭合 run 的反引号按普通文本处理。
 */
export function codeSpanRanges(text: string): CodeSpan[] {
  const starts: number[] = []
  const lengths: number[] = []
  for (let index = 0; index < text.length;) {
    if (text[index] !== '`') {
      index += 1
      continue
    }
    const start = index
    while (text[index] === '`') index += 1
    starts.push(start)
    lengths.push(index - start)
  }

  const runsByLength = new Map<number, number[]>()
  const positions: number[] = []
  for (let run = 0; run < starts.length; run += 1) {
    const sameLength = runsByLength.get(lengths[run])
    positions.push(sameLength ? sameLength.length : 0)
    if (sameLength) sameLength.push(run)
    else runsByLength.set(lengths[run], [run])
  }

  const spans: CodeSpan[] = []
  for (let run = 0; run < starts.length;) {
    const sameLength = runsByLength.get(lengths[run])!
    const closing = sameLength[positions[run] + 1]
    if (closing === undefined) {
      run += 1
      continue
    }
    spans.push({ start: starts[run], end: starts[closing] + lengths[closing], ticks: lengths[run] })
    run = closing + 1
  }
  return spans
}

/** 返回覆盖 index 的代码 span（start <= index < end）；spans 有序互不重叠，按二分查找。 */
export function codeSpanAt(spans: readonly CodeSpan[], index: number): CodeSpan | null {
  let low = 0
  let high = spans.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (spans[middle].end <= index) low = middle + 1
    else high = middle
  }
  const span = spans[low]
  return span && span.start <= index ? span : null
}

/** 区间 [from, to) 是否与任一代码 span 相交；spans 按起点有序且互不重叠，按二分查找。 */
export function overlapsCodeSpan(spans: readonly CodeSpan[], from: number, to: number): boolean {
  let low = 0
  let high = spans.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (spans[middle].end <= from) low = middle + 1
    else high = middle
  }
  return low < spans.length && spans[low].start < to
}
