/**
 * 设置抽屉：贴在右侧的整高侧栏，只占一栏宽度，正文保持可见。
 * 分区内容沿用既有的设置区块样式，这里只补抽屉外形与分区内的表单字段。
 */
export const SETTINGS_STYLES = `
.dsh-readpilot-drawer-backdrop{padding:0;align-items:stretch}
.dsh-readpilot-settings-drawer{width:min(420px,100%);max-height:none;height:100%;box-sizing:border-box;gap:var(--rp-space-5);padding:var(--rp-space-6);border:0;border-left:1px solid var(--dsw-alias-border-l2);border-radius:0;box-shadow:-12px 0 36px rgba(15,23,42,.22);overflow:hidden}
/* 分区页签单独成行，用分隔线和下方设置项拉开层次，滚动正文时保持不动。 */
.dsh-readpilot-settings-tabs{flex:none;display:flex;padding-bottom:var(--rp-space-3);border-bottom:1px solid var(--dsw-alias-border-l2)}
.dsh-readpilot-settings-body{flex:1;min-height:0;display:flex;flex-direction:column;gap:var(--rp-space-5);overflow:auto;padding-right:var(--rp-space-1)}
.dsh-readpilot-settings-group{display:flex;flex-direction:column;gap:var(--rp-space-6)}
.dsh-readpilot-settings-field{display:flex;flex-direction:column;gap:var(--rp-space-3);color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs)}
.dsh-readpilot-settings-field select{height:var(--rp-control-md);min-width:0;padding:0 6px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--rp-text-sm)}
`
