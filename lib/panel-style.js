export const PANEL_CSS = `
.dtg{--text:var(--dsw-alias-label-primary,#e6e9f2);--muted:var(--dsw-alias-label-secondary,#929ab0);--tertiary:var(--dsw-alias-label-tertiary,#6d7589);--line:var(--dsw-alias-border-l2,#2a3142);--surface:var(--dsw-alias-bg-layer-3,#171a23);--input:var(--dsw-alias-bg-layer-1,#0f1117);--hover:var(--dsw-alias-interactive-bg-hover,#252b3b);--accent:var(--dsw-alias-state-business-primary,#4d6bfe);--on-accent:var(--dsw-alias-state-business-on-primary,#fff);--ok:var(--dsw-alias-state-success-primary,#2ecc71);--err:var(--dsw-alias-state-error-primary,#ff5c6c);box-sizing:border-box;height:100%;overflow:auto;display:flex;flex-direction:column;align-items:center;padding:24px clamp(20px,4vw,44px) 48px;color:var(--text);font:inherit;font-size:13px;line-height:20px}
.dtg>*{width:100%;max-width:900px;flex-shrink:0}
.dtg *{box-sizing:border-box}
.dtg h1{margin:0;font-size:20px;font-weight:550;line-height:28px}
.dtg h2{margin:0 0 12px;font-size:14px;font-weight:550;line-height:22px}
.dtg p{margin:4px 0 0;color:var(--muted);font-size:12.5px}
.dtg code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
.dtg-top{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;margin:10px 0 18px}
.dtg-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dtg button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;padding:5px 12px;border:1px solid var(--line);border-radius:7px;background:transparent;color:var(--text);font:inherit;font-size:12.5px;cursor:pointer;white-space:nowrap}
.dtg button:hover:not(:disabled){background:var(--hover)}
.dtg button:disabled{opacity:.45;cursor:default}
.dtg button.primary{background:var(--accent);border-color:transparent;color:var(--on-accent)}
.dtg button.primary:hover:not(:disabled){filter:brightness(.94)}
.dtg button.danger{color:var(--err)}
.dtg button.sm{min-height:27px;padding:3px 9px;font-size:12px}
.dtg-back{border:0!important;padding:0!important;min-height:20px!important;color:var(--tertiary)!important;justify-content:flex-start!important}
.dtg-back:hover{background:transparent!important;color:var(--text)!important}
.dtg-tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);margin-bottom:18px;flex-wrap:wrap}
.dtg-tabs button{border:0;border-bottom:2px solid transparent;border-radius:0;margin-bottom:-1px;color:var(--muted);padding:7px 12px}
.dtg-tabs button.active{color:var(--text);border-bottom-color:var(--accent);font-weight:550}
.dtg-card{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:16px 18px;margin-bottom:16px}
.dtg-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px}
.dtg-field{display:flex;flex-direction:column;gap:5px;min-width:0}
.dtg-field>span{font-size:12px;color:var(--muted);font-weight:500}
.dtg input:not([type=checkbox]),.dtg select,.dtg textarea{width:100%;height:34px;padding:6px 10px;border:1px solid var(--line);border-radius:7px;background:var(--input);color:var(--text);font:inherit;font-size:12.5px;outline:none}
.dtg textarea{height:auto;min-height:92px;padding:8px 10px;resize:vertical;line-height:1.5}
.dtg input:not([type=checkbox]):focus,.dtg select:focus,.dtg textarea:focus{border-color:var(--accent)}
.dtg-edit-box{margin-top:12px;padding:14px;border:1px solid var(--line);border-radius:9px;background:var(--input)}
.dtg-field-full{grid-column:1/-1}
.dtg-toggle{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--text);cursor:pointer}
.dtg-msg{padding:9px 12px;border-radius:8px;border:1px solid var(--line);margin-bottom:14px;font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere}
.dtg-msg.ok{color:var(--ok);border-color:color-mix(in srgb,var(--ok) 30%,transparent);background:color-mix(in srgb,var(--ok) 8%,transparent)}
.dtg-msg.err{color:var(--err);border-color:color-mix(in srgb,var(--err) 30%,transparent);background:color-mix(in srgb,var(--err) 8%,transparent)}
.dtg-conflict{padding:11px 14px;border-radius:9px;border:1px solid color-mix(in srgb,var(--err) 55%,transparent);background:color-mix(in srgb,var(--err) 14%,transparent);color:var(--err);margin-bottom:14px;font-size:12.5px;line-height:1.5;overflow-wrap:anywhere}
.dtg-conflict strong{display:block;font-weight:600;margin-bottom:2px}
.dtg-pill{display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border-radius:999px;font-size:11.5px;background:var(--hover);color:var(--muted)}
.dtg-pill.on{color:var(--ok);background:color-mix(in srgb,var(--ok) 12%,transparent)}
.dtg-pill.err{color:var(--err);background:color-mix(in srgb,var(--err) 12%,transparent)}
.dtg-bot{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:12px 0;border-bottom:1px solid var(--line)}
.dtg-bot:last-child{border-bottom:0;padding-bottom:0}
.dtg-bot-meta{color:var(--tertiary);font-size:12px;margin-top:3px;overflow-wrap:anywhere}
.dtg-empty{padding:22px;text-align:center;color:var(--tertiary);border:1px dashed var(--line);border-radius:8px;font-size:12.5px}
.dtg-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:16px}
.dtg-stat{background:var(--surface);border:1px solid var(--line);border-radius:9px;padding:12px 14px}
.dtg-stat strong{display:block;font-size:14.5px;font-weight:550;overflow-wrap:anywhere}
.dtg-stat span{display:block;font-size:11.5px;color:var(--tertiary);margin-top:2px}
.dtg-logs{margin:0;padding:12px;border:1px solid var(--line);border-radius:8px;background:var(--dsw-alias-markdown-code-block,var(--input));font:12px/18px ui-monospace,SFMono-Regular,Consolas,monospace;max-height:460px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
@media(max-width:720px){.dtg-grid{grid-template-columns:1fr}.dtg-stats{grid-template-columns:1fr}.dtg-bot{flex-direction:column}}
`
