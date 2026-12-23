// The look of an explanation: its own colours, dark or light as the board is. --c is the colour of one thing or party.
/** Of every page: the colours, the title, the lines at the bottom. */
export const BASE = `
.root{
  --bg:#10141d; --pn:#171d29; --ln:#2b3446; --tx:#e6eaf4; --dim:#98a3ba; --mute:#6c768c; --ok:#46c98b; --no:#f06a6a; --wa:#e5b445; --mix:#fff; box-sizing:border-box;
  background:var(--bg); color:var(--tx); font:400 15px/1.38 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif; -webkit-font-smoothing:antialiased
}
.light{--bg:#fbfaf7;--pn:#f1efe9;--ln:#d9d5ca;--tx:#23262e;--dim:#5d6472;--mute:#858b97;--ok:#1f9a60;--no:#cf3f3f;--wa:#a87608;--mix:#000}
.root *{box-sizing:border-box}
.root h1{margin:0 0 24px;font-size:27px;line-height:1.24;font-weight:650;letter-spacing:-.01em;max-width:36em;text-wrap:balance}
.narrow h1{font-size:21px;margin-bottom:18px}
.root i{font-style:normal}
.root u{text-decoration:none;color:var(--mute)}
.root code,.root .mono{font-family:"Cascadia Mono",Consolas,monospace;font-size:.88em}
.ft{margin-top:22px;padding-top:12px;border-top:1px solid var(--ln);color:var(--dim);font-size:13.5px}
.ft p{margin:3px 0}
.ft .src{color:var(--mute);font-family:Consolas,monospace;font-size:12.5px}
`;
/** Of the forms of an explanation. */
export const FORMS_CSS = `
.num{
  flex:none; display:inline-grid; place-items:center; width:22px; height:22px; border-radius:50%; font-size:12.5px; font-weight:650; color:var(--dim);
  background:color-mix(in srgb,var(--mix) 9%,transparent)
}
.chip{
  display:inline-block; padding:4px 11px 5px; border-radius:8px; font-size:14px; line-height:1.25; color:color-mix(in srgb,var(--c) 30%,var(--tx));
  background:color-mix(in srgb,var(--c) 24%,var(--bg)); border:1px solid color-mix(in srgb,var(--c) 62%,var(--bg)); overflow-wrap:anywhere
}
.chip.new{background:color-mix(in srgb,var(--c) 40%,var(--bg));border-color:var(--c);color:color-mix(in srgb,var(--c) 10%,var(--tx));font-weight:600}
.chip.old{background:none;border-color:transparent;padding:1px 6px 2px;font-size:13px;color:color-mix(in srgb,var(--c) 45%,var(--dim))}
.chip.gone{
  background:none; border-style:dashed; border-color:color-mix(in srgb,var(--c) 45%,var(--bg)); color:var(--mute); text-decoration:line-through;
  text-decoration-thickness:1px
}
/* steps, flow */
.bx{position:relative;display:flex;align-items:center;gap:10px;padding:10px 14px 11px;border-radius:10px;background:var(--pn);border:1px solid var(--ln)}
.bx small{display:block;color:var(--dim);font-size:13px;margin-top:2px}
.bx.ask{background:none;border-color:transparent;justify-content:center;text-align:center;padding:12px 28px 13px}
.bx.ask>span{position:relative}
.hex{position:absolute;inset:-1px;width:calc(100% + 2px);height:calc(100% + 2px)}
.hex polygon{fill:color-mix(in srgb,var(--wa) 9%,var(--bg));stroke:color-mix(in srgb,var(--wa) 65%,var(--bg));stroke-width:1.3}
.bx.start{border-radius:99px;justify-content:center;text-align:center}
.bx.done{
  border-radius:20px; justify-content:center; text-align:center; border-color:color-mix(in srgb,var(--ok) 60%,var(--bg));
  background:color-mix(in srgb,var(--ok) 13%,var(--bg))
}
.bx.stop{border-color:color-mix(in srgb,var(--no) 55%,var(--bg));background:color-mix(in srgb,var(--no) 10%,var(--bg))}
.bx.back .ic{color:var(--dim);font-size:16px}
.bx.state{background:none;border:0;justify-content:center;color:var(--dim);font-weight:600;padding:4px}
.grid{position:relative;display:grid;row-gap:28px;column-gap:0;align-items:center}
.grid .sc{position:relative;z-index:2;padding-right:26px}
.ph{align-self:end;text-align:center;color:var(--dim);font-size:14px;font-weight:600;padding:9px 8px 0;z-index:1;margin-bottom:-14px}
.band{align-self:stretch;margin:0 7px;border-radius:12px;background:color-mix(in srgb,var(--mix) 3.4%,transparent)}
.cell{z-index:2;align-self:stretch;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;padding:0 14px;text-align:center;min-height:36px}
.grid.pl{padding-bottom:12px}
.grid.pl .band{margin-bottom:-12px}
.tag{position:absolute;left:16px;bottom:100%;margin-bottom:2px;font-size:13px;font-weight:650;color:var(--dim)}
.exs{z-index:2;display:flex;flex-direction:column;gap:12px;padding:0 24px 0 64px}
.flow .exs{padding:0;gap:18px}
.ex{justify-self:start;display:flex;flex-direction:column;align-items:flex-start}
.ex .bx{padding:8px 13px 9px;font-size:14.5px}
.ex ul{margin:4px 0 0;padding:0 0 0 17px}
.ex li{margin:1px 0}
.ex .dn{align-self:flex-start;margin:0 0 0 20px;color:var(--mute);font-size:13px;line-height:18px}
.ov{position:absolute;inset:0;width:100%;height:100%;overflow:visible;z-index:3;pointer-events:none}
.ar path{fill:none;stroke:var(--mute);stroke-width:1.6;stroke-linecap:round}
.ar .hd{fill:var(--mute);stroke:none}
.ar.main path{stroke:var(--dim);stroke-width:2}
.ar.main .hd{fill:var(--dim)}
.ar.mv path{stroke:var(--c);stroke-width:2}
.ar.mv .hd{fill:var(--c)}
.ar.copy path{stroke-dasharray:1 5}
.ar.copy .hd{stroke-dasharray:none}
.al{fill:var(--dim);font-size:13.5px;font-weight:600}
.brt{align-self:center;font-size:14px;color:var(--dim);padding-right:12px;text-align:right}
.brt b{display:block;color:color-mix(in srgb,var(--no) 55%,var(--tx));font-weight:600;margin-bottom:3px}
.brl{align-self:stretch;margin:2px 10px 2px 2px;border:2px solid color-mix(in srgb,var(--no) 60%,var(--bg));border-right:0;border-radius:9px 0 0 9px}
.nar .bx{width:100%}
.nar .con{height:22px;position:relative;margin-left:26px;border-left:2px solid var(--mute)}
.nar .con b{position:absolute;left:9px;top:0;font-size:13.5px;font-weight:600;color:var(--dim)}
.nar .pls{margin:7px 0 0 26px;display:grid;gap:6px}
.nar .pl{display:grid;grid-template-columns:112px 1fr;gap:8px;align-items:center}
.nar .pl em{font-style:normal;color:var(--dim);font-size:13px;line-height:1.2}
.nar .pl .slot{margin:0 6px 4px 0;display:inline-block}
.nar .tagn{font-weight:650;color:var(--dim);font-size:13px}
.nar .nx{margin:8px 0 0 26px;display:grid;grid-template-columns:auto 1fr;gap:8px;align-items:center}
.nar .nx>b{color:var(--dim);font-size:13.5px}
.nar .br{border-left:2px solid color-mix(in srgb,var(--no) 60%,var(--bg));padding-left:10px;margin-left:0}
.nar .con.br{margin-left:0;padding-left:0}
.nar .con.br::before{content:'';position:absolute;left:34px;top:0;bottom:0;border-left:2px solid var(--mute)}
.nar .con.br b{left:44px}
.brn{
  margin:8px 0 0; padding:8px 12px 9px; border-radius:0 9px 9px 9px; background:color-mix(in srgb,var(--no) 10%,var(--bg));
  border:1px solid color-mix(in srgb,var(--no) 45%,var(--bg)); font-size:14px
}
.brn b{display:block;font-weight:600}
.brn span{color:var(--dim)}
.nar .bx.state{justify-content:flex-start;padding:0}
/* lanes */
.lanes{position:relative;padding-bottom:18px}
.lh{display:flex;margin-bottom:14px;position:relative;z-index:2}
.lh>div{text-align:center}
.lane{
  display:inline-block; max-width:92%; padding:7px 20px 8px; border-radius:10px; font-weight:650; color:color-mix(in srgb,var(--c) 18%,var(--tx));
  background:color-mix(in srgb,var(--c) 24%,var(--bg)); border:1px solid color-mix(in srgb,var(--c) 60%,var(--bg))
}
.ll{position:absolute;top:36px;bottom:0;width:0;border-left:2px solid color-mix(in srgb,var(--c) 34%,var(--bg))}
.act,.msg{position:relative;z-index:2;margin-top:16px}
.act .ab{
  display:flex; gap:10px; align-items:center; padding:9px 13px 10px; border-radius:10px; background:var(--pn);
  border:1px solid color-mix(in srgb,var(--c) 38%,var(--ln))
}
.act .pt,.act .mono,.act .pn{background:var(--bg)}
.act.wt .ab{border-style:dashed;color:var(--dim);background:repeating-linear-gradient(-45deg,color-mix(in srgb,var(--c) 9%,var(--bg)) 0 6px,var(--bg) 6px 12px)}
.msg{padding:0 14px}
.mt{display:flex;gap:9px;align-items:center;justify-content:center;padding:0 10px 7px;text-align:left}
.msg .num,.act .num{background:color-mix(in srgb,var(--c) 34%,var(--bg));color:color-mix(in srgb,var(--c) 10%,var(--tx))}
.mln{position:relative;margin:0 -10px;height:2px;background:color-mix(in srgb,var(--c) 85%,var(--bg))}
.mln::after{content:'';position:absolute;top:-5px;border:6px solid transparent;border-width:6px 10px}
.r .mln::after{right:-9px;border-left-color:color-mix(in srgb,var(--c) 85%,var(--bg))}
.l .mln::after{left:-9px;border-right-color:color-mix(in srgb,var(--c) 85%,var(--bg))}
.mp{padding:0 12px}
.mp:empty{display:none}
.root .mono,.pt,.pn{margin-top:8px}
.root .mono{padding:6px 11px 7px;border-radius:8px;background:var(--pn);border:1px solid var(--ln);overflow-wrap:anywhere;font-size:13px;line-height:1.42}
.pn{color:var(--dim);font-size:13.5px}
.pt{font-size:14px;line-height:1.35}
.pt b{display:block;font-weight:600;font-size:13.5px;color:var(--dim)}
.pt .mono{display:block;margin-top:3px}
.pt.waits,.pt.blocked{
  padding:7px 11px 8px; border-radius:8px; border:1px solid color-mix(in srgb,var(--k) 45%,var(--bg)); background:color-mix(in srgb,var(--k) 9%,var(--bg))
}
.pt.waits{--k:var(--wa)}
.pt.blocked{--k:var(--no)}
.pt.waits b,.pt.blocked b{color:var(--tx)}
.pt .ic{color:var(--k);margin-right:6px}
.pt.waits span,.pt.blocked span{color:var(--dim)}
.ln{position:relative}
.lr{display:grid;grid-template-columns:22px 1fr;gap:11px;padding-bottom:18px;position:relative}
.lr:not(:last-child)::before{content:'';position:absolute;left:10px;top:26px;bottom:4px;border-left:2px solid var(--ln)}
.wh{display:flex;gap:7px;align-items:center;flex-wrap:wrap;margin-bottom:6px}
.wh .chip{font-size:13px;padding:2px 9px 3px}
.wh i{color:var(--dim)}
.lr.wt .lt{color:var(--dim)}
/* stairs */
.ld{display:grid;align-items:end}
.ld .rg{display:flex;flex-direction:column;height:100%;justify-content:flex-end}
.ld .rg .at{padding:0 12px 9px 16px}
.at b{font-size:31px;line-height:1.05;font-weight:650;letter-spacing:-.02em;color:color-mix(in srgb,var(--c) 85%,var(--mix));margin-right:8px}
.at span{color:var(--dim);font-size:13px}
.at em{display:block;font-style:normal;color:var(--mute);font-size:13px;margin-top:1px}
.bk{
  padding:13px 16px 16px; min-height:calc(128px + var(--rise));
  background:linear-gradient(color-mix(in srgb,var(--c) 26%,var(--bg)),color-mix(in srgb,var(--c) 9%,var(--bg))); border-top:3px solid var(--c)
}
.ld .rg:first-child .bk{border-radius:6px 0 0 10px}
.ld .rg:last-child .bk{border-radius:0 8px 10px 0}
.rn{display:flex;gap:9px;align-items:center;font-size:17px;font-weight:650;margin-bottom:5px}
.rn .num{background:color-mix(in srgb,var(--c) 45%,var(--bg));color:var(--tx)}
.if{color:color-mix(in srgb,var(--c) 55%,var(--tx));font-size:14px;margin-bottom:4px}
.rl{font-size:14.5px;margin-top:3px}
.rs{
  display:flex; gap:14px; align-items:center; margin-top:12px; padding:11px 16px 12px; border-radius:10px;
  border:1px solid color-mix(in srgb,var(--ok) 45%,var(--bg)); background:color-mix(in srgb,var(--ok) 9%,var(--bg))
}
.rs i{font-size:21px;line-height:1;color:var(--ok)}
.rs b{flex:none;max-width:40%;font-weight:650}
.narrow .rs{display:grid;grid-template-columns:auto 1fr;gap:2px 10px}
.narrow .rs b{max-width:none}
.narrow .rs span{grid-column:2}
.xs{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:6px 28px;margin-top:18px;font-size:14px}
.xs b{display:block;font-weight:600}
.xs span{color:var(--dim)}
.ldn .rg{position:relative;padding:12px 12px 14px calc(16px + var(--w));background:color-mix(in srgb,var(--c) 11%,var(--bg));margin-bottom:3px}
.ldn .rg::before{content:'';position:absolute;left:0;top:0;bottom:0;width:var(--w);background:var(--c)}
.ldn .at{margin-bottom:6px}
.ldn .at b{font-size:26px}
.ldn .rn{font-size:16px}
/* compare */
.cg{display:grid;grid-template-columns:1fr 34px 1fr;row-gap:5px;align-items:stretch}
.cg .cm{align-self:center;text-align:center;color:var(--dim)}
.cg .cm.y{color:var(--ok)}
.cg .cm.n{color:var(--no)}
.ch0{font-weight:650;color:var(--dim);padding:0 0 6px 2px}
.cr{display:flex;align-items:stretch}
.cr>span{flex:1;padding:7px 12px 8px;border-radius:8px;border:1px solid var(--ln);background:var(--pn);color:var(--dim)}
.cr .in{flex:none;width:20px;margin-left:8px;border-left:2px solid var(--ln)}
.cr.hd>span{font-weight:650;background:none}
.cr.no>span{border-style:dashed;background:none;opacity:.55}
.cr.rm>span{
  color:var(--tx); border-color:color-mix(in srgb,var(--no) 55%,var(--bg)); background:color-mix(in srgb,var(--no) 13%,var(--bg)); text-decoration:line-through;
  text-decoration-color:color-mix(in srgb,var(--no) 70%,transparent)
}
.cr.ad>span{color:var(--tx);border-color:color-mix(in srgb,var(--ok) 60%,var(--bg));background:color-mix(in srgb,var(--ok) 15%,var(--bg))}
.cr.ch>span{color:var(--tx);border-color:color-mix(in srgb,var(--wa) 60%,var(--bg));background:color-mix(in srgb,var(--wa) 13%,var(--bg))}
.cr.ch.a>span,.cr.ch.old>span{background:none;border-style:dashed}
.cn{display:grid;gap:5px}
/* table */
.root table{border-collapse:separate;border-spacing:0 6px;width:100%}
th{padding:4px 14px 6px;text-align:left;vertical-align:bottom;color:var(--dim);font-size:14px;font-weight:600;line-height:1.25;position:relative}
td{position:relative;padding:11px 14px 12px;background:var(--pn);border:solid var(--ln);border-width:1px 0;font-size:16px}
td:first-child{border-left-width:1px;border-radius:10px 0 0 10px}
td:last-child{border-right-width:1px;border-radius:0 10px 10px 0}
.q{text-align:center}
td.q{font-size:19px;font-variant-numeric:tabular-nums}
td.dim{color:var(--mute)}
td.sum{font-weight:700;font-size:23px}
th.sum{color:var(--tx)}
.op{position:absolute;left:0;transform:translateX(-50%);color:var(--mute);font-size:17px;font-weight:400}
th .op{display:none}
td .op{top:50%;transform:translate(-50%,-52%)}
.nm{font-weight:650;color:color-mix(in srgb,var(--c,var(--tx)) 75%,var(--tx));font-size:17px}
td em,.tn em{display:block;font-style:normal;font-weight:400;font-size:13.5px;color:var(--dim)}
tr.win td{background:color-mix(in srgb,var(--ok) 15%,var(--bg));border-color:color-mix(in srgb,var(--ok) 60%,var(--bg))}
tr.win td.sum{color:color-mix(in srgb,var(--ok) 70%,var(--mix))}
td.bad,.kv.bad b{background:color-mix(in srgb,var(--no) 32%,var(--bg));box-shadow:inset 0 0 0 2px var(--no);border-radius:8px}
td.bad .op{left:-9px}
td.bad2{color:color-mix(in srgb,var(--no) 65%,var(--tx))}
td small,.kv small{display:block;font-size:12.5px;font-weight:400;color:var(--dim)}
.y{color:var(--ok)}
.n{color:var(--no)}
.tc{display:grid;gap:10px}
.tr{padding:11px 14px 12px;border-radius:10px;background:var(--pn);border:1px solid var(--ln)}
.tr.win{background:color-mix(in srgb,var(--ok) 13%,var(--bg));border-color:color-mix(in srgb,var(--ok) 60%,var(--bg))}
.tn{margin-bottom:6px}
.kv{display:flex;justify-content:space-between;gap:12px;padding:2px 0}
.kv span{color:var(--dim)}
.kv i{color:var(--mute)}
.kv b{font-weight:600;padding:0 6px}
.kv.sum{margin-top:4px;padding-top:5px;border-top:1px solid var(--ln)}
.kv.sum span{color:var(--tx);font-weight:600}
.kv.sum b{font-size:19px}
.kv.dim b{color:var(--mute)}
/* time */
.tm{position:relative}
.tm>div{position:absolute}
.t-k{font-size:12.5px;color:var(--mute);font-variant-numeric:tabular-nums;white-space:nowrap}
.t-g{width:1px;background:color-mix(in srgb,var(--mix) 7%,transparent)}
.t-b{border-radius:12px;background:color-mix(in srgb,var(--mix) 3.4%,transparent)}
.t-n{font-weight:650;font-size:15.5px;line-height:1.25;color:color-mix(in srgb,var(--c) 70%,var(--tx))}
.t-r{
  border-radius:7px; background:color-mix(in srgb,var(--c) 34%,var(--bg)); border:1px solid color-mix(in srgb,var(--c) 75%,var(--bg));
  display:flex; align-items:center; overflow:hidden
}
.t-r>span{position:relative;z-index:3;display:block;width:100%;padding:0 9px;font-size:14px;line-height:1.2}
.t-r u,.t-l u{color:color-mix(in srgb,var(--tx) 62%,var(--bg));white-space:nowrap}
.t-r small,.t-l small{display:block;font-size:12.5px;color:var(--dim)}
.t-r.waits{
  border-style:dashed; border-color:var(--ln);
  background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--mix) 7%,transparent) 0 5px,transparent 5px 11px)
}
.t-r.blocked,.t-p.blocked{--c:var(--no)!important}
.t-r.on{border-right-color:transparent;border-radius:7px 0 0 7px;-webkit-mask-image:linear-gradient(90deg,#000 82%,transparent)}
.t-p{width:14px;height:14px;border-radius:4px;transform:rotate(45deg);background:var(--c)}
.t-l{z-index:3;background:color-mix(in srgb,var(--mix) 3.4%,var(--bg));width:max-content;font-size:14px;line-height:1.28;padding:0 3px 2px 5px}
.t-l.waits{color:var(--dim)}
.t-l.blocked{color:color-mix(in srgb,var(--no) 60%,var(--tx))}
.t-l.mk{background:var(--bg);color:color-mix(in srgb,var(--wa) 75%,var(--tx));font-size:13.5px}
.t-d{width:1px;background:color-mix(in srgb,var(--c) 60%,var(--bg))}
.t-m{z-index:2;width:0;border-left:1.5px dashed color-mix(in srgb,var(--wa) 75%,var(--bg))}
`;
