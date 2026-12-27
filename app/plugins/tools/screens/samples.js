// Small, self-contained pages. Every fault has a neighbouring case that should pass.
import { logIssues, run } from "./main.js";
const clean = { verdict:"clean" };
const hit = (id,n = 1) => ({
  verdict:["clip","scroll","errors"].includes(id) ? "fault" : "look", finds:{[id]:n}
});
const page = (html,css = "") => `<!doctype html><meta charset="utf-8"><title>Layout</title>
<style>*{box-sizing:border-box}body{margin:0;color:#141824;background:#fff;font:16px/1.5 sans-serif}${css}</style>
<body>${html}</body>`;
const sample = (name,html,expect,set = {},css = "") => ({
  name, make: async kit => [await kit.file("page.html",page(html,css))],
  set: {preset:"quick",...set},expect
});
const line = "<div id='name'>ABCDEFGHIJ</div>";
const narrow = "#name{width:10.1ch;overflow:hidden;white-space:nowrap;font:20px/1.5 monospace}";
const stack = "<div id='one'>Morning</div><div id='two'>Evening</div>";
const positioned = "div{position:absolute;top:15px;left:8px}";
const button = "<button id='choose' aria-label='Choose'></button>";
const canvas = "<canvas width='80' height='40'></canvas>";
const empty = "document.querySelector('canvas').getContext('2d')";
const script = js => `<script>${js}</script>`;
const bare = "<button>Buy</button>", ugly = "button{height:16px;width:60px}";

export default [
  {name:"address or file required",make:async()=>[],set:{},expect:{wrong:"one HTML file"}},
  {name:"address with credentials refused",make:async()=>[],set:{url:"http://user:pass@127.0.0.1/"},
    expect:{wrong:"without credentials"}},
  {name:"non-web scheme refused",make:async()=>[],set:{url:"file:///index.html"},expect:{wrong:"HTTP(S)"}},
  {name:"malformed web address refused",make:async()=>[],set:{url:"http:127.0.0.1"},expect:{wrong:"HTTP(S)"}},
  sample("ambiguous address",line,{wrong:"one HTML file"},{url:"http://127.0.0.1/"}),
  {name:"modules at own origin and other port",make:async kit=>{
    const view={hits:[],unable:{}};
    logIssues(["200 http://127.0.0.1:5000/app.js","200 data:text/plain,https://example.invalid/",
      "404 http://127.0.0.1:5000/icon.png",
      "net::ERR_BLOCKED_BY_CLIENT http://127.0.0.1:5001/","net::ERR_BLOCKED_BY_CLIENT http://127.0.0.1:5001/other"]
      .map(text=>({level:"request",text})),{external:true,errors:true},view,"http://127.0.0.1:5000");
    if (view.hits.length!==2 || view.hits[0].id!=="errors" || view.hits[1].detail!=="http://127.0.0.1:5001")
      throw new Error("An origin includes the protocol and port");
    return [await kit.file("page.html",page(line))];
  },set:{preset:"quick"},expect:clean},
  {name:"socket protocol and port must match",make:async kit=>{
    const view={hits:[],unable:{}};
    logIssues(["101 wss://127.0.0.1/live","200 https://127.0.0.1/main.js",
      "net::ERR_BLOCKED_BY_CLIENT ws://127.0.0.1:443/live",
      "net::ERR_BLOCKED_BY_CLIENT wss://127.0.0.1:8443/live"]
      .map(text=>({level:"request",text})),{external:true,errors:true},view,"https://127.0.0.1");
    if (view.hits.map(x=>x.detail).join(" ")!=="ws://127.0.0.1:443 wss://127.0.0.1:8443")
      throw new Error("A secure socket at the selected HTTPS address is local");
    return [await kit.file("page.html",page(line))];
  },set:{preset:"quick"},expect:clean},
  {name:"old host does not attempt a URL",make:async kit=>{
    const unchecked=[];
    await run({files:{page:[]},set:{url:" http://127.0.0.1:4173/ ",sizes:[[360,740]],languages:["en"],
      themes:["light"],grow:0,ignore:[]},io:{},on:id=>id==="errors",of:()=>({}),seen(){},fact(){},
      unchecked:(id,why)=>unchecked.push([id,why])});
    if (unchecked.length!==1 || unchecked[0][0]!=="errors" || unchecked[0][1]!=="urlUnsupported")
      throw new Error("Missing network isolation must be reported before opening a page");
    return [await kit.file("page.html",page(line))];
  },set:{preset:"quick"},expect:clean},
  sample("one label fails on all six views",line,hit("clip"),{preset:[],only:["clip"]},
    narrow+"#name{width:7ch}"),
  sample("multiple lines of one clipped label","<div id='name'>ABCDEFGHIJ<br>ABCDEF0123456789</div>",
    hit("clip"),{themes:["light","dark"],only:["clip"]},narrow+"#name{width:7ch}"),
  sample("visible submit button caption","<input type='submit' value='Send request' aria-label='Send'>",
    hit("small"),{themes:["light","dark"],only:["small"]},"input{height:16px}"),
  sample("two separate buttons with identical text","<button>Add</button><button>Add</button>",hit("small",2),
    {themes:["light","dark"],only:["small"]},"button{height:16px;width:40px}"),
  sample("two errors remain distinct across themes",script("console.error('Red');console.error('Blue')"),hit("errors",2),
    {themes:["light","dark"],only:["errors"]}),
  sample("weak in both themes, by other colours in each: two faults",line,hit("contrast",2),{themes:["light","dark"],only:["contrast"]},
    "body{color:#999}@media(prefers-color-scheme:dark){body{background:#171717;color:#444}}"),
  sample("weak in both themes by the same colours: one fault",line,hit("contrast"),{themes:["light","dark"],only:["contrast"]},"body{color:#999}"),
  sample("cut at the side in one window, below in another: two faults","<div id='name'>ABCDEFGHIJ</div>",hit("clip",2),
    {sizes:[[360,600],[920,720]],only:["clip"]},"#name{width:20ch;height:12px;overflow:hidden;white-space:nowrap;font:20px/1.5 monospace}@media(max-width:500px){#name{width:5ch;height:40px}}"),
  sample("the same path leads to another button in a wide window",script("document.body.innerHTML=innerWidth<500?'<button>Menu</button>':'<button>Search</button>'"),
    hit("small",2),{sizes:[[360,600],[920,720]],only:["small"]},"button{height:16px;width:70px}"),
  sample("one button in two languages and two windows",script("document.body.innerHTML=navigator.language.startsWith('fr')?'<button>Menu principal</button>':'<button>Main menu</button>'"),
    hit("small"),{sizes:[[360,600],[920,720]],languages:["en","fr"],only:["small"]},"button{height:16px;width:140px}"),
  sample("its styles lie on another server",bare+"<link rel='stylesheet' href='https://assets.invalid/site.css'>",
    {verdict:"partly",unchecked:["clip","overlap","small","scroll","contrast"]},{external:false},ugly),
  sample("a style sheet takes in one of another server",bare+"<style>@import url('https://assets.invalid/theme.css');</style>",
    {verdict:"partly",unchecked:["clip","small"]},{external:false},ugly),
  sample("only the typefaces lie on another server",bare+"<link rel='stylesheet' href='https://fonts.assets.invalid/css2?family=Inter'>",hit("small"),{external:false},ugly),
  sample("a library of another server is missing","<script src='https://assets.invalid/lib.js'></script>"+bare+script("lib.start()"),
    {verdict:"look",finds:{external:1},unchecked:["errors","small","blank"]},{},ugly),
  sample("a module takes in a library of another server",bare+"<script type='module'>import {go} from 'https://assets.invalid/lib.js';go()</script>",
    {verdict:"partly",unchecked:["errors","small"]},{external:false,wait:300},ugly),
  sample("a visit counter of another server",bare+"<script async src='https://assets.invalid/count.js'></script>",hit("small"),{external:false},ugly),
  sample("the page is the same without that server",bare+"<link rel='stylesheet' href='https://assets.invalid/site.css'>",hit("small"),
    {external:false,unneeded:["assets.invalid"]},ugly),
  sample("its data lie on another server",bare+script("fetch('https://assets.invalid/list')"),{verdict:"look",finds:{small:1},unchecked:["errors"]},
    {external:false,wait:300},ugly),
  sample("a fault of its own beside missing data",line+script("fetch('https://assets.invalid/list').catch(()=>{});nothing.here()"),hit("errors"),{external:false,wait:300}),
  sample("same collision with reversed vertical order",stack,hit("overlap"),
    {themes:["light","dark"],only:["overlap"]},positioned+"#two{top:17px}@media(prefers-color-scheme:dark){#one{top:19px}}"),
  sample("text clips on narrow screens",line,hit("clip"),{sizes:[[360,600],[920,720]]},
    narrow+"@media(max-width:500px){#name{width:7ch}}"),
  sample("ten letters fit",line,clean,{},narrow),
  sample("long translation clips",line,hit("clip"),{preset:["quick","long"]},narrow),
  sample("ellipsis beside a label",line+"<span>Next</span>",clean,{},
    narrow+"body{display:flex}#name{width:6ch;text-overflow:ellipsis}"),
  sample("clipped label deliberately ignored",line,clean,{ignore:["#name"]},narrow+"#name{width:6ch}"),
  sample("hidden at right edge of viewport",line,hit("clip"),{only:["clip"]},
    "html{overflow-x:hidden}#name{position:absolute;left:337px;white-space:nowrap}"),
  sample("button reduced to its first letters","<button>Save all your changes</button>",hit("truncate"),{},
    "button{width:46px;height:40px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}"),
  sample("shortened label still legible","<label>ABCDEFGHIJ</label>",clean,{},
    "label{display:block;width:8ch;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:monospace}"),
  sample("regular text with ellipsis",line,clean,{},narrow+"#name{width:3ch;text-overflow:ellipsis}"),
  sample("clipped controls are hidden","<section><button>Shown</button><button>Hidden</button></section><button>Next</button>",
    clean,{},"section{height:40px;overflow:hidden}button{display:block;width:140px;height:40px}section button+button{height:12px}"),
  sample("covered by an icon",line+"<svg width='90' height='30' style='position:absolute;left:0;top:0'><rect width='90' height='30'/></svg>",
    hit("overlap"),{only:["overlap"]}),
  sample("image behind text","<svg width='90' height='30'><rect width='90' height='30'/></svg>"+line,
    {verdict:"partly",unchecked:["contrast"]},{},"svg{position:absolute;left:0;top:0}#name{position:relative}"),
  sample("two overlapping labels",stack,hit("overlap"),{},positioned+"#two{left:16px}"),
  sample("neighbouring labels",stack,clean,{},positioned+"#two{top:45px}"),
  sample("invisible label",stack,clean,{},positioned+"#two{opacity:0}"),
  sample("overlapping icon buttons",button+"<button aria-label='Remove'></button>",hit("overlap"),{},
    "button{width:40px;height:40px;position:absolute;left:0;top:12px}#choose{left:15px}"),
  sample("page too wide","<div id='wide'></div>",hit("scroll"),{},"#wide{width:410px;height:55px}"),
  sample("intentionally scrollable panel","<section><div></div></section>",clean,{},
    "section{overflow:auto}div{width:410px;height:55px}"),
  sample("weak contrast in the dark",line,hit("contrast"),{themes:["light","dark"]},
    "@media(prefers-color-scheme:dark){body{background:#171717;color:#333}}"),
  sample("large type may use a lower ratio",line,clean,{},"#name{font-size:26px;color:#888}"),
  sample("blended ink on a solid background",line,hit("contrast"),{},"#name{color:rgb(0 0 0 / 30%)}"),
  sample("white sibling covers the black background","<div><div></div><span>Sample</span></div>",hit("contrast"),{},
    "body>div{background:#111;position:relative}div>div{position:absolute;inset:0;background:#fff}span{position:relative;color:#eee}"),
  sample("unknown background",line,{verdict:"partly",unchecked:["contrast"]},{},
    "#name{background:linear-gradient(white,black)}"),
  sample("tiny button",button,hit("small"),{},"button{width:36px;height:14px}"),
  sample("small checkbox with a large label","<label for='tick'>Accept</label><input id='tick' type='checkbox'>",clean,{},
    "label{display:inline-block;padding:10px}"),
  sample("radio wrapped in label","<label><input type='radio'>Choose</label>",clean,{},
    "label{display:inline-block;padding:12px}"),
  sample("checkbox alone","<input type='checkbox'>",hit("small")),
  sample("disabled button",button.replace("button ","button disabled "),clean,{},"button{width:36px;height:14px}"),
  sample("small check off",button,clean,{small:false},"button{width:36px;height:14px}"),
  sample("empty 2D canvas",canvas,hit("blank")),
  sample("painted 2D canvas",canvas+script(empty+".fillRect(5,5,50,20)"),clean),
  sample("error on page",script("console.error('Data not available')"),hit("errors")),
  sample("informational message",script("console.info('Ready')"),clean),
  sample("outbound image while offline","<img alt='' src='https://assets.invalid/flag.png'>",hit("external"),{only:["external"]}),
  sample("a worker calls out while offline",script("new Worker(URL.createObjectURL(new Blob([\"fetch('https://assets.invalid/data')\"])))"),hit("external"),{only:["external"],wait:300}),
  sample("a page that opens dialogs and files is not held up",line+script("alert('Hi');confirm('Sure?');print();const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['x']));a.download='x.txt';a.click()"),clean),
  sample("a hyperlink is not a request","<a href='https://assets.invalid/'>Guide</a>",clean),
  sample("the page reads the browser locale",line+script("if(navigator.language.startsWith('fr'))document.querySelector('div').style.width='4ch'"),
    hit("clip"),{languages:["en","fr"]},narrow),
  sample("reported bad size",line,{ wrong:"integer [width, height]" },{sizes:[[640.5,480]]}),
  sample("invalid ignore selector",line,{ wrong:"Invalid CSS selector" },{ignore:["["]}),
  sample("all six default views",line+canvas+script(empty+".fillRect(0,0,50,40)"),clean,{preset:[]},narrow)
];
