export const PANEL_STYLES = `.dsh-readpilot-status-pill[data-state="off"]{opacity:.8}
.dsh-readpilot-icon-action{display:grid;place-items:center;width:var(--rp-control-sm);height:var(--rp-control-sm);padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font:inherit;font-size:var(--rp-text-base);cursor:pointer}
.dsh-readpilot-icon-action:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dsh-readpilot-icon-action:disabled{opacity:.45;cursor:default}
.dsh-readpilot-memory-card{display:flex;flex-direction:column;padding:11px;gap:8px}
.dsh-readpilot-memory-card-title{font-size:var(--rp-text-sm);font-weight:600}
.dsh-readpilot-memory-hint{padding:0 2px;font-size:var(--rp-text-xs);line-height:1.6}
.dsh-readpilot-pill:focus-visible,.dsh-readpilot-tool-btn:focus-visible,.dsh-readpilot-segment:focus-visible,.dsh-readpilot-icon-action:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-readpilot-create-card{display:flex;flex-direction:column;gap:8px}
.dsh-readpilot-create-card input{width:100%;box-sizing:border-box;height:32px;padding:0 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--rp-text-md)}
.dsh-readpilot-create-card input:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-readpilot-preview-card{display:flex;flex-direction:column;gap:10px}
.dsh-readpilot-preview-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsh-readpilot-preview-head h4{flex:1;min-width:0;margin:0;font-size:var(--rp-text-base);line-height:1.45;font-weight:650;word-break:break-word}
.dsh-readpilot-preview-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-bottom:9px;border-bottom:1px solid var(--dsw-alias-border-l2)}
.dsh-readpilot-preview-body{max-height:58vh;overflow:auto;padding:2px 1px 4px;font-size:var(--rp-text-md);line-height:1.7}
.dsh-readpilot-preview-body .dsh-readpilot-md{max-width:none;padding-left:0;border-left:0}
.dsh-readpilot-preview-card .dsh-readpilot-history{margin-top:2px}
.dsh-readpilot-preview-card .dsh-readpilot-long-hint{padding-top:0}
.dsh-readpilot-confirm-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px}
.dsh-readpilot-modal{position:relative;width:min(820px,100%);min-height:min(520px,80vh);max-height:min(86vh,860px);display:flex;flex-direction:column;padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-lg);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);box-shadow:0 28px 80px rgba(0,0,0,.34);overflow:hidden;animation:dsh-readpilot-pop-in .16s ease-out}
.dsh-readpilot-modal::before{content:"";position:absolute;inset:0 0 auto;height:3px;background:linear-gradient(90deg,var(--dsw-alias-brand-primary),transparent 72%);opacity:.85;pointer-events:none}
.dsh-readpilot-modal-head{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:18px 20px 14px;border-bottom:1px solid var(--dsw-alias-border-l2);background:linear-gradient(180deg,color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,transparent),transparent)}
.dsh-readpilot-modal-title{min-width:0;display:flex;flex-direction:column;gap:6px}
.dsh-readpilot-modal-title h3{margin:0;font-size:var(--rp-text-xl);line-height:1.4;font-weight:650;letter-spacing:.01em;word-break:break-word}
.dsh-readpilot-modal-meta{display:inline-flex;align-items:center;gap:6px;width:fit-content;padding:2px 7px;border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs);line-height:1.5}
.dsh-readpilot-modal-actions{flex:none;display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:10px 20px;border-bottom:1px solid var(--dsw-alias-border-l2);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 3%,var(--dsw-alias-bg-layer-1))}
.dsh-readpilot-modal-body{flex:1;min-height:0;overflow:auto;padding:18px 20px 24px;font-size:var(--rp-text-md);line-height:1.78;overscroll-behavior:contain;scrollbar-gutter:stable}
.dsh-readpilot-modal-body .dsh-readpilot-md{max-width:none;padding-left:0;border-left:0}
.dsh-readpilot-modal-body .dsh-readpilot-md p:first-child,.dsh-readpilot-modal-body .dsh-readpilot-md h1:first-child,.dsh-readpilot-modal-body .dsh-readpilot-md h2:first-child,.dsh-readpilot-modal-body .dsh-readpilot-md h3:first-child{margin-top:0}
.dsh-readpilot-modal-body .dsh-readpilot-md h1,.dsh-readpilot-modal-body .dsh-readpilot-md h2,.dsh-readpilot-modal-body .dsh-readpilot-md h3{margin:1.25em 0 .55em;line-height:1.45}
.dsh-readpilot-modal-body .dsh-readpilot-md blockquote{margin:1em 0;padding:2px 0 2px 12px;border-left:3px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 55%,var(--dsw-alias-border-l2));color:var(--dsw-alias-label-secondary)}
.dsh-readpilot-modal-body .dsh-readpilot-md code{padding:1px 5px;border-radius:var(--rp-radius-xs);background:var(--dsw-alias-bg-layer-2);font-size:.92em}
.dsh-readpilot-modal-body .dsh-readpilot-md pre{margin:1em 0;padding:12px 14px;border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-layer-2);overflow:auto}
.dsh-readpilot-modal-diff{max-height:none;margin:0;padding:12px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-md);background:var(--dsw-alias-bg-layer-1);font-size:var(--rp-text-sm);line-height:1.65}
.dsh-readpilot-modal .dsh-readpilot-long-hint{padding:10px 20px 14px;border-top:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs)}
.dsh-readpilot-modal .dsh-readpilot-chat-error{margin:12px 20px 0}
.dsh-readpilot-modal .dsh-readpilot-history{margin-top:16px}
.dsh-readpilot-modal-body .dsh-readpilot-history{max-height:none;overflow:visible;padding:0;border:0;background:transparent}
.dsh-readpilot-history-summary{display:flex;align-items:center;gap:8px}
.dsh-readpilot-history .dsh-readpilot-section-head{margin-bottom:10px}
.dsh-readpilot-modal-body .dsh-readpilot-history{margin-top:16px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l2)}
@keyframes dsh-readpilot-pop-in{from{opacity:0;transform:translateY(6px) scale(.985)}to{opacity:1;transform:none}}
@media (max-width:760px){.dsh-readpilot-modal{min-height:min(500px,88vh);max-height:92vh;border-radius:var(--rp-radius-lg)}.dsh-readpilot-modal-head{padding:15px 16px 12px}.dsh-readpilot-modal-actions{padding:10px 16px}.dsh-readpilot-modal-body{padding:15px 16px 18px}.dsh-readpilot-modal .dsh-readpilot-long-hint{padding:10px 16px 12px}}
@media (prefers-reduced-motion:reduce){.dsh-readpilot-modal{animation:none}}
@media (prefers-reduced-motion:reduce){.dsh-readpilot-long-note,.dsh-readpilot-pill,.dsh-readpilot-tool-btn,.dsh-readpilot-segment{transition:none}.dsh-readpilot-long-note:hover{transform:none}}
@media (max-width:1100px){.dsh-readpilot-book{grid-template-columns:230px minmax(0,1fr)!important}.dsh-readpilot-book[data-toc="false"]{grid-template-columns:minmax(0,1fr)!important}.dsh-readpilot-chat{position:absolute;top:0;right:0;bottom:0;width:min(420px,92%);z-index:20;box-shadow:-8px 0 30px rgba(0,0,0,.24)}.dsh-readpilot-chat-resizer{display:none}.dsh-readpilot-chat-backdrop{display:block;position:absolute;inset:0;z-index:19;border:0;padding:0;background:rgba(0,0,0,.18)}}
@media (max-width:760px){.dsh-readpilot-book{grid-template-columns:1fr!important}.dsh-readpilot-toc{position:absolute;top:0;left:0;bottom:0;z-index:18;width:min(260px,82%);border-right:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);box-shadow:8px 0 30px rgba(0,0,0,.24)}.dsh-readpilot-book[data-toc="false"] .dsh-readpilot-toc{display:none}.dsh-readpilot-reader{padding:20px 22px 80px}.dsh-readpilot-reader[data-paged="false"] .dsh-readpilot-reader-inner{padding-left:16px;padding-right:16px}.dsh-readpilot-bar{padding:4px 5px;gap:3px;max-width:calc(100% - 16px)}.dsh-readpilot-bar-group.dsh-readpilot-bar-history,.dsh-readpilot-bar-position{display:none}}.dsh-readpilot-bar-controls{margin-left:auto}.dsh-readpilot-page-frame{padding:18px 16px 64px}.dsh-readpilot-pdf-spread{gap:8px}}
.dsh-readpilot-icon-btn[data-active="true"]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dsh-readpilot-settings-backdrop{position:fixed;inset:0;z-index:80;display:flex;justify-content:flex-end;align-items:flex-start;padding:52px 18px;background:var(--dsw-alias-bg-mask-1,rgba(15,23,42,.18))}
.dsh-readpilot-settings{width:min(360px,100%);max-height:calc(100vh - 104px);overflow:auto;display:flex;flex-direction:column;gap:16px;padding:16px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-md);background:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-primary);box-shadow:0 18px 48px rgba(15,23,42,.22)}
body[data-ds-dark-theme] .dsh-readpilot-settings{background:var(--dsw-alias-bg-layer-2,#2c2c2e)}
.dsh-readpilot-settings-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.dsh-readpilot-settings-head h3{margin:0;font-size:var(--rp-text-base);font-weight:600}
.dsh-readpilot-settings-section{display:flex;flex-direction:column;gap:var(--rp-space-5);padding-top:var(--rp-space-6);border-top:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 55%,transparent)}
.dsh-readpilot-settings-section:first-of-type{padding-top:0;border-top:0}
.dsh-readpilot-settings-label{font-size:var(--rp-text-xs);font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-secondary)}
.dsh-readpilot-settings-hint{margin:0;font-size:var(--rp-text-xs);line-height:1.6;color:var(--dsw-alias-label-secondary)}
.dsh-readpilot-settings-font{display:flex;align-items:center;gap:10px}
.dsh-readpilot-settings-font .dsh-readpilot-secondary{min-width:44px}
.dsh-readpilot-settings-value{min-width:48px;text-align:center;font-size:var(--rp-text-sm);color:var(--dsw-alias-label-secondary)}
.dsh-readpilot-settings-blur{display:flex;align-items:center;gap:8px;font-size:var(--rp-text-xs);color:var(--dsw-alias-label-secondary)}
.dsh-readpilot-settings-blur input{flex:1;min-width:0}
.dsh-readpilot-settings-check{display:flex;align-items:center;gap:8px;font-size:var(--rp-text-sm);color:var(--dsw-alias-label-primary);cursor:pointer}
.dsh-readpilot-settings-check input{flex:none;margin:0;accent-color:var(--dsw-alias-brand-primary)}
/* 抽屉里的主题下拉与其它控件同高；书库与笔记面板沿用各自的小号高度。 */
.dsh-readpilot-settings-drawer .dsh-readpilot-palette-select{height:var(--rp-control-md)}
.dsh-readpilot-chat-head-actions{display:flex;align-items:center;gap:6px;flex:none}
.dsh-readpilot-chat-summary{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 12px;border-bottom:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.dsh-readpilot-chat-summary-settings{flex:none;margin-left:auto;width:var(--rp-control-xs);height:var(--rp-control-xs);font-size:var(--rp-text-md)}
.dsh-readpilot-scope-card{display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-md);background:var(--dsw-alias-bg-base)}
.dsh-readpilot-scope-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.dsh-readpilot-scope-title{font-size:var(--rp-text-sm);font-weight:600}
.dsh-readpilot-settings-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.dsh-readpilot-settings-row-label{font-size:var(--rp-text-xs);color:var(--dsw-alias-label-secondary)}
/* 面板顶部的配置默认折叠：收起时只有「作用范围 + 生效状态」，展开后是本书一行与只读的全局默认；不带边框，只用底边与内容分开。 */
.dsh-readpilot-scope-details{border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 55%,transparent)}
.dsh-readpilot-scope-details>summary{display:flex;align-items:center;gap:var(--rp-space-3);padding:var(--rp-space-3) var(--rp-space-5);cursor:pointer;list-style:none;color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs)}
.dsh-readpilot-scope-details>summary::-webkit-details-marker{display:none}
.dsh-readpilot-scope-details>summary:hover{color:var(--dsw-alias-label-primary)}
.dsh-readpilot-scope-details .dsh-readpilot-scope-title{font-size:inherit;font-weight:500}
.dsh-readpilot-scope-details .dsh-readpilot-scope-lead{display:flex;align-items:center;gap:var(--rp-space-3);min-width:0;margin-right:auto}
.dsh-readpilot-scope-details .dsh-readpilot-scope-chevron{margin-left:var(--rp-space-3);transition:transform 120ms ease}
.dsh-readpilot-scope-details[open] .dsh-readpilot-scope-chevron{transform:rotate(180deg)}
/* 唯一可改的是本书一行：标签用主色加粗，控件紧跟标签，不拉到最右。 */
.dsh-readpilot-scope-rows{padding:0 var(--rp-space-5) var(--rp-space-3)}
.dsh-readpilot-scope-rows .dsh-readpilot-settings-row{justify-content:flex-start;gap:var(--rp-space-5)}
.dsh-readpilot-scope-rows .dsh-readpilot-settings-row-label{color:var(--dsw-alias-label-primary);font-weight:500}
/* 全局默认是次要信息：贴住折叠行右侧的箭头，只在展开时出现，入口指向设置。 */
.dsh-readpilot-scope-details .dsh-readpilot-scope-global{flex:none;display:flex;align-items:center;gap:var(--rp-space-3);white-space:nowrap;font-size:var(--rp-text-2xs);color:var(--dsw-alias-label-tertiary)}
.dsh-readpilot-scope-details:not([open]) .dsh-readpilot-scope-global{display:none}
.dsh-readpilot-scope-global-link{padding:0;border:0;background:none;color:var(--dsw-alias-label-secondary);font:inherit;font-size:inherit;cursor:pointer}
.dsh-readpilot-scope-global-link:hover{color:var(--dsw-alias-brand-primary);text-decoration:underline}
.dsh-readpilot-privacy-list{display:flex;flex-direction:column;gap:var(--rp-space-6)}
/* 隐私能力卡片：标题行右侧是状态，重点操作紧跟说明，配置与缓存收进卡片内的次级区块。 */
.dsh-readpilot-privacy-card{display:flex;flex-direction:column;gap:var(--rp-space-3);padding:var(--rp-space-4);border:1px solid var(--dsw-alias-border-l3);border-radius:var(--rp-radius-md);background:var(--dsw-alias-bg-base)}
.dsh-readpilot-privacy-head{display:flex;align-items:center;justify-content:space-between;gap:var(--rp-space-3)}
.dsh-readpilot-privacy-head strong{font-size:var(--rp-text-md);font-weight:600;color:var(--dsw-alias-label-primary)}
/* 浅色主题下各层背景都是白色，状态与次级区块改用色调和描边区分。 */
.dsh-readpilot-privacy-status{flex:none;padding:2px 8px;border-radius:var(--rp-radius-full);background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs);line-height:1.5;white-space:nowrap}
.dsh-readpilot-privacy-status[data-state="on"]{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent);color:var(--dsw-alias-brand-primary);font-weight:600}
.dsh-readpilot-privacy-sub{display:flex;flex-direction:column;gap:var(--rp-space-3);padding-left:var(--rp-space-3);border-left:2px solid var(--dsw-alias-border-l3)}
.dsh-readpilot-privacy-details>summary{cursor:pointer;font-size:var(--rp-text-xs);font-weight:600;color:var(--dsw-alias-label-secondary)}
.dsh-readpilot-privacy-foot{display:flex;align-items:center;justify-content:space-between;gap:var(--rp-space-3);flex-wrap:wrap;padding-top:var(--rp-space-3);border-top:1px solid color-mix(in srgb,var(--dsw-alias-border-l2) 55%,transparent)}
.dsh-readpilot-scope-foot{display:flex;align-items:center;justify-content:space-between;gap:8px}
.dsh-readpilot-scope-foot .dsh-readpilot-settings-hint{flex:1;min-width:0}

.dsh-readpilot-sidebar-reader-root{display:flex;flex-direction:column;height:100%;min-height:0;background:var(--reader-bg,var(--dsw-alias-bg-base));color:var(--reader-fg,var(--dsw-alias-label-primary))}
.dsh-readpilot-sidebar-reader-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-bottom:1px solid var(--reader-border,var(--dsw-alias-border-l2))}
.dsh-readpilot-sidebar-reader-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--rp-text-sm);font-weight:600}
.dsh-readpilot-sidebar-reader-actions{display:flex;align-items:center;gap:6px;min-width:0}
.dsh-readpilot-sidebar-toc-toggle{flex:none;height:var(--rp-control-xs);padding:0 8px;white-space:nowrap;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:var(--rp-text-sm);cursor:pointer}
.dsh-readpilot-sidebar-toc-toggle:hover,.dsh-readpilot-sidebar-toc-toggle[aria-expanded="true"]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dsh-readpilot-sidebar-reader-body{position:relative;flex:1;min-height:0;display:flex;overflow:hidden;padding:0 4px}
.dsh-readpilot-sidebar-toc-layer{position:absolute;inset:0;z-index:6;display:flex;min-height:0}
.dsh-readpilot-sidebar-toc-backdrop{position:absolute;inset:0;padding:0;border:0;background:var(--dsw-alias-bg-mask-1,rgba(15,23,42,.22))}
.dsh-readpilot-sidebar-toc-panel{position:relative;z-index:1;display:flex;flex-direction:column;width:min(280px,88%);min-height:0;border-right:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);box-shadow:8px 0 24px rgba(15,23,42,.2)}
.dsh-readpilot-sidebar-toc-panel .dsh-readpilot-toc{display:flex;flex-direction:column;flex:1;width:100%;min-height:0;border-right:0}
.dsh-readpilot-sidebar-toc-panel .dsh-readpilot-toc-list{flex:1;min-height:0;overflow:auto;padding-bottom:40px}
.dsh-readpilot-sidebar-reader{padding:4px 8px;height:100%;overflow:hidden}
.dsh-readpilot-sidebar-reader .dsh-readpilot-page-frame{padding:8px 4px;height:100%;width:auto;max-width:100%;aspect-ratio:210/297;align-self:center;margin:0 auto}
.dsh-readpilot-sidebar-state{display:flex;flex-direction:column;justify-content:center;align-items:center;gap:6px;height:100%;padding:20px;text-align:center;color:var(--dsw-alias-label-secondary)}
.dsh-readpilot-sidebar-empty-title{font-size:var(--rp-text-md);color:var(--dsw-alias-label-primary)}
.dsh-readpilot-sidebar-empty-hint{font-size:var(--rp-text-xs);line-height:1.5}
.dsh-readpilot-tool-card{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-layer-1);font-size:var(--rp-text-sm);line-height:1.5}
.dsh-readpilot-tool-card-title{font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh-readpilot-tool-card-pending{color:var(--dsw-alias-label-secondary)}
.dsh-readpilot-tool-card-list{display:flex;flex-direction:column;gap:4px}
.dsh-readpilot-tool-card-row{display:flex;justify-content:space-between;gap:10px;min-width:0}
.dsh-readpilot-tool-card-match{display:flex;align-items:flex-start;gap:8px;min-width:0}
.dsh-readpilot-tool-card-main{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
.dsh-readpilot-tool-card-snippet{color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs);line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.dsh-readpilot-tool-card-open{flex:none;padding:2px 7px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font:inherit;font-size:var(--rp-text-xs);cursor:pointer}
.dsh-readpilot-tool-card-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary)}
.dsh-readpilot-tool-card-meta{flex:none;color:var(--dsw-alias-label-tertiary);white-space:nowrap}
.dsh-readpilot-tool-card-more{color:var(--dsw-alias-label-tertiary)}
.dsh-readpilot-tool-card-raw{max-height:200px;margin:0;padding:8px 10px;overflow:auto;white-space:pre-wrap;font-size:var(--rp-text-xs);line-height:1.5}
/* 动作回执卡：默认只占一行摘要，参数与完整结果留在展开区。 */
.dsh-readpilot-tool-receipt{padding:6px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-layer-1);font-size:var(--rp-text-sm);line-height:1.5}
.dsh-readpilot-tool-receipt>summary{cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-readpilot-tool-receipt-name{margin-right:var(--rp-space-2);font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh-readpilot-tool-receipt-result{color:var(--dsw-alias-label-secondary)}
.dsh-readpilot-tool-receipt .dsh-readpilot-tool-card-raw{margin-top:var(--rp-space-2)}
.dsh-readpilot-book-card{content-visibility:auto;contain-intrinsic-size:auto 220px}
.dsh-readpilot-toc-item{content-visibility:auto;contain-intrinsic-size:auto 34px}
.dsh-readpilot-note{content-visibility:auto;contain-intrinsic-size:auto 80px}
.dsh-readpilot-mark-list-virtual{flex:1;min-height:0;overflow:auto;padding-bottom:24px}
.dsh-readpilot-mark-list-virtual-inner{position:relative;width:100%}
.dsh-readpilot-mark-list-virtual-row{position:absolute;top:0;left:0;width:100%}
.dsh-readpilot-mark-section-head{padding-top:8px}
.dsh-readpilot-search-result{content-visibility:auto;contain-intrinsic-size:auto 64px}`
