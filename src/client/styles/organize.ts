/**
 * 整理态：笔记与书库作为顶层视图叠在阅读画布之上。
 * 覆盖层绝对定位、不参与正文网格，正文组件保持挂载，返回阅读态时页码与锚点不变。
 */
export const ORGANIZE_STYLES = `
.dsh-readpilot-organize{position:absolute;inset:0;z-index:40;display:flex;flex-direction:column;min-height:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary)}
.dsh-readpilot-organize-head{flex:none;display:flex;align-items:center;gap:var(--rp-space-4);flex-wrap:wrap;padding:var(--rp-space-4) var(--rp-space-6);border-bottom:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.dsh-readpilot-organize-head h3{margin:0;font-size:var(--rp-text-base);font-weight:650}
.dsh-readpilot-organize-close{margin-left:auto;height:var(--rp-control-sm);font-size:var(--rp-text-sm)}
.dsh-readpilot-organize-body{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}
`
