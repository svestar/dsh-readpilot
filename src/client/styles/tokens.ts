/**
 * Design tokens and the shared interaction layer.
 *
 * Values are declared on `:root` because the stylesheet is injected into
 * `document.head` and dialogs render through the host portal, so no plugin
 * container is guaranteed to be an ancestor. Tokens only reference host theme
 * tokens that exist; see `dsh-plugin-host-apis` for the verified list.
 *
 * This sheet is concatenated last so its equal-specificity rules win over the
 * per-domain sheets, which keeps press and focus behaviour uniform.
 */
export const TOKEN_STYLES = `
:root{
--rp-radius-xs:4px;--rp-radius-sm:7px;--rp-radius-md:10px;--rp-radius-lg:14px;--rp-radius-full:999px;
--rp-control-xs:24px;--rp-control-sm:28px;--rp-control-md:32px;
/* 浮动胶囊高 44px、离底 10px；正文底部按这个间距预留，避免遮住最后一行或 PDF 页脚。 */
--rp-reader-bar-clearance:68px;
/* 笔记、记忆、角色面板叠在伴读对话上；自定义背景主题的宿主层背景是半透明的，这里按 DSH 当前主题给固定底色。 */
--rp-sheet-bg:#ffffff;
--rp-text-2xs:10px;--rp-text-xs:11.5px;--rp-text-sm:12.5px;--rp-text-md:13.5px;--rp-text-base:14.5px;--rp-text-lg:16px;--rp-text-xl:18px;--rp-text-2xl:22px;
--rp-space-1:4px;--rp-space-2:6px;--rp-space-3:8px;--rp-space-4:10px;--rp-space-5:12px;--rp-space-6:16px;--rp-space-7:20px;--rp-space-8:24px;
--rp-ease:cubic-bezier(.2,.8,.2,1);--rp-duration:140ms;
--rp-focus-ring:2px solid var(--dsw-alias-brand-primary);
}
@media (prefers-color-scheme: dark){:root{--rp-sheet-bg:#1b1b22}}
body[data-ds-dark-theme]{--rp-sheet-bg:#1b1b22}
body:not([data-ds-dark-theme]){--rp-sheet-bg:#ffffff}
.dsh-readpilot-icon{flex:none;width:1.15em;height:1.15em;display:block;pointer-events:none}
/* Immersive mode: keep only the reading surface; the header returns on hover or focus. */
.dsh-readpilot-panel[data-immersive="true"]>.dsh-readpilot-book{grid-template-columns:minmax(0,1fr)!important}
.dsh-readpilot-panel[data-immersive="true"]>.dsh-readpilot-book>.dsh-readpilot-toc,.dsh-readpilot-panel[data-immersive="true"]>.dsh-readpilot-book>.dsh-readpilot-chat,.dsh-readpilot-panel[data-immersive="true"]>.dsh-readpilot-book>.dsh-readpilot-chat-backdrop{display:none}
.dsh-readpilot-panel[data-immersive="true"]>.dsh-readpilot-header{opacity:0;pointer-events:none;transition:opacity var(--rp-duration) var(--rp-ease)}
.dsh-readpilot-panel[data-immersive="true"]:hover>.dsh-readpilot-header,.dsh-readpilot-panel[data-immersive="true"]:focus-within>.dsh-readpilot-header{opacity:1;pointer-events:auto}
@media (prefers-reduced-motion:reduce){.dsh-readpilot-panel[data-immersive="true"]>.dsh-readpilot-header{transition:none}}
.dsh-readpilot-empty-icon .dsh-readpilot-icon{width:22px;height:22px}
.dsh-readpilot-feedback{position:fixed;right:var(--rp-space-5);bottom:var(--rp-space-5);z-index:1200;display:flex;flex-direction:column;align-items:flex-end;gap:var(--rp-space-2);pointer-events:none}
.dsh-readpilot-feedback-item{display:flex;align-items:center;gap:var(--rp-space-3);max-width:min(420px,calc(100vw - 32px));padding:var(--rp-space-2) var(--rp-space-2) var(--rp-space-2) var(--rp-space-4);border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-md);background:var(--dsw-alias-bg-overlay);box-shadow:0 12px 32px rgba(0,0,0,.22);color:var(--dsw-alias-label-primary);font-size:var(--rp-text-sm);pointer-events:auto;animation:dsh-readpilot-feedback-in var(--rp-duration) var(--rp-ease)}
.dsh-readpilot-feedback-item[data-tone="error"]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,var(--dsw-alias-border-l2))}
.dsh-readpilot-feedback-item[data-tone="success"]{border-left:2px solid var(--dsw-alias-brand-primary)}
.dsh-readpilot-feedback-message{min-width:0;overflow-wrap:anywhere}
.dsh-readpilot-feedback-action{flex:none;height:var(--rp-control-xs);padding:0 var(--rp-space-3);border:0;border-radius:var(--rp-radius-sm);background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-weight:600;cursor:pointer}
.dsh-readpilot-feedback-action:hover{background:var(--dsw-alias-bg-layer-2)}
.dsh-readpilot-feedback-close{flex:none;display:grid;place-items:center;width:var(--rp-control-xs);height:var(--rp-control-xs);padding:0;border:0;border-radius:var(--rp-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}
.dsh-readpilot-feedback-close:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
@keyframes dsh-readpilot-feedback-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.dsh-readpilot-feedback-item{animation:none}}
.dsh-readpilot-skeleton-bar,.dsh-readpilot-skeleton-dot{display:block;border-radius:var(--rp-radius-xs);background:color-mix(in srgb,var(--dsw-alias-label-primary) 10%,transparent)}
.dsh-readpilot-skeleton-bar{height:8px;width:100%}
.dsh-readpilot-skeleton-lines{display:flex;flex-direction:column;gap:var(--rp-space-2)}
.dsh-readpilot-skeleton-page{display:flex;flex-direction:column;gap:var(--rp-space-5);max-width:760px;margin:0 auto;padding:var(--rp-space-8) var(--rp-space-6)}
.dsh-readpilot-skeleton-list{display:flex;flex-direction:column;gap:var(--rp-space-3);padding:var(--rp-space-3)}
.dsh-readpilot-skeleton-row{display:flex;align-items:center;gap:var(--rp-space-3)}
.dsh-readpilot-skeleton-dot{flex:none;width:8px;height:8px;border-radius:var(--rp-radius-full)}
.dsh-readpilot-skeleton-bar,.dsh-readpilot-skeleton-dot{animation:dsh-readpilot-skeleton-pulse 1.4s ease-in-out infinite}
@keyframes dsh-readpilot-skeleton-pulse{0%,100%{opacity:1}50%{opacity:.45}}
@media (prefers-reduced-motion:reduce){.dsh-readpilot-skeleton-bar,.dsh-readpilot-skeleton-dot{animation:none}}
button[class*="dsh-readpilot-"],.dsh-readpilot-selection button,.dsh-readpilot-preset-menu button{transition:background var(--rp-duration) var(--rp-ease),border-color var(--rp-duration) var(--rp-ease),color var(--rp-duration) var(--rp-ease),opacity var(--rp-duration) var(--rp-ease),transform var(--rp-duration) var(--rp-ease)}
button[class*="dsh-readpilot-"]:not(:disabled):active,.dsh-readpilot-selection button:not(:disabled):active,.dsh-readpilot-preset-menu button:not(:disabled):active{transform:scale(.97)}
button[class*="dsh-readpilot-"]:focus-visible,input[class*="dsh-readpilot-"]:focus-visible,textarea[class*="dsh-readpilot-"]:focus-visible,select[class*="dsh-readpilot-"]:focus-visible,.dsh-readpilot-selection button:focus-visible,.dsh-readpilot-preset-menu button:focus-visible{outline:var(--rp-focus-ring);outline-offset:1px}
@media (prefers-reduced-motion:reduce){button[class*="dsh-readpilot-"],.dsh-readpilot-selection button,.dsh-readpilot-preset-menu button{transition:none}button[class*="dsh-readpilot-"]:not(:disabled):active,.dsh-readpilot-selection button:not(:disabled):active,.dsh-readpilot-preset-menu button:not(:disabled):active{transform:none}}
`
