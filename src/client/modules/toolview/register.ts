import { h } from '../../runtime.ts'
import { NS } from '../../locale/index.ts'
import { ReaderBooksToolView, ReaderOpenToolView, ReaderSearchToolView } from '../reader/ReaderToolView.ts'
import { RECEIPT_TOOL_NAMES, ReceiptToolView } from './ReceiptToolView.ts'
import type { TextFn } from '../../lib/types.ts'

/** First-party tool views for the reader tools. */
export function registerToolViews(ctx: any, t: TextFn, onOpen: (address: string) => void): void {
  ctx.effect(
    () => ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key: 'reader_books',
      locale: NS,
    }, (props: any) => h(ReaderBooksToolView, { ...props, t: props.t ?? t }))),
    'dsh-readpilot: reader_books tool view',
  )
  ctx.effect(
    () => ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key: 'reader_search',
      locale: NS,
    }, (props: any) => h(ReaderSearchToolView, { ...props, t: props.t ?? t, onOpen }))),
    'dsh-readpilot: reader_search tool view',
  )
  ctx.effect(
    () => ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key: 'reader_open',
      locale: NS,
    }, (props: any) => h(ReaderOpenToolView, { ...props, t: props.t ?? t, onOpen }))),
    'dsh-readpilot: reader_open tool view',
  )
  // 动作回执工具共用一张折叠卡：默认一行摘要，参数与完整结果在展开区。
  for (const key of RECEIPT_TOOL_NAMES) {
    ctx.effect(
      () => ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
        name: 'tool.call.toolview',
        key,
        locale: NS,
      }, (props: any) => h(ReceiptToolView, { ...props, t: props.t ?? t }))),
      `dsh-readpilot: ${key} tool view`,
    )
  }
}
