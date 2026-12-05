// Columns view: styles (put into the mount as one <style>; every class starts with "col-"). Colors come from the skin (--view-*).
export const CSS = `
.col-root{position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden;color:var(--view-text);
  font:12px/1.35 var(--font-ui);user-select:none;-webkit-user-select:none;outline:none;
  --col-acc:var(--accent,#7c8cff);--col-mute:color-mix(in srgb,var(--view-sub) 38%,transparent);--col-bar:color-mix(in srgb,var(--view-sub) 24%,transparent)}
.col-bar{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:7px 12px;min-height:26px;background:var(--view-head-bg);
  border-bottom:1px solid var(--view-line)}
.col-title{flex:0 1 auto;max-width:30%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;color:var(--view-title)}
.col-title small{font-weight:400;color:var(--view-sub);margin-left:6px}
.col-search{flex:0 1 210px;min-width:90px;height:24px;box-sizing:border-box;padding:0 8px 0 25px;border-radius:6px;
  border:1px solid var(--view-btn-border);background-color:var(--view-btn-bg);color:var(--view-btn-text);font:inherit;outline:none;
  background-repeat:no-repeat;background-position:8px 50%;background-size:12px 12px}
.col-search::placeholder{color:var(--view-sub);opacity:.8}
.col-search:focus{border-color:var(--col-acc)}
.col-status{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:5px;overflow:hidden;white-space:nowrap;color:var(--view-sub)}
.col-chip{flex:0 1 auto;display:inline-flex;align-items:center;gap:3px;height:20px;max-width:180px;padding:0 2px 0 8px;border-radius:10px;
  box-sizing:border-box;background:color-mix(in srgb,var(--col-acc) 17%,transparent);border:1px solid color-mix(in srgb,var(--col-acc) 50%,transparent);
  color:var(--view-text)}
.col-chip>span{overflow:hidden;text-overflow:ellipsis}
.col-chip>button{flex:0 0 auto;width:16px;height:16px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--view-sub);
  font:13px/16px var(--font-ui);cursor:pointer}
.col-chip>button:hover{background:color-mix(in srgb,var(--view-text) 14%,transparent);color:var(--view-text)}
.col-op{flex:0 0 auto;font-size:11px;color:var(--view-sub)}
.col-res{flex:0 0 auto;color:var(--view-title);font-weight:600}
.col-res i{font-style:normal;font-weight:400;color:var(--view-sub)}
.col-btn{flex:0 0 auto;height:24px;padding:0 9px;border-radius:6px;border:1px solid var(--view-btn-border);background:var(--view-btn-bg);
  color:var(--view-btn-text);font:inherit;cursor:pointer;white-space:nowrap}
.col-btn:hover{border-color:var(--col-acc)}
.col-btn[hidden]{display:none}
.col-btn i{font-style:normal;color:var(--view-sub)}
.col-zero{flex:0 0 auto;padding:6px 12px;border-bottom:1px solid var(--view-line);color:var(--view-text);
  background:color-mix(in srgb,var(--col-acc) 9%,transparent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.col-zero[hidden]{display:none}

.col-strip{position:relative;flex:1 1 auto;min-height:0;display:flex;gap:16px;padding:0 10px;overflow-x:auto;overflow-y:hidden;
  scrollbar-width:thin;scrollbar-color:var(--col-mute) transparent}
.col-links{position:absolute;left:0;top:0;pointer-events:none;overflow:visible;z-index:2}
.col-links path{fill:none;stroke:var(--col-acc);stroke-linecap:round}
.col-ins{position:absolute;top:6px;bottom:6px;width:2px;margin-left:-1px;border-radius:1px;background:var(--col-acc);z-index:3;pointer-events:none}
.col-col{position:relative;display:flex;flex-direction:column;min-height:0;flex:var(--w) 1 0;min-width:var(--min);container-type:inline-size}
.col-col.col-drag{opacity:.55}
.col-slot{display:flex;flex-direction:column;gap:14px;min-height:0;flex:var(--w) 1 0;min-width:var(--min);overflow-x:hidden;overflow-y:auto;
  scrollbar-width:thin;scrollbar-color:var(--col-mute) transparent}
.col-slot>.col-col{flex:0 0 auto;min-width:0}
.col-stk>.col-body{flex:0 0 auto;overflow:hidden}
.col-head{flex:0 0 auto;display:flex;align-items:center;gap:6px;height:32px;padding:0 0 0 7px;border-bottom:1px solid var(--view-line);cursor:grab}
.col-name{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:10.5px;font-weight:600;letter-spacing:.03em;
  text-transform:uppercase;color:var(--view-label)}
.col-hn{margin-left:auto;flex:0 0 auto;font-size:11px;font-variant-numeric:tabular-nums;color:var(--view-sub)}
.col-hn b{color:var(--view-title);font-weight:600}
@container (max-width:150px){.col-ht{display:none}}
.col-mb{flex:0 0 auto;width:17px;height:22px;padding:0;border:0;border-radius:4px;background:transparent;color:var(--view-icon);
  font:15px/22px var(--font-ui);cursor:pointer;opacity:.65}
.col-mb:hover,.col-mb.col-on{opacity:1;background:color-mix(in srgb,var(--view-text) 9%,transparent)}
.col-body{position:relative;flex:1 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto;padding-top:3px;box-sizing:border-box;
  scrollbar-width:thin;scrollbar-color:var(--col-mute) transparent}
.col-spacer{width:1px}
.col-rows{position:absolute;left:0;right:0;top:3px}
.col-nf{position:absolute;left:8px;right:8px;top:10px;color:var(--view-sub);font-style:italic}

.col-row{position:absolute;left:0;right:0;height:24px;box-sizing:border-box;display:flex;align-items:center;gap:6px;padding:0 7px 1px 8px;
  border-radius:4px;white-space:nowrap;cursor:default}
.col-row:hover{background-color:color-mix(in srgb,var(--view-text) 7%,transparent)}
.col-row.col-conn{background-color:color-mix(in srgb,var(--col-acc) var(--sh),transparent)}
.col-row.col-conn:hover{background-color:color-mix(in srgb,var(--col-acc) calc(var(--sh) + 6%),transparent)}
.col-row.col-sel{background-color:color-mix(in srgb,var(--col-acc) 30%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--col-acc) 75%,transparent),inset 3px 0 0 var(--col-acc)}
.col-row.col-dim{opacity:.36}
.col-row.col-dim:hover{opacity:.75}
.col-sw{flex:0 0 auto;width:8px;height:8px;border-radius:2px}
.col-lbl{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--view-text)}
.col-lbl>i{font-style:normal;font-size:11px;color:var(--view-sub);margin-left:3px}
.col-lbl>u{display:inline-block;max-width:58%;overflow:hidden;text-overflow:ellipsis;vertical-align:top;text-decoration:none;color:var(--view-sub)}
.col-status>span:only-child{overflow:hidden;text-overflow:ellipsis}
.col-none .col-lbl{font-style:italic;color:var(--view-sub)}
.col-num{flex:0 0 auto;font-size:11px;font-variant-numeric:tabular-nums;color:var(--view-sub)}
.col-num>b{color:var(--view-title);font-weight:600}
.col-b0,.col-b1{position:absolute;left:8px;bottom:2px;height:2px;border-radius:1px}
.col-b0{background:var(--col-bar)}
.col-b1{background:var(--col-acc)}

.col-row.col-ch{height:42px;flex-direction:column;align-items:stretch;justify-content:center;gap:1px;padding:0 8px 1px 12px}
.col-st{position:absolute;left:4px;top:8px;bottom:8px;width:3px;border-radius:2px}
.col-l1{display:flex;align-items:center;gap:6px;min-width:0}
.col-l1>.col-lbl{flex:0 1 auto;font-weight:600;color:var(--view-title)}
.col-mk{flex:0 0 auto;display:inline-flex;gap:3px}
.col-mk>i{width:7px;height:7px;border-radius:50%}
.col-fl{flex:0 100 auto;margin-left:auto;min-width:24px;overflow:hidden;text-overflow:ellipsis;font:11px var(--font-mono);color:var(--view-sub)}
.col-db{flex:0 0 auto;display:inline-flex;align-items:center;gap:1px;height:5px;width:38px;justify-content:flex-end}
.col-db>i,.col-db>b{height:5px;border-radius:1px}
.col-db>i{background:var(--view-diff-add,#3fcf6e)}
.col-db>b{background:var(--view-diff-del,#f2554f)}
.col-l2{overflow:hidden;text-overflow:ellipsis;font-size:11.5px;color:var(--view-sub)}
.col-row.col-nb{opacity:.85}
.col-row.col-nb::before{content:"";position:absolute;left:0;top:6px;bottom:6px;border-left:2px dotted var(--col-acc)}
.col-row.col-nb .col-l2::before{content:"↔ ";color:var(--col-acc)}

.col-tip{position:absolute;z-index:20;max-width:380px;padding:7px 10px;border-radius:7px;background:var(--view-pop-bg);
  border:1px solid var(--view-btn-border);box-shadow:0 6px 22px rgba(0,0,0,.32);color:var(--view-text);pointer-events:none;font-size:12px;line-height:1.4}
.col-tip[hidden]{display:none}
.col-tip b{color:var(--view-title)}
.col-tip i{font-style:normal;color:var(--view-sub)}
.col-tf{font:11px var(--font-mono);color:var(--view-sub);word-break:break-all}
.col-tw{margin-top:4px}
.col-tm{margin-top:4px;font-size:11px;color:var(--view-sub)}
.col-tm .col-sw{display:inline-block;margin-right:4px;vertical-align:0}

.col-menu{position:absolute;z-index:30;min-width:178px;padding:4px;border-radius:8px;background:var(--view-pop-bg);
  border:1px solid var(--view-btn-border);box-shadow:0 8px 26px rgba(0,0,0,.34)}
.col-menu[hidden]{display:none}
.col-mi{display:flex;align-items:center;gap:8px;width:100%;height:26px;padding:0 10px 0 6px;box-sizing:border-box;border:0;border-radius:5px;
  background:transparent;color:var(--view-text);font:inherit;text-align:left;cursor:pointer;white-space:nowrap}
.col-mi:hover{background:color-mix(in srgb,var(--col-acc) 17%,transparent)}
.col-mi[disabled]{opacity:.38;cursor:default;background:transparent}
.col-ck{width:14px;text-align:center;color:var(--col-acc)}
.col-mh{padding:5px 8px 3px;font-size:10.5px;letter-spacing:.05em;text-transform:uppercase;color:var(--view-sub)}
.col-msep{height:1px;margin:4px 6px;background:var(--view-line)}

.col-empty{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;
  text-align:center;color:var(--view-sub)}
.col-empty[hidden]{display:none}
.col-empty svg{width:120px;height:72px;color:var(--view-sub);opacity:.5}
.col-empty b{font-size:14px;font-weight:600;color:var(--view-title)}
.col-empty span{max-width:360px}
`;
