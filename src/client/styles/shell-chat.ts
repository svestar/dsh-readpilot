export const SHELL_CHAT_STYLES = `
.dsh-readpilot-chat{position:relative;min-height:0;display:flex;flex-direction:column;border-left:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.dsh-readpilot-chat-resizer{position:absolute;left:-3px;top:0;bottom:0;width:6px;z-index:3;cursor:col-resize;background:transparent;border:0;padding:0}
.dsh-readpilot-chat-resizer:hover,.dsh-readpilot-chat-resizer:focus-visible{background:var(--dsw-alias-brand-primary);outline:none}
.dsh-readpilot-chat-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l2)}
.dsh-readpilot-chat-close{height:var(--rp-control-xs);padding:0 8px;border:0;border-radius:var(--rp-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:var(--rp-text-sm);cursor:pointer}
.dsh-readpilot-chat-close:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dsh-readpilot-chat-body{flex:1;min-height:0;overflow:auto;padding:12px 12px 4px}
.dsh-readpilot-page-jump{display:inline;margin:0;padding:0;border:0;background:none;color:var(--dsw-alias-brand-primary);font:inherit;line-height:inherit;cursor:pointer;text-decoration:underline dotted;text-underline-offset:2px}
.dsh-readpilot-page-jump:hover{text-decoration-style:solid}
.dsh-readpilot-native-chat{flex:1;min-height:0;min-width:0;display:flex;flex-direction:column;overflow:hidden}
.dsh-readpilot-native-chat>[data-conversation-content]{flex:1;min-height:0;min-width:0}
.dsh-readpilot-chat-fallback{flex:1;min-height:0;display:flex;flex-direction:column}
.dsh-readpilot-chat-empty{padding:18px 6px;color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-sm);line-height:1.7}
.dsh-readpilot-chat-more{display:block;width:100%;margin-bottom:10px;padding:5px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:var(--rp-text-sm);cursor:pointer}
.dsh-readpilot-chat-more:hover{background:var(--dsw-alias-bg-layer-2)}
.dsh-readpilot-msg{display:flex;flex-direction:column;gap:5px;margin-bottom:14px;max-width:100%}
.dsh-readpilot-msg[data-role="user"]{align-items:flex-end;margin-left:28px}
.dsh-readpilot-msg[data-role="assistant"]{align-items:flex-start;margin-right:28px}
.dsh-readpilot-msg-role{display:inline-flex;align-items:center;gap:5px;padding:1px 7px;border-radius:var(--rp-radius-full);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-2xs);line-height:1.6}
.dsh-readpilot-msg[data-role="user"] .dsh-readpilot-msg-role{color:var(--dsw-alias-brand-primary)}
.dsh-readpilot-msg[data-role="assistant"] .dsh-readpilot-msg-role::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-brand-primary)}
.dsh-readpilot-msg-text{max-width:92%;white-space:pre-wrap;word-break:break-word;line-height:1.7;font-size:var(--rp-text-md)}
.dsh-readpilot-msg[data-role="user"] .dsh-readpilot-msg-text{padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-md);border-top-right-radius:var(--rp-radius-xs);background:var(--dsw-alias-bg-layer-2)}
.dsh-readpilot-msg[data-role="assistant"] .dsh-readpilot-md{max-width:92%;padding:2px 0 2px 10px;border-left:2px solid var(--dsw-alias-brand-primary)}
.dsh-readpilot-md{max-width:92%;min-width:0;font-size:var(--rp-text-md);line-height:1.7;word-break:break-word;color:var(--dsw-alias-label-primary)}
.dsh-readpilot-dsh-markdown{min-width:0;max-width:100%;font-size:var(--rp-text-md);line-height:1.7;color:var(--dsw-alias-label-primary)}
.dsh-readpilot-md p{margin:0 0 .7em;white-space:pre-wrap}
.dsh-readpilot-md p:last-child{margin-bottom:0}
.dsh-readpilot-md h1,.dsh-readpilot-md h2,.dsh-readpilot-md h3,.dsh-readpilot-md h4,.dsh-readpilot-md h5,.dsh-readpilot-md h6{margin:.9em 0 .35em;line-height:1.4;font-weight:650}.dsh-readpilot-md h1{font-size:1.35em}.dsh-readpilot-md h2{font-size:1.22em}.dsh-readpilot-md .dsh-readpilot-task{align-items:center}.dsh-readpilot-md .dsh-readpilot-task input{flex:none;margin:0}
.dsh-readpilot-md h3:first-child,.dsh-readpilot-md h4:first-child,.dsh-readpilot-md h5:first-child,.dsh-readpilot-md h6:first-child{margin-top:0}
.dsh-readpilot-md h3{font-size:1.2em}
.dsh-readpilot-md h4{font-size:1.1em}
.dsh-readpilot-md h5,.dsh-readpilot-md h6{font-size:1em}
.dsh-readpilot-md pre{margin:.6em 0;padding:10px 12px;border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-layer-2);overflow:auto;font-size:var(--rp-text-sm);line-height:1.6}
.dsh-readpilot-md code{padding:1px 4px;border-radius:var(--rp-radius-xs);background:var(--dsw-alias-bg-layer-2);font-size:.92em}
.dsh-readpilot-md pre code{padding:0;background:transparent}
.dsh-readpilot-md blockquote{margin:.6em 0;padding:2px 0 2px 10px;border-left:2px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);white-space:pre-wrap}
.dsh-readpilot-md a{color:var(--dsw-alias-brand-primary);text-decoration:underline;text-underline-offset:2px}
.dsh-readpilot-table{width:100%;border-collapse:collapse;margin:0 0 14px;font-size:.92em;line-height:1.5;table-layout:auto}
.dsh-readpilot-figure{margin:0 0 14px;text-align:center;break-inside:avoid}
.dsh-readpilot-figure img{display:block;max-width:100%;height:auto;margin:0 auto;border-radius:var(--rp-radius-sm)}
.dsh-readpilot-figure figcaption{margin-top:4px;font-size:.82em;line-height:1.4;color:var(--reader-muted,var(--dsw-alias-label-secondary))}
.dsh-readpilot-table th,.dsh-readpilot-table td{border:1px solid var(--reader-border);padding:5px 8px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
.dsh-readpilot-table th{background:color-mix(in srgb,var(--reader-fg) 6%,transparent);font-weight:600}
.dsh-readpilot-md-hr{border:0;border-top:1px solid var(--dsw-alias-border-l2);margin:12px 0}
.dsh-readpilot-md .dsh-readpilot-li{margin:0 0 .45em}
.dsh-readpilot-chat-thinking{color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-sm);padding:2px 0 10px}
.dsh-readpilot-chat-error{margin:0 12px 8px;padding:7px 9px;border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-error-primary);font-size:var(--rp-text-sm);line-height:1.55}
.dsh-readpilot-draft-head{display:flex;align-items:center;gap:6px;min-width:0}
.dsh-readpilot-diff{max-height:220px;overflow:auto;margin:0;padding:6px 8px;border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:var(--rp-text-xs);line-height:1.55;white-space:pre-wrap;word-break:break-word}
.dsh-readpilot-diff-line{padding:0 3px;border-radius:var(--rp-radius-xs)}
.dsh-readpilot-diff-add{color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 12%,transparent)}
.dsh-readpilot-diff-del{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}
.dsh-readpilot-diff-same{color:var(--dsw-alias-label-secondary)}
.dsh-readpilot-memory-card-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
.dsh-readpilot-memory-card textarea{display:block;width:100%;box-sizing:border-box;min-height:88px;max-height:220px;padding:8px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--rp-text-sm);line-height:1.6;resize:vertical}
.dsh-readpilot-memory-card textarea:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-readpilot-memory-history{font-size:var(--rp-text-xs)}
.dsh-readpilot-memory-history summary{cursor:pointer;color:var(--dsw-alias-label-secondary)}
.dsh-readpilot-memory-history-entry{margin-top:6px;padding-top:6px;border-top:1px solid var(--dsw-alias-border-l2)}
.dsh-readpilot-memory-history-text{margin:6px 0 0;padding:7px 8px;border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--rp-text-xs);line-height:1.6;white-space:pre-wrap;word-break:break-word;max-height:180px;overflow:auto}
.dsh-readpilot-history{display:flex;flex-direction:column;gap:5px;max-height:240px;overflow:auto;padding:7px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-layer-1)}
.dsh-readpilot-history-row{display:flex;align-items:center;gap:7px;padding:2px 0;border-bottom:1px solid var(--dsw-alias-border-l2)}
.dsh-readpilot-history-row:last-child{border-bottom:0}
.dsh-readpilot-long-list[data-virtual="true"]{flex:1;min-height:0;display:flex;flex-direction:column}
.dsh-readpilot-long-list-virtual{flex:1;min-height:0;overflow:auto;padding-right:2px}
.dsh-readpilot-long-list-virtual-inner{position:relative;width:100%}
.dsh-readpilot-long-list-virtual-row{position:absolute;top:0;left:0;width:100%}
.dsh-readpilot-long-kind{flex:none;padding:1px 6px;border-radius:var(--rp-radius-full);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-2xs);line-height:1.6}
.dsh-readpilot-long-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--rp-text-md)}
.dsh-readpilot-long-meta{flex:none;color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-2xs)}
.dsh-readpilot-long-hint{padding-top:4px;color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs);line-height:1.6}
.dsh-readpilot-long-editor{display:flex;flex-direction:column;gap:7px}
.dsh-readpilot-long-editor-head{display:flex;align-items:center;gap:6px}
.dsh-readpilot-long-editor-head input{flex:1;min-width:0;height:30px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--rp-text-md)}
.dsh-readpilot-long-editor textarea{display:block;width:100%;box-sizing:border-box;min-height:180px;max-height:46vh;padding:8px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--rp-text-md);line-height:1.6;resize:vertical}
.dsh-readpilot-long-editor-head input:focus,.dsh-readpilot-long-editor textarea:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-readpilot-long-editor-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dsh-readpilot-long-conflict{display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-error-primary);font-size:var(--rp-text-sm);line-height:1.5}
.dsh-readpilot-long-preview summary{cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs);line-height:1.8}
.dsh-readpilot-long-preview .dsh-readpilot-md{max-width:none;margin-top:6px;padding-left:0;border-left:0}
.dsh-readpilot-note{display:flex;align-items:flex-start;gap:8px;padding:10px 0;border-bottom:1px solid var(--dsw-alias-border-l2)}
.dsh-readpilot-note:last-child{border-bottom:0}
.dsh-readpilot-note-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;padding:0;border:0;background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}
.dsh-readpilot-note-main:hover .dsh-readpilot-note-body{color:var(--dsw-alias-brand-primary)}
.dsh-readpilot-note-chapter{color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs);line-height:1.5}
.dsh-readpilot-note-quote{padding-left:8px;border-left:2px solid var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-sm);line-height:1.55;white-space:pre-wrap;word-break:break-word}
.dsh-readpilot-note-body{color:var(--dsw-alias-label-primary);font-size:var(--rp-text-md);line-height:1.65;white-space:pre-wrap;word-break:break-word}
.dsh-readpilot-note-delete{flex:none;height:var(--rp-control-xs);padding:0 7px;border:0;border-radius:var(--rp-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:var(--rp-text-xs);cursor:pointer}
.dsh-readpilot-note-jump{flex:none;height:var(--rp-control-xs);padding:0 7px;border:0;border-radius:var(--rp-radius-sm);background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-size:var(--rp-text-xs);cursor:pointer}
.dsh-readpilot-note-jump:hover{background:var(--dsw-alias-bg-layer-2)}
.dsh-readpilot-note-delete:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-error-primary)}
.dsh-readpilot-note-delete:disabled{opacity:.45;cursor:default}
.dsh-readpilot-chat-favorite{display:inline-flex;align-items:center;height:var(--rp-control-xs);padding:0 7px;border:0;border-radius:var(--rp-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:var(--rp-text-xs);cursor:pointer}
.dsh-readpilot-chat-favorite:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-readpilot-chat-favorite[data-state="saved"]{color:var(--dsw-alias-brand-primary)}
.dsh-readpilot-chat-favorite[data-state="error"]{color:var(--dsw-alias-state-error-primary)}
.dsh-readpilot-chat-favorite:disabled{opacity:.55;cursor:default}
.dsh-readpilot-chat-compose{flex:none;padding:10px 12px 12px;border-top:1px solid var(--dsw-alias-border-l2)}
.dsh-readpilot-chat-compose textarea{display:block;width:100%;box-sizing:border-box;min-height:58px;max-height:140px;padding:8px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--rp-text-md);line-height:1.55;resize:vertical}
.dsh-readpilot-chat-compose textarea:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-readpilot-chat-compose-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px}
.dsh-readpilot-chat-hint{color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs)}
.dsh-readpilot-chat-send{height:var(--rp-control-sm);padding:0 12px;border:0;border-radius:var(--rp-radius-sm);font:inherit;font-size:var(--rp-text-sm);font-weight:600;cursor:pointer}
.dsh-readpilot-chat-send:disabled{opacity:.5;cursor:default}
.dsh-readpilot-chat-backdrop{display:none}
.dsh-readpilot-search-host{display:contents}
.dsh-readpilot-search-more{margin-top:8px}
.dsh-readpilot-search-all{width:min(720px,100%);max-height:min(84vh,720px);display:flex;flex-direction:column;gap:12px;padding:18px 20px;box-sizing:border-box}
.dsh-readpilot-search-all-summary{color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs)}
.dsh-readpilot-search-all-list{min-height:0;overflow:auto;max-height:52vh;padding-right:4px}
.dsh-readpilot-search-all-footer{display:flex;justify-content:flex-end;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l2)}
.dsh-readpilot-search-all-body{display:flex;flex-direction:column;gap:8px;min-height:0}
.dsh-readpilot-search{position:fixed;left:50%;top:8vh;transform:translateX(-50%);z-index:90;box-sizing:border-box;width:min(680px,calc(100vw - 32px));max-height:min(60vh,560px);overflow:auto;padding:12px 14px;border:1px solid var(--dsw-alias-border-l3);border-radius:var(--rp-radius-md);background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-base));box-shadow:0 18px 48px rgba(0,0,0,.22);color:var(--dsw-alias-label-primary)}
.dsh-readpilot-search-bar{display:flex;align-items:center;gap:8px}
.dsh-readpilot-search-bar input{flex:1;min-width:0;height:32px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:var(--rp-text-md)}
.dsh-readpilot-search-bar input:focus{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-readpilot-search-list{display:flex;flex-direction:column;gap:2px;margin-top:8px}
.dsh-readpilot-search-targets{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.dsh-readpilot-search-target{padding:3px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-full);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:var(--rp-text-xs);cursor:pointer}
.dsh-readpilot-search-assist{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px;font-size:var(--rp-text-xs);color:var(--dsw-alias-label-secondary);cursor:pointer}
.dsh-readpilot-search-assist input{flex:none;margin:0;accent-color:var(--dsw-alias-brand-primary)}
.dsh-readpilot-search-assist-hint{opacity:.75}
.dsh-readpilot-search-target[aria-pressed="true"]{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-inverted,#fff)}
.dsh-readpilot-search-target:disabled{opacity:.5;cursor:not-allowed}
.dsh-readpilot-search-groups{display:flex;flex-direction:column;gap:10px;margin-top:8px}
.dsh-readpilot-search-section-title{padding:0 2px 4px;color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs);font-weight:600}
.dsh-readpilot-search-result-static{cursor:default}
.dsh-readpilot-search-result-static:hover{background:transparent}
.dsh-readpilot-search-result{display:flex;flex-direction:column;gap:3px;width:100%;padding:8px 10px;border:0;border-radius:var(--rp-radius-sm);background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}
.dsh-readpilot-search-result:hover{background:var(--dsw-alias-bg-layer-2)}
.dsh-readpilot-search-chapter{color:var(--dsw-alias-label-primary);font-size:var(--rp-text-sm);font-weight:600}
.dsh-readpilot-search-snippet{color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-sm);line-height:1.6;white-space:pre-wrap;word-break:break-word}
.dsh-readpilot-search-hint{padding:10px 2px 2px;color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-sm);line-height:1.6}
.dsh-readpilot-session-bar{flex:none;display:flex;align-items:center;gap:6px;padding:7px 12px;border-bottom:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1)}
.dsh-readpilot-session-current{flex:1;min-width:0;display:flex;align-items:center;gap:6px;padding:4px 7px;border:1px solid transparent;border-radius:var(--rp-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:var(--rp-text-sm);text-align:left;cursor:pointer}
.dsh-readpilot-session-current:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dsh-readpilot-session-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-weight:600}
.dsh-readpilot-session-caret{flex:none;color:var(--dsw-alias-label-tertiary);font-size:var(--rp-text-2xs)}
.dsh-readpilot-session-new{flex:none;height:var(--rp-control-sm);padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-secondary);font:inherit;font-size:var(--rp-text-sm);cursor:pointer}
.dsh-readpilot-session-new:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l3)}
.dsh-readpilot-session-new:disabled,.dsh-readpilot-session-current:disabled{opacity:.55;cursor:default}
.dsh-readpilot-session-picker{display:flex;flex-direction:column;gap:8px;padding:2px 0 4px}
.dsh-readpilot-session-create{height:var(--rp-control-md);padding:0 12px;border:1px solid var(--dsw-alias-brand-primary);border-radius:var(--rp-radius-sm);background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-size:var(--rp-text-sm);font-weight:600;cursor:pointer}
.dsh-readpilot-session-create:hover{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,transparent)}
.dsh-readpilot-session-list{display:flex;flex-direction:column;gap:2px;max-height:min(52vh,420px);overflow:auto}
.dsh-readpilot-session-row{display:flex;align-items:center;gap:8px;width:100%;padding:8px 9px;border:1px solid transparent;border-radius:var(--rp-radius-sm);background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}
.dsh-readpilot-session-row:hover{background:var(--dsw-alias-bg-layer-2)}
.dsh-readpilot-session-row[data-active="true"]{border-color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,transparent)}
.dsh-readpilot-session-row:disabled{opacity:.6;cursor:default}
.dsh-readpilot-session-row-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.dsh-readpilot-session-row-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-size:var(--rp-text-sm)}
.dsh-readpilot-session-row-meta{color:var(--dsw-alias-label-tertiary);font-size:var(--rp-text-xs)}
.dsh-readpilot-session-badge{flex:0 1 auto;min-width:0;max-width:42%;overflow:hidden;text-overflow:ellipsis;padding:1px 6px;border-radius:var(--rp-radius-full);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-2xs);white-space:nowrap}
.dsh-readpilot-session-confirm{display:flex;flex-direction:column;gap:8px;padding:9px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-base)}
.dsh-readpilot-session-confirm-text{color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-sm);line-height:1.6}
.dsh-readpilot-session-confirm-actions{display:flex;align-items:center;gap:8px}
.dsh-readpilot-translation-notice{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:8px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs);line-height:1.5}
.dsh-readpilot-translation-notice>span{min-width:0}
.dsh-readpilot-translation-text{color:var(--dsw-alias-label-primary);font-size:var(--rp-text-md);line-height:1.7;white-space:pre-wrap;word-break:break-word}
.dsh-readpilot-translation-loading{color:var(--dsw-alias-label-tertiary);font-size:var(--rp-text-sm)}
.dsh-readpilot-translation-card{position:fixed;z-index:70;display:flex;flex-direction:column;gap:8px;max-height:min(52vh,420px);overflow:auto;padding:10px 12px;border:1px solid var(--dsw-alias-border-l3);border-radius:var(--rp-radius-md);background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-base));box-shadow:0 12px 32px rgba(0,0,0,.28);color:var(--dsw-alias-label-primary)}
.dsh-readpilot-translation-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:var(--rp-text-sm);font-weight:600}
.dsh-readpilot-translation-source{color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs);line-height:1.55;white-space:pre-wrap;word-break:break-word;border-left:2px solid var(--dsw-alias-border-l2);padding-left:7px}
.dsh-readpilot-translation-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--dsw-alias-label-tertiary);font-size:var(--rp-text-2xs)}
.dsh-readpilot-chat-close:focus-visible,.dsh-readpilot-chat-send:focus-visible,.dsh-readpilot-chat-more:focus-visible,.dsh-readpilot-chat-favorite:focus-visible,.dsh-readpilot-session-current:focus-visible,.dsh-readpilot-session-new:focus-visible,.dsh-readpilot-session-row:focus-visible,.dsh-readpilot-note-jump:focus-visible,.dsh-readpilot-note-delete:focus-visible,.dsh-readpilot-search-target:focus-visible,.dsh-readpilot-translation-toggle:focus-visible,.dsh-readpilot-translation-more:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-readpilot-search-nav{flex:none;display:flex;align-items:center;gap:2px}
.dsh-readpilot-search-count{min-width:48px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-xs);font-variant-numeric:tabular-nums}
.dsh-readpilot-chat-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-size:var(--rp-text-md);font-weight:600}
.dsh-readpilot-chat-main{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}
.dsh-readpilot-chat-sheet{position:absolute;inset:0;z-index:2;display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1)}
.dsh-readpilot-chat-sheet-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l2)}
.dsh-readpilot-chat-sheet-body{flex:1;min-height:0;display:flex;flex-direction:column}
.dsh-readpilot-context-capsule{display:inline-flex;align-items:center;gap:2px}
.dsh-readpilot-chat-summary-chip{cursor:pointer}
.dsh-readpilot-chat-summary-chip:hover:not(:disabled){border-color:var(--dsw-alias-border-l3);color:var(--dsw-alias-label-primary)}
.dsh-readpilot-chat-summary-chip[data-state="on"]{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,var(--dsw-alias-border-l2));color:var(--dsw-alias-label-primary)}
.dsh-readpilot-chat-summary-chip:disabled{cursor:default}
.dsh-readpilot-context-open{display:grid;place-items:center;width:var(--rp-control-xs);height:var(--rp-control-xs);padding:0;border:0;border-radius:var(--rp-radius-full);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;cursor:pointer}
.dsh-readpilot-context-open:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dsh-readpilot-chat-quote{display:flex;align-items:flex-start;gap:8px;margin-bottom:8px;padding:7px 9px;border:1px solid var(--dsw-alias-border-l2);border-left:2px solid var(--dsw-alias-brand-primary);border-radius:var(--rp-radius-sm);background:var(--dsw-alias-bg-layer-2)}
.dsh-readpilot-chat-quote-label{flex:none;color:var(--dsw-alias-label-secondary);font-size:var(--rp-text-2xs);line-height:1.9}
.dsh-readpilot-chat-quote-text{flex:1;min-width:0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;color:var(--dsw-alias-label-primary);font-size:var(--rp-text-sm);line-height:1.6;white-space:pre-wrap;word-break:break-word}
.dsh-readpilot-chat-quote-remove{flex:none;width:var(--rp-control-xs);height:var(--rp-control-xs)}
`
