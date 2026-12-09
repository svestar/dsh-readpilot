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
--rp-text-2xs:10px;--rp-text-xs:11.5px;--rp-text-sm:12.5px;--rp-text-md:13.5px;--rp-text-base:14.5px;--rp-text-lg:16px;--rp-text-xl:18px;--rp-text-2xl:22px;
--rp-space-1:4px;--rp-space-2:6px;--rp-space-3:8px;--rp-space-4:10px;--rp-space-5:12px;--rp-space-6:16px;--rp-space-7:20px;--rp-space-8:24px;
--rp-ease:cubic-bezier(.2,.8,.2,1);--rp-duration:140ms;
--rp-focus-ring:2px solid var(--dsw-alias-brand-primary);
}
.dsh-readpilot-icon{flex:none;width:1.15em;height:1.15em;display:block;pointer-events:none}
.dsh-readpilot-empty-icon .dsh-readpilot-icon{width:22px;height:22px}
button[class*="dsh-readpilot-"],.dsh-readpilot-selection button,.dsh-readpilot-preset-menu button{transition:background var(--rp-duration) var(--rp-ease),border-color var(--rp-duration) var(--rp-ease),color var(--rp-duration) var(--rp-ease),opacity var(--rp-duration) var(--rp-ease),transform var(--rp-duration) var(--rp-ease)}
button[class*="dsh-readpilot-"]:not(:disabled):active,.dsh-readpilot-selection button:not(:disabled):active,.dsh-readpilot-preset-menu button:not(:disabled):active{transform:scale(.97)}
button[class*="dsh-readpilot-"]:focus-visible,input[class*="dsh-readpilot-"]:focus-visible,textarea[class*="dsh-readpilot-"]:focus-visible,select[class*="dsh-readpilot-"]:focus-visible,.dsh-readpilot-selection button:focus-visible,.dsh-readpilot-preset-menu button:focus-visible{outline:var(--rp-focus-ring);outline-offset:1px}
@media (prefers-reduced-motion:reduce){button[class*="dsh-readpilot-"],.dsh-readpilot-selection button,.dsh-readpilot-preset-menu button{transition:none}button[class*="dsh-readpilot-"]:not(:disabled):active,.dsh-readpilot-selection button:not(:disabled):active,.dsh-readpilot-preset-menu button:not(:disabled):active{transform:none}}
`
