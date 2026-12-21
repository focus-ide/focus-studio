/* Focus · «Карта правок» (2D) — реализация вида.
   Классический скрипт: кладёт render в globalThis.FocusChangeMap3D (имя осталось от 3D-версии; точка входа — view.js).

   Устройство. Две плоскости. Спереди — мир (div), который сдвигается и масштабируется; в нём «пузыри»: карточки кода
   (по умолчанию миниатюры), плашки классов, прямоугольники ассетов. Сзади — ореолы: у каждой карточки свой, цвета её
   группы (слой map_group или папка); ореолы одной группы, оказавшиеся рядом, сливаются, как жидкость (SVG: размытие +
   порог альфы, по фильтру на группу), над каждым слитым пятном — заголовок группы.
   Лупа: одна-две карточки у курсора плавно растут; ореолы сами не растут — их раздвигают карточки. Карточку (и плашку
   схлопнутой группы) можно утащить мышью — остальные стоят на местах, облако подстраивается; отпущенная остаётся там
   (закреплена; двойной клик по заголовку — вернуть в раскладку).
   Клик — раскрыть карточку (Ctrl — не сворачивать прежние), клик по пустому — свернуть всё. Колесо — плавный масштаб,
   сдвиг — с инерцией и резиновыми краями. Кадры — только пока что-то движется.
   Подсветка кода — Prism (vendor/prism-csharp.js), если он загружен. */
(function (global) {
'use strict';

const CODE_ROWS = 20, ROW_H = 19;
const BASE_S = 0.32;                 // миниатюра карточки кода
const MAG = 0.11;                    // лупа: до ×(1+MAG) у курсора, спад — за одну-две карточки
const ASSET_MAG = 0.055, CHIP_MAG = 0.045;
const MAG_REACH = 26, NEIGHBOR_MAG = 0.25;          // лупа: спад за пределами пузыря (px экрана), доля ближайшего соседа
const GAP = 16, GROUP_GAP = 46, LABEL_H = 30;
const K_HOME = 0.11;                 // пружина к своему месту
const LEGEND_W = 262;
// Задняя плоскость: ореолы карточек, ровно под карточками (без параллакса); заголовки групп — 0.88 масштаба карты.
const TITLE_K = 0.88;
const LAYER_PAD = 30, LAYER_TITLE = 66, FOLDER_TITLE = 44, LAYER_GAP = 24;
const HALO_OVER = 0.2;                                                    // запас ореолов за краем окна (доля окна)
const HALO_PAD = 22, HALO_NEST = 40, HALO_MARGIN = 16, HALO_SIGMA = 24;   // поле ореола, прибавка на уровень вложенности, зазор, размытие
// Порог альфы пологий (пятна тянутся друг к другу издалека); HALO_GROW — на столько он раздувает пятно, прямоугольник
// ореола на столько же меньше. HALO_RIM — толщина кромки (px экрана), HALO_GLOW — размытие свечения наружу (единицы мира:
// при отдалении сужается вместе с облаком), не шире HALO_GLOW_MAX px экрана при приближении. По кромке
// медленно бежит перелив яркости: маска всего слоя ореолов едет (анимация композитора, фильтры не пересчитываются);
// карта не видна — стоит.
const HALO_GLOW = 4, HALO_GLOW_MAX = 6, HALO_GROW = 7, HALO_RIM = 1;
const GROUP_COLORS = ['#8b7bff', '#3fd6ea', '#ff9f5a', '#36d97f', '#ff74b8', '#4f8dff', '#ffd25a', '#c9a36b', '#b18cff', '#5ee0c0'];
const FOLDER_HALO = '#8f9ac8', ASSET_HALO = '#e0a46a';
const ASSET_FOLD = 12;                                                                 // облако ассетов больше — свёрнуто при первом показе
const PILE_MIN = 6, PILE_ROW = 21, PILE_ROWS = 8, PILE_DIFF_ROWS = 15, AP_H = 260;                                       // пачка: ассетов одного типа в папке не меньше; строка списка (px), видно строк
const CARD_LIMIT = 30, PLATE_GAP = 28;                                                // карточек кода больше — группы схлопнуты
const ZOOM_TAU = 45, PAN_TAU = 130, RUBBER_TAU = 85;                    // мс: догон масштаба, затухание инерции, возврат от края
// Рассказ (story): главы — облака верхнего уровня в порядке чтения, промежуток между ними — под широкую стрелку с подписью.
const STORY_GAP = 190, NOTE_W = 260;
// Статус файла — цвет рамки карточки, прямоугольника ассета и окна дифа (переменные скина, ниже — значения по умолчанию).
const STATE_COLOR = { new: 'var(--view-st-new,#3fcf6e)', mod: 'var(--view-st-mod,#f2c230)', del: 'var(--view-st-del,#f2554f)' };
let instSeq = 0;
// смесь двух цветов #rgb/#rrggbb: доля t второго; не hex — второй как есть
function mixHex(a, b, t) {
  const p = c => { const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(c).trim()); if (!m) return null; let h = m[1]; if (h.length === 3) h = h.replace(/./g, '$&$&'); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
  const x = p(a), y = p(b);
  if (!x || !y) return b;
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
const LAYER_TYPES = {
  gameobject: ['mv.lyGameobject', 'cube'], prefab: ['mv.lyPrefab', 'cube'], scene: ['mv.lyScene', 'scene'],
  area: ['mv.lyArea', 'area'], namespace: ['mv.lyNamespace', 'braces'],
};

const EDGE_KINDS = {
  calls:     { label: 'edge.calls',     color: '#9b8cff' },
  field:     { label: 'edge.field',     color: '#3fd6ea' },
  event:     { label: 'edge.event',     color: '#ffb547' },
  inspector: { label: 'edge.inspector', color: '#ff74b8' },
};
const NEUTRAL = '#8b7bff';
const NAT = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });   // Item_2 раньше Item_10
const CODE_EXT = new Set(('cs js mjs cjs ts tsx jsx py lua gd gdshader shader hlsl cginc compute glsl c h cpp hpp cc java kt go rs rb php ' +
  'sh ps1 bat cmd swift m mm').split(' '));
const ASSET_TYPES = {
  prefab: ['at.prefab', '#4f8dff'], unity: ['at.scene', '#ffb547'], asset: ['ScriptableObject', '#36d97f'], mat: ['at.material', '#ff74b8'],
  anim: ['at.animation', '#ffd25a'], controller: ['at.animator', '#b18cff'], overridecontroller: ['at.animator', '#b18cff'], meta: ['meta', '#8a92c0'],
  png: ['at.texture', '#3fd6ea'], jpg: ['at.texture', '#3fd6ea'], tga: ['at.texture', '#3fd6ea'], psd: ['at.texture', '#3fd6ea'],
  fbx: ['at.model', '#c9a36b'], obj: ['at.model', '#c9a36b'], shadergraph: ['at.shadergraph', '#ff8f5a'], inputactions: ['at.input', '#7fd8ff'],
  asmdef: ['at.assembly', '#9aa3c7'], spriteatlas: ['at.atlas', '#3fd6ea'], mixer: ['at.mixer', '#e58cff'], playable: ['at.timeline', '#ffd25a'],
  json: ['at.data', '#9aa3c7'], xml: ['at.data', '#9aa3c7'], yaml: ['at.data', '#9aa3c7'], yml: ['at.data', '#9aa3c7'], txt: ['at.text', '#9aa3c7'],
};
const SECTION_LABEL = { unstaged: 'sec.unstaged', staged: 'sec.staged', branch: 'sec.branch' };
// UI strings come from the window (studio.t, app/i18n); without it the key is shown.
let T = (k) => k;

const svgI = d => `<svg class="lcm-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${d}"/></svg>`;
const ICON = {
  back: svgI('M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11'),
  folder: svgI('M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z'),
  cube: svgI('M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9'),
  stack: svgI('M12 3.5l9 4.8-9 4.8-9-4.8zM3 12.3l9 4.8 9-4.8M3 16.2l9 4.8 9-4.8'),
  bubble: svgI('M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-7L7 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V6A1.5 1.5 0 0 1 5 4.5z'),
  file: svgI('M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5'),
  fn: svgI('M14.5 4.5c-2 0-3 1-3.4 3L9.5 17c-.4 2-1.4 3-3 3M8 10h7'),
  target: svgI('M12 3v3M12 18v3M3 12h3M18 12h3M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z'),
  chev: svgI('M6 9l6 6 6-6'),
  scene: svgI('M3.5 5h17v14h-17zM3.5 16l5-5 4 4 3-3 5 4.5'),
  area: svgI('M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5'),
  braces: svgI('M9 4c-2 0-2.5 1-2.5 3v2c0 1.5-1 2.5-2.5 3 1.5.5 2.5 1.5 2.5 3v2c0 2 .5 3 2.5 3M15 4c2 0 2.5 1 2.5 3v2c0 1.5 1 2.5 2.5 3-1.5.5-2.5 1.5-2.5 3v2c0 2-.5 3-2.5 3'),
};

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const basename = f => String(f || '').split(/[\\/]/).pop();
const extOf = f => { const b = basename(f).toLowerCase(), i = b.lastIndexOf('.'); return i < 0 ? '' : b.slice(i + 1); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const normPath = f => String(f || '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
function plural(n, one, few, many) {
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return one;
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
  return many;
}

// ---- подсветка C# в цветах Visual Studio Dark ----
const CTRL = new Set('if else return for foreach while do switch case break continue throw try catch finally yield await goto when'.split(' '));
const KW = new Set(('abstract as async await base bool break byte case catch char class const continue decimal default delegate do double else enum event ' +
  'explicit extern false finally fixed float for foreach get if implicit in int interface internal is lock long namespace new null object operator out override ' +
  'params private protected public readonly ref return sbyte sealed set short sizeof static string struct switch this throw true try typeof uint ulong ' +
  'unchecked unsafe ushort using var virtual void volatile while yield').split(' '));
function hlFallback(src) {
  const re = /(\/\/.*$)|("(?:\\.|[^"\\])*")|(\b\d+(?:\.\d+)?f?\b)|([A-Za-z_]\w*)|(\s+)|([^])/g;
  let out = '', m;
  while ((m = re.exec(src))) {
    if (m[1]) out += `<span class="tk-comment">${esc(m[1])}</span>`;
    else if (m[2]) out += `<span class="tk-string">${esc(m[2])}</span>`;
    else if (m[3]) out += `<span class="tk-number">${m[3]}</span>`;
    else if (m[4]) out += KW.has(m[4]) ? `<span class="tk-keyword${CTRL.has(m[4]) ? ' tk-ctrl' : ''}">${m[4]}</span>` : /^[A-Z]/.test(m[4]) ? `<span class="tk-class-name">${m[4]}</span>` : m[4];
    else out += esc(m[0]);
  }
  return out;
}
// Весь текст → HTML по строкам. code=false — без подсветки (ассеты).
function hlLines(text, code) {
  if (!code) return text.split('\n').map(esc);
  const Pr = global.Prism;
  if (!Pr || !Pr.languages || !Pr.languages.csharp || !Pr.tokenize) return text.split('\n').map(hlFallback);
  const lines = [[]];
  const walk = (t, cls) => {
    if (typeof t === 'string') {
      const parts = t.split('\n');
      for (let i = 0; i < parts.length; i++) {
        if (i) lines.push([]);
        if (parts[i]) lines[lines.length - 1].push(cls ? `<span class="${cls}">${esc(parts[i])}</span>` : esc(parts[i]));
      }
      return;
    }
    if (Array.isArray(t)) { for (const x of t) walk(x, cls); return; }
    let c = 'tk-' + t.type;
    if (t.alias) c += ' ' + [].concat(t.alias).map(a => 'tk-' + a).join(' ');
    if (t.type === 'keyword' && typeof t.content === 'string' && CTRL.has(t.content)) c += ' tk-ctrl';
    walk(t.content, cls ? cls + ' ' + c : c);
  };
  walk(Pr.tokenize(text, Pr.languages.csharp), '');
  return lines.map(l => l.join(''));
}
const rowHTML = (cls, num, sign, html) =>
  `<div class="lcm-r ${cls}"><span class="lcm-n">${num}</span><span class="lcm-s">${sign}</span><span class="lcm-t">${html || ' '}</span></div>`;
// Строки окна кода: list — HTML строк, nums — номер строки файла у каждой ('' у удалённых), wch — ширина самой длинной
// (в символах, таб — 4): карточка держит в DOM только окно строк (см. paintRows), а html — весь текст разом.
function rowsOut(list, nums, wch, from, to, blocks, texts) {
  return { list, nums, texts, wch, from, to, rows: list.length, blocks, get html() { return list.join(''); } };
}
// Строка line другой версии файла (индекс кода сервера) в окне r: ближайшая к ней строка с тем же текстом (want);
// нет такой — line как есть.
function fitLine(r, line, want) {
  const w = String(want || '').trim();
  if (!r || !r.texts || !w || !(line > 0)) return line;
  const N = r.nums, X = r.texts;
  let i0 = N.indexOf(+line);
  if (i0 < 0) { i0 = 0; for (let i = 0; i < N.length; i++) if (N[i] !== '' && Math.abs(N[i] - line) < Math.abs((N[i0] || 0) - line)) i0 = i; }
  const ok = i => i >= 0 && i < N.length && N[i] !== '' && X[i].trim() === w;
  for (let d = 0; d <= 400; d++) { if (ok(i0 - d)) return N[i0 - d]; if (ok(i0 + d)) return N[i0 + d]; }
  return line;
}
const textW = t => { let n = 0; for (let i = 0; i < t.length; i++) n += t.charCodeAt(i) === 9 ? 4 : 1; return n; };

// Полный файл + правка: удалённые строки — перед строкой at, добавленные — at..at+add-1; range — подсветка куска без дифа.
// blocks — номера первых строк окна у каждого сплошного куска изменений (для «‹ предыдущее | следующее ›»).
function buildFileRows(text, hunks, range, code) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  const hl = hlLines(lines.join('\n'), code);
  const add = new Set(), del = new Map();
  for (const h of hunks || []) {
    for (let i = 0; i < (h.add || 0); i++) add.add(h.at + i);
    if (h.del && h.del.length) del.set(h.at, (del.get(h.at) || []).concat(h.del));
  }
  const out = [], nums = [], blocks = [], texts = [];
  let from = -1, to = -1, prev = false, wch = 0;
  const mark = () => { if (from < 0) from = out.length; to = out.length; if (!prev) blocks.push(out.length); prev = true; };
  for (let i = 1; i <= lines.length + 1; i++) {
    for (const t of del.get(i) || []) { mark(); out.push(rowHTML('od', '', '−', hlLines(t, code)[0])); nums.push(''); texts.push(''); wch = Math.max(wch, textW(t)); }
    if (i > lines.length) break;
    if (add.has(i)) { mark(); out.push(rowHTML('oa', i, '+', hl[i - 1])); }
    else if (range && i >= range[0] && i <= range[1]) { mark(); out.push(rowHTML('oh', i, '', hl[i - 1])); }
    else { prev = false; out.push(rowHTML('ok', i, '', hl[i - 1])); }
    nums.push(i); texts.push(lines[i - 1]); wch = Math.max(wch, textW(lines[i - 1]));
  }
  return rowsOut(out, nums, wch, from, to, blocks, texts);
}
function buildSnippetRows(sn, code) {
  const out = [], nums = [], blocks = [], texts = [];
  let from = -1, to = -1, prev = false, wch = 0;
  for (const r of sn) {
    const op = r.op === '+' ? 'oa' : r.op === '-' ? 'od' : 'ok';
    if (op !== 'ok') { if (from < 0) from = out.length; to = out.length; if (!prev) blocks.push(out.length); prev = true; } else prev = false;
    const n = op === 'od' || r.n == null ? '' : r.n;
    out.push(rowHTML(op, n, op === 'oa' ? '+' : op === 'od' ? '−' : '', hlLines(r.text || '', code)[0]));
    nums.push(n === '' ? '' : +n); texts.push(n === '' ? '' : r.text || ''); wch = Math.max(wch, textW(r.text || ''));
  }
  return rowsOut(out, nums, wch, from, to, blocks, texts);
}
// Какой диф показывать: diffs[section] → свой hunks/rev → первый из diffs.
function diffOf(d, section) {
  const D = d.diffs || {};
  if (section && D[section]) return { section, hunks: D[section].hunks || [], rev: D[section].rev };
  if (d.hunks && d.hunks.length) return { section: null, hunks: d.hunks, rev: d.rev };
  for (const s of ['unstaged', 'staged', 'branch']) if (D[s]) return { section: s, hunks: D[s].hunks || [], rev: D[s].rev };
  return { section: null, hunks: [], rev: d.rev };
}
// Статус файла: new — добавлен / неотслеживаемый, del — удалён, mod — изменён. Поле fileState; без него — по дифу:
// один кусок с первой строки, только добавления — новый файл.
function fileStateOf(d, df) {
  const fs = d.fileState;
  if (fs === 'added' || fs === 'untracked' || fs === 'new') return 'new';
  if (fs === 'deleted') return 'del';
  if (fs === 'modified') return 'mod';
  const h = (df || diffOf(d)).hunks;
  if (h.length === 1 && h[0].at === 1 && (h[0].add || 0) > 0 && !(h[0].del && h[0].del.length)) return 'new';
  if (!h.length && d.snippet && d.snippet.length && d.snippet.every(r => r.op === '+')) return 'new';
  return 'mod';
}
const isText = t => typeof t === 'string' && t.indexOf('\0') < 0;
// Удалённый файл: все строки — удалённые.
function buildDeletedRows(text, code) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  const hl = hlLines(lines.join('\n'), code);
  return rowsOut(hl.map(h => rowHTML('od', '', '−', h)), lines.map(() => ''), lines.reduce((m, t) => Math.max(m, textW(t)), 0), 0, lines.length - 1, [0]);
}

// ---- стили ----
const CSS = `
.lcm-root{position:relative;isolation:isolate;width:100%;height:100%;display:flex;flex-direction:column;overflow:hidden;user-select:none;-webkit-user-select:none;
 color:var(--view-text,#dfe4ff);font:13px/1.35 var(--font-ui,"Segoe UI",system-ui,sans-serif)}
.lcm-root::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;opacity:var(--glass-view,1);
 background:var(--view-bg,radial-gradient(1300px 800px at 50% 30%,#161d42 0%,#0d1230 50%,#080b18 100%))}
.lcm-i{display:block}
.lcm-head{position:relative;z-index:4;height:54px;flex:none;display:flex;align-items:center;gap:14px;padding:0 18px 0 20px;
 border-bottom:1px solid var(--view-line,rgba(140,150,255,.14));background:var(--view-head-bg,linear-gradient(180deg,rgba(23,28,58,.96),rgba(15,19,42,.96)))}
.lcm-logo .lcm-i{width:28px;height:28px;color:var(--view-icon,#a596ff);filter:drop-shadow(0 0 6px color-mix(in srgb,currentColor 60%,transparent))}
.lcm-title{font-size:17px;font-weight:600;color:var(--view-title,#f3f4ff)}
.lcm-sub{font-size:12.5px;color:var(--view-sub,#949dc6);margin-top:1px}
.lcm-ib{all:unset;cursor:pointer;margin-left:auto;width:34px;height:34px;display:grid;place-items:center;border-radius:9px;border:1px solid var(--view-btn-border,rgba(120,130,220,.28));background:var(--view-btn-bg,rgba(30,36,74,.7));color:var(--view-btn-text,#c3c9f0)}
.lcm-ib:hover{color:#fff;border-color:var(--view-chip-border,rgba(160,150,255,.6))}
.lcm-ib .lcm-i{width:19px;height:19px}
.lcm-stage{position:relative;flex:1;min-height:0;overflow:hidden;cursor:grab}
.lcm-stage.drag{cursor:grabbing}
.lcm-world{position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0}
.lcm-world>div,.lcm-world>svg{position:absolute;left:0;top:0}
/* без will-change:transform: под ним Chromium не перерастеризует облака (свои слои) под новый масштаб — растягивает
   старую картинку, край ступеньками */
.lcm-back{position:absolute;inset:0;pointer-events:none}
.lcm-shine{position:absolute;left:-20%;top:-20%;width:140%;height:140%;pointer-events:none;opacity:.6;
 --lcm-run:linear-gradient(105deg,rgba(0,0,0,.6) 0%,rgba(0,0,0,.6) 19%,rgba(0,0,0,.82) 23%,#000 25%,rgba(0,0,0,.82) 27%,rgba(0,0,0,.6) 31%,rgba(0,0,0,.6) 69%,rgba(0,0,0,.82) 73%,#000 75%,rgba(0,0,0,.82) 77%,rgba(0,0,0,.6) 81%,rgba(0,0,0,.6) 100%);
 }
/* блик — один проход, когда на карте появилась новая группа (shineOnce); в покое облака ровно приглушены (.6 = фон маски).
   Бесконечный блик перерисовывал весь слой в каждом кадре и держал видеокарту занятой. Маска не едет сама (mask-position
   — перерисовка в каждом кадре, ~10 к/с на больших картах): её носитель .lcm-sh-m шириной в три окна сдвигается
   transform-ом, а слой облаков .lcm-sh-c — обратно на столько же; обе анимации — у композитора, облака стоят. */
.lcm-sh-m{position:absolute;left:-100%;top:0;width:300%;height:100%;-webkit-mask-size:66.6667% 100%;mask-size:66.6667% 100%;-webkit-mask-repeat:repeat-x;mask-repeat:repeat-x;-webkit-mask-position:50% 0;mask-position:50% 0}
.lcm-sh-c{position:absolute;left:33.3333%;top:0;width:33.3333%;height:100%}
.lcm-shine.run{opacity:1}
.lcm-shine.run .lcm-sh-m{-webkit-mask-image:var(--lcm-run);mask-image:var(--lcm-run);animation:lcm-sh 9s ease-in-out 1 both}
.lcm-shine.run .lcm-sh-c{animation:lcm-sh-c 9s ease-in-out 1 both}
.lcm-halos{position:absolute;inset:0;transform-origin:0 0}
/* кадры масштаба: слой облаков растянут (renderHalos zoomMap) — без перерастеризации фильтров под каждый масштаб */
.lcm-halos.live .lcm-hs{will-change:transform,opacity}
.lcm-hroot{position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0}
.lcm-hs{position:absolute;left:0;top:0;overflow:visible;will-change:opacity;transform-origin:0 0}
.lcm-root.still .lcm-sh-m,.lcm-root.still .lcm-sh-c{animation-play-state:paused}
@keyframes lcm-sh{from{transform:translateX(0)}to{transform:translateX(33.3333%)}}
@keyframes lcm-sh-c{from{transform:translateX(0)}to{transform:translateX(-100%)}}
.lcm-hs{opacity:.85;transition:opacity .25s}
.lcm-hs.hot{opacity:1}
.lcm-hs.outer{opacity:.45}
.lcm-hs.outer.hot{opacity:.62}
.lcm-htitles{position:absolute;inset:0}
.lcm-lh{position:absolute;left:0;top:0;height:${(LAYER_TITLE / TITLE_K).toFixed(1)}px;box-sizing:border-box;padding:0 0 12px;display:flex;flex-direction:column;justify-content:flex-end;
 white-space:nowrap;transform-origin:0 100%;opacity:.72;transition:opacity .2s}
.lcm-lh.fold{height:${(FOLDER_TITLE / TITLE_K).toFixed(1)}px;padding-bottom:9px}
.lcm-lh.hot{opacity:1}
.lcm-lh.small{opacity:.62}
.lcm-lh.small .tt{font-size:17px;font-weight:600}
.lcm-lh.fold .tt{font-size:22px}
.lcm-lh .tt{overflow:hidden;text-overflow:ellipsis;flex:none}
.lcm-lh .ty{flex:none}
.lcm-lh .ty .lcm-i,.lcm-lh .ty span{flex:none}
.lcm-lh .ty small{min-width:0}
.lcm-lh .ty{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:color-mix(in srgb,var(--lg) 65%,var(--view-title,#fff))}
.lcm-lh .ty .lcm-i{width:18px;height:18px}
.lcm-lh .ty small{font-size:13.5px;font-weight:400;letter-spacing:0;text-transform:none;color:var(--view-sub,#a3abd3);max-width:200px;overflow:hidden;text-overflow:ellipsis}
.lcm-lh .tt{font-size:33px;font-weight:700;line-height:1.15;color:var(--view-layer-title,var(--view-title,#f3f4ff));
 text-shadow:0 0 18px color-mix(in srgb,var(--lg) 55%,transparent),0 1px 3px rgba(0,0,0,.6)}
.lcm-items>*{position:absolute;left:0;top:0;transform-origin:0 0}
.lcm-items>.held{cursor:grabbing}
.lcm-items>.pinned::after{content:'';position:absolute;left:-7px;top:-7px;width:10px;height:10px;border-radius:50%;pointer-events:none;
 background:var(--view-title,#fff);border:2px solid var(--c,var(--st,#8b7bff));box-shadow:0 0 6px rgba(0,0,0,.5)}
.lcm-items>.lcm-card.pinned::after{left:-16px;top:-16px;width:24px;height:24px;border-width:6px}
.lcm-lines{overflow:visible;width:1px;height:1px;pointer-events:none}
/* толщина линий — в пикселях экрана, при приближении растёт слабо (--sw ставит камера) */
.lcm-lines path{fill:none;stroke-linecap:round}
.lcm-lines .glow{stroke:var(--ec);stroke-width:calc(7px * var(--sw,1));stroke-opacity:.18}
.lcm-lines .core{stroke:var(--ec);stroke-width:calc(1.8px * var(--sw,1))}
.lcm-lines .hit{stroke:transparent;stroke-width:calc(14px * var(--sw,1));pointer-events:stroke;cursor:help}
.lcm-e.hover .core,.lcm-e.hot .core{stroke-width:calc(3px * var(--sw,1))}
.lcm-e.hover .glow,.lcm-e.hot .glow{stroke-opacity:.42;stroke-width:calc(11px * var(--sw,1))}
.lcm-lines.dim .lcm-e:not(.hot){opacity:.3}
.lcm-stem .core{stroke-width:calc(1.3px * var(--sw,1));stroke-opacity:.7}
.lcm-stem .glow{stroke-width:calc(5px * var(--sw,1));stroke-opacity:.12}
.lcm-chip{display:flex;align-items:center;gap:8px;white-space:nowrap;padding:7px 14px 7px 10px;border-radius:9px;font-size:15px;font-weight:500;color:var(--view-chip-text,#eef0ff);cursor:pointer;
 background:var(--view-chip-bg,linear-gradient(180deg,rgba(60,68,136,.96),rgba(30,35,80,.96)));border:1px solid var(--view-chip-border,rgba(155,165,255,.55));box-shadow:0 0 18px var(--view-chip-glow,rgba(100,112,255,.25))}
.lcm-chip .lcm-i{width:18px;height:18px;color:var(--view-icon,#c6ccff)}
.lcm-chip .kw{color:var(--view-sub,#9ea6da);font-weight:400;margin-right:4px}
.lcm-chip.sel{border-color:#fff}
.lcm-asset{width:236px;box-sizing:border-box;padding:8px 11px 8px 13px;border-radius:10px;cursor:pointer;color:#e9ecff;
 background:linear-gradient(170deg,color-mix(in srgb,var(--t) 22%,#1a1f40),color-mix(in srgb,var(--t) 10%,#141831));
 border:1.5px solid var(--st);box-shadow:inset 5px 0 0 var(--st),0 0 16px color-mix(in srgb,var(--st) 30%,transparent)}
.lcm-asset.sel,.lcm-asset.open{border-color:#fff;box-shadow:inset 5px 0 0 var(--st),0 0 0 1px #fff,0 0 26px color-mix(in srgb,var(--st) 55%,transparent)}
.lcm-pile{width:300px;box-sizing:border-box;padding:8px 9px 7px 13px;border-radius:11px;color:#e9ecff;cursor:grab;
 background:linear-gradient(170deg,color-mix(in srgb,var(--t) 22%,#1a1f40),color-mix(in srgb,var(--t) 10%,#141831));
 border:1.5px solid var(--st);box-shadow:inset 5px 0 0 var(--st),0 0 16px color-mix(in srgb,var(--st) 30%,transparent)}
.lcm-pile.sel,.lcm-pile.open{border-color:#fff;box-shadow:inset 5px 0 0 var(--st),0 0 0 1px #fff,0 0 26px color-mix(in srgb,var(--st) 55%,transparent)}
.lcm-ph{font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lcm-ph b{font-weight:800}
.lcm-pd{font-size:11.5px;color:color-mix(in srgb,var(--t) 55%,#aab2dc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;direction:rtl;text-align:left;margin-top:1px}
.lcm-pls{position:relative;margin:6px -4px 0 0;overflow-y:auto;overflow-x:hidden;scrollbar-width:thin;scrollbar-color:rgba(170,178,220,.45) transparent}
.lcm-pr{display:flex;align-items:center;gap:7px;height:${PILE_ROW}px;padding:0 6px 0 2px;font-size:12.5px;cursor:pointer;border-radius:5px;border-top:1px solid rgba(170,178,220,.1)}
.lcm-pr:first-child{border-top-color:transparent}
.lcm-pr:hover{background:rgba(255,255,255,.07)}
.lcm-pr.on{background:rgba(255,255,255,.14);box-shadow:inset 0 0 0 1px rgba(255,255,255,.55)}
.lcm-pr>i{flex:none;width:3px;height:13px;border-radius:2px}
.lcm-pr .nm{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lcm-pr .pl{color:var(--view-diff-add,#4ddc7c)}.lcm-pr .mi{color:var(--view-diff-del,#ff6464)}
.lcm-pr .lcm-meta{font-size:10px;padding:0 4px}
.lcm-pile .lcm-am{margin-top:5px}
.lcm-pile.pd{width:460px}
.lcm-pile .lcm-pdf{overflow:auto;margin:2px 4px 5px 0;cursor:default;user-select:text;-webkit-user-select:text;font-size:12.5px}
.lcm-pile .lcm-pdf .lcm-bin{margin:8px;padding:9px 12px;font-size:12.5px}
.lcm-pile .lcm-pdf.ap{overflow:hidden;user-select:none;-webkit-user-select:none}
.lcm-ap{display:flex;flex-direction:column;height:100%;box-sizing:border-box;padding:3px 6px 4px;font:11.5px var(--font-ui,"Segoe UI",system-ui,sans-serif);color:var(--view-sub,#aab2dc);user-select:none;-webkit-user-select:none;cursor:default}
.lcm-ap .hd{display:flex;gap:6px;flex:none}
.lcm-ap .hd span{flex:1 1 0;min-width:0;text-align:center;color:#8a90a8;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-bottom:2px}
.lcm-ap .bd{flex:1 1 auto;min-height:0;display:flex;gap:6px}
.lcm-ap .sd{flex:1 1 0;min-width:0;display:flex;flex-direction:column}
.lcm-ap .bx{flex:1 1 auto;min-height:0;position:relative;overflow:hidden;border-radius:5px;background:rgba(0,0,0,.25)}
.lcm-ap.image .bx{cursor:grab}
.lcm-ap.image canvas{position:absolute;left:0;top:0;transform-origin:0 0;background:repeating-conic-gradient(#8a8a8a 0% 25%,#c8c8c8 0% 50%) 0 0/16px 16px}
.lcm-ap.audio .bx{display:flex;align-items:center;justify-content:center}
.lcm-ap audio{width:calc(100% - 8px)}
.lcm-ap .sz{flex:none;height:16px;line-height:16px;text-align:center;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lcm-ap .ms{flex:1 1 auto;min-width:0;position:relative}
.lcm-ap .msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:8px;color:#8a90a8;word-break:break-word}
.lcm-ap .msg[hidden]{display:none}
.lcm-pls{overscroll-behavior:contain}
.lcm-an{font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lcm-am{display:flex;align-items:center;gap:8px;margin-top:3px;font-size:12px;color:#aab2dc}
.lcm-am .ty{color:color-mix(in srgb,var(--t) 75%,#fff)}
.lcm-am .pl{color:#5ee08f;margin-left:auto}.lcm-am .mi{color:#ff8a8a}
.lcm-card{width:580px;box-sizing:border-box;border-radius:var(--view-card-radius,15px);padding:11px 13px 12px;color:var(--view-card-text,#1b1f3d);cursor:pointer;
 background:linear-gradient(168deg,color-mix(in srgb,var(--c) var(--view-card-mix,20%),var(--view-card-a,rgba(247,246,255,.97))),color-mix(in srgb,var(--c) 9%,var(--view-card-b,rgba(228,230,251,.96))));
 border:2px solid var(--c);border-top-width:7px;
 box-shadow:inset 0 1px 0 rgba(255,255,255,.75),0 0 26px color-mix(in srgb,var(--c) 45%,transparent),0 14px 34px rgba(3,5,20,.55)}
.lcm-card.exp{border-color:#fff;border-top-color:var(--c);box-shadow:0 0 0 2px #fff,0 0 44px color-mix(in srgb,var(--c) 75%,transparent),0 18px 40px rgba(3,5,20,.6);cursor:default}
.lcm-card.sel:not(.exp){border-color:#fff;border-top-color:var(--c)}
/* вспышка новой карточки: яркое кольцо и свечение — на слое ::before, гаснет прозрачностью (композитор); анимация самой
   тени перерисовывала каждую новую карточку в каждом кадре */
.lcm-card.born::before{content:'';position:absolute;inset:-7px -2px -2px;border-radius:inherit;pointer-events:none;z-index:-1;
 box-shadow:0 0 0 3px #fff,0 0 80px 14px var(--c);opacity:0;animation:lcm-born 1.3s ease-out 2}
@keyframes lcm-born{0%{opacity:1}100%{opacity:0}}
.lcm-card.st-proposed{border-style:dashed}
.lcm-card.st-code .lcm-badge{background:#5a6290;color:#fff}
.lcm-card.st-past .lcm-badge{background:#6d6a80;color:#fff}
.lcm-card.st-proposed .lcm-badge{background:#b07a12;color:#fff}
.lcm-ch{display:flex;align-items:center;gap:7px;margin-bottom:7px;min-height:24px}
.lcm-badge{background:var(--c);color:#10131f;font-size:13px;font-weight:700;padding:2px 9px;border-radius:6px;white-space:nowrap}
.lcm-mark{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;padding:2px 9px 2px 7px;border-radius:6px;
 background:color-mix(in srgb,var(--m) 20%,#fff);color:color-mix(in srgb,var(--m) 62%,#000);border:1px solid color-mix(in srgb,var(--m) 50%,#fff)}
.lcm-mark i{width:8px;height:8px;border-radius:50%;background:var(--m);box-shadow:0 0 6px var(--m)}
.lcm-sec{font-size:12px;font-weight:600;padding:2px 8px;border-radius:6px;background:#2d3366;color:#e4e7ff;white-space:nowrap}
.lcm-file{margin-left:auto;font:12.5px "Cascadia Mono",Consolas,monospace;color:var(--view-card-file,#4f5584);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:240px}
.lcm-file:hover{color:var(--view-card-title,#2d3170);text-decoration:underline;cursor:pointer}
.lcm-ask{flex:none;width:23px;height:23px;border-radius:50%;display:grid;place-items:center;font-size:13px;font-weight:700;color:#4a4f7a;
 background:rgba(255,255,255,.6);border:1px solid rgba(80,90,150,.25);cursor:pointer}
.lcm-ask:hover{background:#fff;color:#2b2f5c}
.lcm-ct{font-size:19px;font-weight:700;color:var(--view-card-title,#15183a);margin-bottom:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lcm-ct .lcm-pl{font-weight:500;color:var(--view-card-why,#373c63)}
.lcm-meta{flex:none;font:600 11px "Cascadia Mono",Consolas,monospace;padding:1px 6px;border-radius:5px;cursor:pointer;color:#c9cff5;background:rgba(138,146,192,.28);border:1px solid rgba(138,146,192,.55)}
.lcm-card .lcm-meta{color:#3d4370;background:rgba(138,146,192,.2)}
.lcm-inl{flex:none;font:600 11px var(--font-ui,"Segoe UI",sans-serif);padding:1px 7px;border-radius:5px;white-space:nowrap;cursor:help;color:#fff;background:#6a5ad8;border:1px solid #8f82f2}
.lcm-meta:hover{border-color:#fff}
.lcm-why{font-size:14.5px;line-height:1.4;color:var(--view-card-why,#373c63);margin-bottom:9px}
.lcm-code{box-sizing:border-box;overflow:hidden;overscroll-behavior:contain;background:var(--view-code-bg,#1e1e1e);border-radius:8px;border:1px solid var(--view-code-border,#0b0d1a);padding:4px 0;
 font:13.5px/${ROW_H}px "Cascadia Mono","Cascadia Code",Consolas,monospace;color:#d4d4d4;tab-size:4}
.lcm-card.exp .lcm-code,.lcm-pop .lcm-code{overflow:auto;cursor:default;user-select:text;-webkit-user-select:text}
.lcm-card.exp .lcm-rows,.lcm-pop .lcm-rows{cursor:text}
.lcm-code::-webkit-scrollbar{width:12px;height:12px}
.lcm-code::-webkit-scrollbar-thumb{background:#4b5068;border-radius:7px;border:3px solid var(--view-code-bg,#1e1e1e)}
.lcm-code::-webkit-scrollbar-thumb:hover{background:#717796}
.lcm-code::-webkit-scrollbar-track,.lcm-code::-webkit-scrollbar-corner{background:var(--view-code-bg,#1e1e1e)}
.lcm-load{padding:8px 14px;color:#7d8590;font-style:italic}
.lcm-rows{display:inline-block;vertical-align:top;min-width:100%}
.lcm-r{display:flex;white-space:pre;height:${ROW_H}px}
.lcm-n{flex:none;width:40px;text-align:right;padding-right:6px;color:#6e7681}
.lcm-s{flex:none;width:16px;text-align:center;color:#8b949e}
.lcm-t{flex:1 0 auto;padding-right:16px}
.lcm-r.od{background:var(--view-diff-del-bg,rgba(235,64,64,.27));box-shadow:inset 5px 0 0 var(--view-diff-del,#ff6464)}
.lcm-r.od .lcm-s,.lcm-r.od .lcm-n{color:var(--view-diff-del,#ff6464);font-weight:700}
.lcm-r.oa{background:var(--view-diff-add-bg,rgba(46,190,90,.25));box-shadow:inset 3px 0 0 var(--mk,transparent),inset 6px 0 0 var(--view-diff-add,#4ddc7c)}
.lcm-r.oa .lcm-s,.lcm-r.oa .lcm-n{color:var(--view-diff-add,#4ddc7c);font-weight:700}
.lcm-bin{margin:16px;padding:14px 16px;border-radius:9px;font:13.5px var(--font-ui,"Segoe UI",system-ui,sans-serif);color:var(--view-text,#dfe4ff);
 border:1px dashed var(--st,#f2c230);background:color-mix(in srgb,var(--st,#f2c230) 12%,transparent)}
.lcm-r.oh{background:rgba(255,214,90,.16);box-shadow:inset 4px 0 0 #e0b23a}
.lcm-t .tk-keyword,.lcm-t .tk-boolean{color:#569cd6}.lcm-t .tk-ctrl{color:#c586c0}
.lcm-t .tk-class-name{color:#4ec9b0}.lcm-t .tk-string,.lcm-t .tk-char,.lcm-t .tk-interpolation-string{color:#ce9178}
.lcm-t .tk-comment{color:#6a9955}.lcm-t .tk-number{color:#b5cea8}.lcm-t .tk-function{color:#dcdcaa}
.lcm-t .tk-preprocessor{color:#9b9b9b}.lcm-t .tk-operator,.lcm-t .tk-punctuation{color:#d4d4d4}
.lcm-pop{position:absolute;z-index:7;width:640px;max-width:calc(100% - 40px);max-height:calc(100% - 40px);display:flex;flex-direction:column;border-radius:13px;cursor:default;
 background:var(--view-pop-bg,rgba(18,22,46,.98));border:1.5px solid var(--st);border-top-width:6px;box-shadow:0 0 0 1px rgba(0,0,0,.4),0 20px 50px rgba(0,0,0,.6),0 0 30px color-mix(in srgb,var(--st) 30%,transparent)}
.lcm-pop[hidden]{display:none}
/* окно дифа — всегда по центру, остальная карта под лёгким затемнением; щелчок по нему закрывает окно */
.lcm-pop-dim{position:absolute;inset:0;z-index:6;background:rgba(0,0,0,.32);animation:lcm-dim-in .15s ease-out}
.lcm-pop-dim[hidden]{display:none}
@keyframes lcm-dim-in{from{opacity:0}}
.lcm-ph{display:flex;align-items:center;gap:9px;padding:9px 12px 8px 14px;border-bottom:1px solid var(--view-line,rgba(140,150,255,.16))}
.lcm-ph .sw{width:10px;height:10px;border-radius:3px;background:var(--st);box-shadow:0 0 0 2px color-mix(in srgb,var(--t) 70%,transparent);flex:none}
.lcm-ph b{font-size:14px;color:var(--view-title,#f0f2ff);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lcm-ph .ty{font-size:12px;color:var(--view-sub,#aab2dc);white-space:nowrap}
.lcm-nav{margin-left:auto;display:flex;align-items:center;gap:4px;flex:none}
.lcm-nav button{all:unset;cursor:pointer;padding:3px 9px;border-radius:7px;font-size:13px;color:var(--view-btn-text,#d6dbff);background:var(--view-btn-bg,rgba(60,68,136,.6));border:1px solid var(--view-btn-border,rgba(140,150,255,.3))}
.lcm-nav button:hover{background:rgba(90,98,180,.8)}
.lcm-nav button:disabled{opacity:.35;cursor:default}
.lcm-nav span{font-size:12.5px;color:var(--view-btn-text,#c3c9f0);min-width:64px;text-align:center}
.lcm-pop .lcm-code{border-radius:0 0 12px 12px;border:0;height:400px;min-height:0}
.lcm-legend{position:absolute;top:14px;right:14px;width:236px;box-sizing:border-box;padding:14px 16px 12px;border-radius:14px;z-index:4;cursor:default;
 background:var(--view-panel-bg,linear-gradient(180deg,rgba(24,29,60,.97),rgba(15,19,42,.97)));border:1px solid var(--view-btn-border,rgba(140,150,255,.24));box-shadow:0 10px 30px rgba(0,0,0,.4);font-size:12.5px;color:var(--view-text,#cfd5f5)}
.lcm-legend.min{width:auto;padding:0;background:none;border:none;box-shadow:none}
.lcm-legend.min .lcm-lg-body,.lcm-legend:not(.min) .lcm-lg-open{display:none}
.lcm-lg-open{all:unset;cursor:pointer;display:flex;align-items:center;gap:8px;padding:7px 13px 7px 10px;border-radius:10px;font-size:13px;color:var(--view-btn-text,#c3c9f0);
 background:var(--view-panel-bg,rgba(24,29,60,.92));border:1px solid var(--view-btn-border,rgba(140,150,255,.3));box-shadow:0 6px 18px rgba(0,0,0,.35)}
.lcm-lg-open:hover{color:#fff;border-color:var(--view-chip-border,rgba(160,150,255,.6))}
.lcm-lg-open .lcm-i{width:18px;height:18px}
.lcm-legend h4{display:flex;align-items:center;margin:0 0 9px;font-size:15px;font-weight:600;color:var(--view-title,#f0f2ff)}
.lcm-lg-close{all:unset;cursor:pointer;margin-left:auto;width:24px;height:24px;display:grid;place-items:center;border-radius:7px;color:#9aa3cf}
.lcm-lg-close:hover{color:#fff;background:rgba(120,130,220,.2)}
.lcm-lg-close .lcm-i{width:18px;height:18px;transform:rotate(180deg)}
.lcm-legend h5{margin:11px 0 7px;padding-top:10px;font-size:12.5px;font-weight:600;color:var(--view-title,#e0e4ff);border-top:1px solid var(--view-line,rgba(140,150,255,.16))}
.lcm-lr{display:flex;align-items:center;gap:10px;margin:5px 0}
.lcm-lr .lcm-i{width:18px;height:18px;color:var(--view-icon,#b6bdf0);flex:none}
.lcm-dot{width:11px;height:11px;border-radius:50%;flex:none;background:var(--m);box-shadow:0 0 8px var(--m)}
.lcm-sq{width:11px;height:11px;border-radius:3px;flex:none;background:var(--m)}
.lcm-sw{width:22px;height:3px;border-radius:2px;flex:none;background:var(--m);box-shadow:0 0 6px var(--m)}
.lcm-lr small{color:var(--view-sub,#8a92c0)}
.lcm-tip{position:absolute;z-index:6;pointer-events:none;display:none;padding:7px 11px;border-radius:9px;background:var(--view-pop-bg,rgba(16,20,42,.96));border:1px solid var(--ec,#6c6cff);
 color:var(--view-text,#e8ebff);font-size:12.5px;box-shadow:0 6px 20px rgba(0,0,0,.45);white-space:nowrap}
.lcm-tip b{color:var(--ec)}
.lcm-hint{display:none}
.lcm-lg-hint{margin-top:11px;padding-top:9px;border-top:1px solid var(--view-line,rgba(140,150,255,.16));font-size:11.5px;line-height:1.45;color:var(--view-sub,#8a92c0)}
.lcm-warn{position:absolute;left:14px;top:12px;z-index:4;max-width:60%;padding:6px 12px;border-radius:9px;font-size:12.5px;pointer-events:none;
 color:#1b1404;background:var(--view-st-mod,#f2c230);box-shadow:0 4px 14px rgba(0,0,0,.35)}
.lcm-warn[hidden]{display:none}
.lcm-plate{width:250px;box-sizing:border-box;padding:10px 14px 9px;border-radius:22px;cursor:pointer;color:var(--view-text,#e6e9ff);
 background:linear-gradient(165deg,color-mix(in srgb,var(--g) 30%,var(--view-pop-bg,#141833)),color-mix(in srgb,var(--g) 14%,var(--view-pop-bg,#10142b)));
 border:1.5px solid color-mix(in srgb,var(--g) 80%,#fff);box-shadow:0 0 22px color-mix(in srgb,var(--g) 35%,transparent),0 10px 26px rgba(3,5,20,.45)}
.lcm-plate:hover,.lcm-plate.sel{border-color:#fff}
.lcm-plate .ty{display:flex;align-items:center;gap:6px;font-size:11.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:color-mix(in srgb,var(--g) 60%,var(--view-title,#fff));white-space:nowrap;overflow:hidden}
.lcm-plate .ty .lcm-i{width:15px;height:15px;flex:none}
.lcm-plate .nm{font-size:17px;font-weight:700;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--view-title,#f3f4ff)}
.lcm-plate .mt{display:flex;gap:9px;margin-top:3px;font-size:12px;color:var(--view-sub,#aab2dc)}
.lcm-plate .mt .pl{color:var(--view-diff-add,#4ddc7c);margin-left:auto}.lcm-plate .mt .mi{color:var(--view-diff-del,#ff6464)}
.lcm-plate .sb{display:flex;height:5px;margin-top:7px;border-radius:3px;overflow:hidden;background:rgba(127,127,127,.2)}
.lcm-plate .sb i{display:block;height:100%}
em.auto{font-style:normal;font-size:10px;font-weight:600;letter-spacing:.04em;padding:0 5px;border-radius:5px;border:1px solid currentColor;opacity:.8}
.lcm-lh .ty .cl{flex:none;margin-left:8px;width:22px;height:22px;display:grid;place-items:center;border-radius:7px;font-size:18px;line-height:1;cursor:pointer;pointer-events:auto;
 color:var(--view-btn-text,#d6dbff);background:var(--view-btn-bg,rgba(60,68,136,.6));border:1px solid var(--view-btn-border,rgba(140,150,255,.3));letter-spacing:0}
.lcm-lh .ty .cl:hover{color:#fff;border-color:var(--view-chip-border,rgba(160,150,255,.6))}
.lcm-lh{pointer-events:auto;cursor:grab}
.lcm-agg .core{stroke-width:calc(var(--w,1.2) * 1px * var(--sw,1));stroke-opacity:.5}
.lcm-agg .glow{stroke-width:calc(var(--w,1.8) * 3px * var(--sw,1));stroke-opacity:.12}
.lcm-agg .n{font:600 13px var(--font-ui,"Segoe UI",sans-serif);fill:var(--view-title,#e8ebff);paint-order:stroke;stroke:var(--view-bg-solid,#0b0e1b);stroke-width:4px;text-anchor:middle;dominant-baseline:middle;pointer-events:none}
.lcm-lines.many .glow{display:none}
.lcm-lines.many .lcm-e:not(.hot) .core{stroke-width:calc(1px * var(--sw,1));stroke-opacity:.38}
.lcm-lines.many .lcm-agg:not(.hot) .core{stroke-width:calc(var(--w,1.2) * 1px * var(--sw,1));stroke-opacity:.45}
.lcm-cnav{margin-left:0;display:none}
.lcm-card.exp .lcm-cnav{display:flex}
.lcm-hg.grab{opacity:1}
.lcm-hg.outer.grab{opacity:.85}
.lcm-lh.grab{opacity:1;filter:brightness(1.3)}
/* призраки: слой над картой (никого не толкают) — код вызванного метода, пузырёк вызова своего класса, вызывающие, реализации */
.lcm-rows{position:relative}
.lcm-card.exp.cs .lcm-t .tk-function{cursor:pointer}
.lcm-card.exp.cs .lcm-t .tk-function:hover{text-decoration:underline;text-decoration-color:rgba(220,220,170,.5)}
.lcm-gmark{position:absolute;pointer-events:none;border-radius:5px;border:1px solid color-mix(in srgb,var(--accent,#9b8cff) 75%,#fff);
 background:color-mix(in srgb,var(--accent,#9b8cff) 22%,transparent);box-shadow:0 0 8px color-mix(in srgb,var(--accent,#9b8cff) 45%,transparent)}
.lcm-gback{position:absolute;z-index:2;display:flex;align-items:center;justify-content:center;padding:0;box-sizing:border-box;cursor:pointer;
 border-radius:999px;color:#f4f2ff;border:1.5px solid color-mix(in srgb,var(--accent,#9b8cff) 85%,#fff);
 background:color-mix(in srgb,var(--accent,#9b8cff) 16%,#12121c);
 box-shadow:0 0 6px color-mix(in srgb,var(--accent,#9b8cff) 55%,transparent),inset 0 0 6px color-mix(in srgb,var(--accent,#9b8cff) 25%,transparent);
 transition:background .12s ease,box-shadow .12s ease}
.lcm-gback .lcm-i{width:14px;height:14px;stroke-width:2.1}
.lcm-gback:hover{background:color-mix(in srgb,var(--accent,#9b8cff) 34%,#12121c);
 box-shadow:0 0 10px color-mix(in srgb,var(--accent,#9b8cff) 75%,transparent),inset 0 0 6px color-mix(in srgb,var(--accent,#9b8cff) 35%,transparent)}
.lcm-r.gdef{background:rgba(200,205,230,.09);box-shadow:inset 3px 0 0 rgba(200,205,230,.45)}
.lcm-r.gflash{animation:lcm-gf 1.5s ease-out 1}
@keyframes lcm-gf{0%{background:rgba(230,232,255,.28)}100%{background:transparent}}
.lcm-world>.lcm-glines{z-index:7000;overflow:visible;width:1px;height:1px;pointer-events:none}
.lcm-world>.lcm-ghosts{z-index:7001;width:0;height:0}
.lcm-glines path{fill:none;vector-effect:non-scaling-stroke;stroke-linecap:round}
.lcm-glines .cn{stroke:color-mix(in srgb,var(--view-text,#dfe4ff) 70%,transparent);stroke-width:1.3}
.lcm-glines .bz{stroke:var(--accent,#9b8cff);stroke-width:2;filter:drop-shadow(0 0 3px var(--accent,#9b8cff))}
.lcm-glines .ah{fill:var(--accent,#9b8cff);stroke:none}
.lcm-glines .ah.cn{fill:color-mix(in srgb,var(--view-text,#dfe4ff) 80%,transparent)}
.lcm-glines circle{fill:var(--view-title,#f3f4ff);stroke:var(--view-bg-solid,#0b0e1b);stroke-width:1px;vector-effect:non-scaling-stroke}
.lcm-glines .gl{stroke:color-mix(in srgb,var(--accent,#9b8cff) 70%,#fff);stroke-width:1.6;filter:drop-shadow(0 0 3px color-mix(in srgb,var(--accent,#9b8cff) 60%,transparent))}
.lcm-glines circle.gl{fill:color-mix(in srgb,var(--accent,#9b8cff) 70%,#fff);stroke:var(--view-bg-solid,#0b0e1b);stroke-width:1px}
.lcm-grail{position:absolute;pointer-events:none;border-radius:0 4px 4px 0;
 background:linear-gradient(90deg,color-mix(in srgb,var(--accent,#9b8cff) 28%,transparent),color-mix(in srgb,var(--accent,#9b8cff) 9%,transparent) 140px)}
.lcm-ghosts>*{position:absolute;left:0;top:0;transform-origin:0 0;box-sizing:border-box;cursor:default;color:var(--view-text,#dfe4ff);font:13px/1.35 var(--font-ui,"Segoe UI",system-ui,sans-serif)}
.lcm-gh,.lcm-gb,.lcm-gm,.lcm-gc{background:color-mix(in srgb,var(--view-code-bg,#1e1e1e) 84%,#80869e);border:1px solid color-mix(in srgb,var(--view-text,#dfe4ff) 34%,transparent);
 box-shadow:0 12px 30px rgba(0,0,0,.5),0 0 0 1px rgba(0,0,0,.25)}
.lcm-gh{min-width:340px;max-width:640px;width:max-content;border-radius:12px;display:flex;flex-direction:column}
.lcm-gh-h{display:flex;align-items:center;gap:8px;padding:8px 8px 7px 12px;font-size:13.5px;border-bottom:1px solid color-mix(in srgb,var(--view-text,#dfe4ff) 14%,transparent)}
.lcm-gh-h .lcm-i{width:16px;height:16px;flex:none;color:var(--view-icon,#b6bdf0)}
.lcm-gh-h .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--view-sub,#aab2dc);cursor:pointer}
.lcm-gh-h .nm b{color:var(--view-title,#f3f4ff);font-weight:600}
.lcm-gh-h .nm:hover b{text-decoration:underline}
.lcm-gh-h .x{all:unset;cursor:pointer;margin-left:auto;flex:none;width:22px;height:22px;display:grid;place-items:center;border-radius:50%;font-size:15px;line-height:1;
 color:var(--view-btn-text,#c3c9f0);background:color-mix(in srgb,var(--view-text,#dfe4ff) 12%,transparent)}
.lcm-gh-h .x:hover{color:var(--view-title,#fff);background:color-mix(in srgb,var(--view-text,#dfe4ff) 24%,transparent)}
.lcm-gh .lcm-code{background:transparent;border:0;border-radius:0 0 11px 11px;max-height:${16 * ROW_H + 10}px;overflow:auto;cursor:default;user-select:text;-webkit-user-select:text}
.lcm-gh .lcm-code::-webkit-scrollbar-track,.lcm-gh .lcm-code::-webkit-scrollbar-corner{background:transparent}
.lcm-gh .lcm-code::-webkit-scrollbar-thumb{border-color:transparent;background-clip:padding-box}
.lcm-gb{display:flex;align-items:center;gap:9px;padding:4px 7px 4px 10px;border-radius:8px;white-space:nowrap;cursor:pointer;font:12.5px "Cascadia Mono",Consolas,monospace}
.lcm-gb::before{content:"";position:absolute;left:14px;top:-6px;width:10px;height:10px;transform:rotate(45deg);background:inherit;border-left:inherit;border-top:inherit}
.lcm-gb .sg{color:var(--view-title,#f3f4ff)}
.lcm-gb .ar{font-family:var(--font-ui,"Segoe UI",sans-serif);font-size:14px;color:var(--view-sub,#aab2dc)}
.lcm-gb:hover{border-color:color-mix(in srgb,var(--view-text,#dfe4ff) 70%,transparent)}
.lcm-gb:hover .ar{color:var(--view-title,#fff)}
.lcm-gb.msg{cursor:default;font:12.5px var(--font-ui,"Segoe UI",sans-serif);color:var(--view-sub,#aab2dc)}
.lcm-gm{min-width:180px;padding:4px;border-radius:10px}
.lcm-gm .hd{display:flex;align-items:center;gap:7px;padding:5px 7px 6px;font-size:13px;cursor:pointer;color:var(--view-title,#f3f4ff)}
.lcm-gm .hd span{color:var(--view-sub,#aab2dc)}
.lcm-gm .hd .lcm-i{width:15px;height:15px;flex:none;color:var(--view-icon,#b6bdf0)}
.lcm-gm .hd .lcm-i:last-child{margin-left:auto;width:14px;height:14px}
.lcm-gm.shut .ro{display:none}
.lcm-gm.shut .hd .lcm-i:last-child{transform:rotate(-90deg)}
.lcm-gm .ro{display:flex;align-items:center;gap:8px;height:27px;padding:0 9px 0 8px;border-radius:7px;cursor:pointer;white-space:nowrap;font-size:13px}
.lcm-gm .ro .lcm-i{width:15px;height:15px;flex:none;color:var(--view-icon,#b6bdf0)}
.lcm-gm .ro i{margin-left:auto;width:6px;height:6px;border-radius:50%;background:var(--accent,#9b8cff);box-shadow:0 0 5px var(--accent,#9b8cff)}
.lcm-gm .ro.on{background:color-mix(in srgb,var(--accent,#9b8cff) 30%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent,#9b8cff) 70%,transparent);color:var(--view-title,#fff)}
.lcm-gcs{width:330px;display:flex;flex-direction:column;align-items:stretch;gap:8px}
.lcm-gc{position:relative;padding:6px 10px 7px 14px;border-radius:9px;cursor:pointer;overflow:hidden}
.lcm-gc::before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--k)}
.lcm-gc:hover{border-color:color-mix(in srgb,var(--view-text,#dfe4ff) 70%,transparent)}
.lcm-gc .hd{display:flex;align-items:center;gap:7px;font-size:13px;white-space:nowrap;overflow:hidden}
.lcm-gc .hd .lcm-i{width:15px;height:15px;flex:none;color:var(--k)}
.lcm-gc .hd b{color:var(--view-title,#f3f4ff);font-weight:600}
.lcm-gc .hd span{color:var(--view-sub,#aab2dc);overflow:hidden;text-overflow:ellipsis}
.lcm-gc .cd{margin-top:4px;font:12px/17px "Cascadia Mono",Consolas,monospace;color:var(--view-text,#d4d4d4);white-space:pre;overflow:hidden}
.lcm-gc .cd .lcm-t{padding:0}
.lcm-gc .gcall{border-radius:4px;padding:0 2px;margin:0 -2px;background:color-mix(in srgb,var(--accent,#9b8cff) 28%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent,#9b8cff) 65%,transparent)}
.lcm-gp{all:unset;align-self:center;cursor:pointer;display:flex;align-items:center;gap:6px;padding:5px 14px 5px 10px;border-radius:999px;font-size:13px;
 color:var(--view-btn-text,#d6dbff);background:color-mix(in srgb,var(--view-code-bg,#1e1e1e) 84%,#80869e);border:1px solid color-mix(in srgb,var(--view-text,#dfe4ff) 34%,transparent)}
.lcm-gp .lcm-i{width:15px;height:15px}
.lcm-gp.up .lcm-i{transform:rotate(180deg)}
.lcm-gp:hover{color:var(--view-title,#fff);border-color:color-mix(in srgb,var(--view-text,#dfe4ff) 70%,transparent)}
/* рассказ: главы, связи рассказа (скобки у строк кода, кривые с подписями), заметки; при связях рассказа автосвязи
   карты не рисуются. Раскрытая карточка — над слоем рассказа, над ней — только её связи и заметки (слой .top). */
.lcm-lines.story{display:none}
.lcm-world>.lcm-sl{z-index:5500;overflow:visible;width:1px;height:1px;pointer-events:none}
.lcm-world>.lcm-sx{z-index:5600;width:0;height:0;pointer-events:none}
.lcm-world>.lcm-sl.top{z-index:5900}
.lcm-world>.lcm-sx.top{z-index:5950}
.lcm-sl path{fill:none;stroke-linecap:round;stroke-linejoin:round}
.lcm-sl .cs{stroke:rgba(0,0,0,.5);stroke-width:calc(3.6px * var(--sw,1))}
.lcm-sl .co{stroke:var(--view-story,#ffd25a);stroke-width:calc(1.6px * var(--sw,1))}
.lcm-sl .gl{stroke:var(--view-story,#ffd25a);stroke-opacity:.2;stroke-width:calc(7px * var(--sw,1))}
.lcm-sl .nc{stroke:var(--view-story,#ffd25a);stroke-width:calc(1.1px * var(--sw,1));stroke-dasharray:calc(3px * var(--sw,1)) calc(3px * var(--sw,1))}
.lcm-sl .ah{fill:var(--view-story,#ffd25a);stroke:rgba(0,0,0,.5);stroke-width:calc(.8px * var(--sw,1))}
.lcm-sl .dt{fill:var(--view-story,#ffd25a);stroke:rgba(0,0,0,.55);stroke-width:calc(.8px * var(--sw,1))}
.lcm-sl .flow{opacity:.2}
.lcm-sl .flow path{stroke:var(--view-title,#e8ebff)}
.lcm-sl .flow .hd{fill:var(--view-title,#e8ebff);stroke:none}
.lcm-sl .fl{stroke:var(--view-title,#e8ebff);stroke-opacity:.5;stroke-width:calc(1.3px * var(--sw,1));stroke-dasharray:calc(1px * var(--sw,1)) calc(7px * var(--sw,1))}
.lcm-sx>*{position:absolute;left:0;top:0;transform-origin:0 0;box-sizing:border-box;font:600 12.5px/1.3 var(--font-ui,"Segoe UI",system-ui,sans-serif)}
.lcm-sp{padding:3px 10px 4px 9px;border-radius:999px;white-space:nowrap;max-width:300px;overflow:hidden;text-overflow:ellipsis;color:var(--view-title,#f3f4ff);
 background:color-mix(in srgb,var(--view-bg-solid,#0b0e1b) 90%,transparent);border:1.5px solid var(--view-story,#ffd25a);box-shadow:0 2px 10px rgba(0,0,0,.35)}
.lcm-sp::before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;margin:0 6px 1px 0;background:var(--view-story,#ffd25a);vertical-align:middle}
.lcm-sp.next{font-size:15px;font-weight:600;padding:5px 15px 6px;border:1px solid color-mix(in srgb,var(--view-title,#e8ebff) 30%,transparent);
 white-space:normal;width:max-content;max-width:240px;text-align:center;color:var(--view-title,#f3f4ff);background:color-mix(in srgb,var(--view-bg-solid,#0b0e1b) 80%,transparent)}
.lcm-sp.next::before{display:none}
.lcm-sn{width:max-content;max-width:${NOTE_W}px;padding:7px 11px 8px 12px;border-radius:10px;white-space:normal;font-weight:500;font-size:13px;line-height:1.4;
 color:var(--view-title,#f3f4ff);background:color-mix(in srgb,var(--view-bg-solid,#0b0e1b) 93%,transparent);border:1px solid color-mix(in srgb,var(--view-story,#ffd25a) 55%,transparent);
 box-shadow:inset 3px 0 0 var(--view-story,#ffd25a),0 6px 18px rgba(0,0,0,.4)}
.lcm-world>.lcm-sx .lcm-sn{pointer-events:auto;cursor:pointer}
.lcm-sn.k{border-color:color-mix(in srgb,var(--nk) 70%,transparent);background:color-mix(in srgb,var(--nk) 14%,color-mix(in srgb,var(--view-bg-solid,#0b0e1b) 93%,transparent));
 box-shadow:inset 3px 0 0 var(--nk),0 6px 18px rgba(0,0,0,.4)}
.lcm-sn.k::before{content:attr(data-k);display:block;margin-bottom:2px;font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--nk)}
.lcm-lh .stp{flex:none;display:grid;place-items:center;min-width:28px;height:28px;padding:0 4px;box-sizing:border-box;border-radius:14px;font-size:16px;font-weight:800;letter-spacing:0;
 color:#0b0e1b;background:color-mix(in srgb,var(--lg) 75%,#fff);box-shadow:0 0 14px color-mix(in srgb,var(--lg) 60%,transparent)}
.lcm-lh .cap{flex:none;white-space:normal;font-size:17px;line-height:22px;margin-top:5px;color:var(--view-sub,#b4bce2);text-shadow:0 1px 3px rgba(0,0,0,.5)}
.lcm-probe{visibility:hidden;pointer-events:none;height:auto!important}
`;
function injectCss() {
  let st = document.getElementById('lcm-css');
  if (!st) { st = document.createElement('style'); st.id = 'lcm-css'; document.head.appendChild(st); }
  st.textContent = CSS;
}

const TEMPLATE = () => `
<div class="lcm-head">
  <div class="lcm-logo">${ICON.stack}</div>
  <div><div class="lcm-title">${T('mv.title')}</div><div class="lcm-sub"></div></div>
  <button class="lcm-ib lcm-fit" title="${T('mv.fit')}">${ICON.target}</button>
</div>
<div class="lcm-stage">
  <div class="lcm-back"><div class="lcm-shine"><div class="lcm-sh-m"><div class="lcm-sh-c"><div class="lcm-halos"><div class="lcm-hroot"></div></div></div></div></div><div class="lcm-htitles"></div></div>
  <div class="lcm-world">
    <svg class="lcm-lines"><g class="lcm-gs"></g><g class="lcm-ge"></g></svg>
    <div class="lcm-items"></div>
    <svg class="lcm-sl"></svg>
    <div class="lcm-sx"></div>
    <svg class="lcm-sl top"></svg>
    <div class="lcm-sx top"></div>
    <svg class="lcm-glines"></svg>
    <div class="lcm-ghosts"></div>
  </div>
  <div class="lcm-pop-dim" hidden></div>
  <div class="lcm-pop" hidden>
    <div class="lcm-ph"><span class="sw"></span><b></b><span class="ty"></span>
      <div class="lcm-nav"><button class="pv" title="${T('mv.prev')}">‹</button><span class="ct"></span><button class="nx" title="${T('mv.next')}">›</button></div></div>
    <div class="lcm-code"></div>
  </div>
  <div class="lcm-legend min"></div>
  <div class="lcm-warn" hidden></div>
  <div class="lcm-tip"></div>
</div>`;

function render(el, graph, studio) {
  injectCss();
  studio = Object.assign({ select() {}, open() {}, ask() {} }, studio || {});
  if (typeof studio.t === 'function') T = studio.t;
  el.classList.add('lcm-root');
  el.innerHTML = TEMPLATE();
  const $ = s => el.querySelector(s);
  const stage = $('.lcm-stage'), world = $('.lcm-world'), itemsL = $('.lcm-items'), back = $('.lcm-back');
  const haloRoot = $('.lcm-hroot'), haloTitles = $('.lcm-htitles'), halosEl = $('.lcm-halos');
  let haloCam = null;                                         // камера последней отрисовки облаков (renderHalos)
  // блик по облакам — один проход, когда появилась новая группа (не бесконечно: тот держал видеокарту занятой)
  const shineEl = $('.lcm-shine');
  let haloSig = '';
  shineEl.addEventListener('animationend', () => shineEl.classList.remove('run'));
  function shineOnce() {                                     // идёт — с начала (без чтения раскладки), нет — запустить
    if (shineEl.classList.contains('run')) { for (const a of shineEl.getAnimations({ subtree: true })) a.currentTime = 0; return; }
    shineEl.classList.add('run');
  }
  const svg = $('.lcm-lines'), gS = $('.lcm-gs'), gE = $('.lcm-ge');
  const tip = $('.lcm-tip'), legend = $('.lcm-legend'), subEl = $('.lcm-sub'), titleEl = $('.lcm-title');
  const fitBtn = $('.lcm-fit'), slot = studio.head;
  if (slot) {                                                 // шапка рамки: сводка и «показать всё» — туда, своей шапки нет
    fitBtn.className = 'ic lcm-fit';
    slot.replaceChildren(subEl, fitBtn);
    $('.lcm-head').remove();
  }
  const popDim = $('.lcm-pop-dim'), pop = $('.lcm-pop'), popCode = pop.querySelector('.lcm-code'), popCt = pop.querySelector('.ct');
  const UID = 'lcm' + (++instSeq);                          // id фильтров — свои у каждого экземпляра вида
  const warnEl = $('.lcm-warn');
  // Лимит карточек кода: больше — группы схлопнуты. Окно может передать свой (настройка), иначе 30.
  const limitOf = () => {
    let v;
    try { v = typeof studio.setting === 'function' ? studio.setting('mapCardLimit') : studio.mapCardLimit; } catch (_) { v = undefined; }
    v = Number(v);
    return isFinite(v) && v >= 1 ? Math.round(v) : CARD_LIMIT;
  };

  const S = { g: null, nodes: new Map(), order: [], orderIx: new Map(), edges: [], marks: new Map(), items: new Map(), selected: null,
    layerRoots: [], hover: null, halo: new Map(), pins: {}, limit: limitOf(), collapseOn: false, open: new Set(), shut: new Set(),
    clusters: new Map(), roots: [], nodeCl: new Map(), kidsOf: new Map(), vedges: [], nCode: 0,
    folds: {}, foldOf: new Map(), dropCheck: null, piles: new Map(), pileOf: new Map(),
    story: [], links: [], notes: [], chOn: false, storyOn: false, ali: x => x };
  let foldSeq = 0;
  S.seen = new Set();                                         // облака ассетов, уже показанные хоть раз
  // экран = мир * z + (x, y); tx/ty — плавный перелёт; zT — целевой масштаб колеса, (ax, ay) — его точка на экране,
  // (wx, wy) — точка мира под ней; vx/vy — инерция сдвига (px/мс)
  const cam = { x: 0, y: 0, z: 1, zT: 1, tx: null, ty: null, vx: 0, vy: 0, ax: null, ay: null, wx: 0, wy: 0 };
  let vw = stage.clientWidth || 1, vh = stage.clientHeight || 1;
  let raf = 0, lastT = 0, destroyed = false, drag = null, mouse = null, overNote = false, noteIt = null, legendOpen = false, popItem = null, popTok = null, popBlocks = [], popIdx = 0;
  const pool = new Map();
  let G = null, gSeq = 0;                                   // призраки: открытый набор (см. «призраки» ниже), счётчик запросов
  let BK = null;                                            // «назад» после перехода к определению (showBack)
  let used = null;

  // ---------- данные ----------
  const isBoxKind = k => k === 'class' || k === 'method';   // group — не плашка, а бабл задней плоскости (слой)
  const markOf = name => S.marks.get(name) || { name, color: '#8a8fb5', title: '' };
  const isAssetFile = f => !!f && !CODE_EXT.has(extOf(f));
  function moduleOf(id) {
    let n = S.nodes.get(id), guard = 0;
    while (n && n.kind !== 'module' && guard++ < 32) n = S.nodes.get(n.parent);
    return n && n.kind === 'module' ? n : null;
  }
  function itemKind(d) {
    if (d.kind === 'module') return null;
    if (isBoxKind(d.kind)) return 'chip';
    if (d.kind === 'change') return isAssetFile(d.file) ? 'asset' : 'code';
    return null;
  }

  // Данные → кластеры (группы Claude, папки, автогруппы) → «материализованные» пузыри: в DOM только карточки раскрытых
  // групп и плашки схлопнутых. При большом числе карточек кода (больше лимита) группы по умолчанию схлопнуты.
  function ingest(g, animate) {
    S.g = g;
    S.marks = new Map((g.marks || []).map(m => [m.name, m]));
    S.nodes = new Map((g.nodes || []).filter(n => n && n.id != null).map(n => [n.id, n]));
    S.edges = (g.edges || []).slice();
    joinFiles();
    readStory(g);
    S.order = [...S.nodes.keys()];
    S.orderIx = new Map(S.order.map((id, i) => [id, i]));
    buildClusters();
    materialize(animate);
    updateHeader();
    buildLegend();
  }
  // Одно окно на файл: правки одного файла кода (по методам) — одна карточка с общим списком кусков; её блоки
  // («‹ 1 из N ›») — сплошные куски изменений, заголовок — файл и изменённые места. Плашек классов нет: карточка
  // висит прямо на папке. Файл .meta изменённого ассета (или кода) — метка на его карточке, без своей карточки.
  // id карточки — id первой правки файла; связи и состав групп переводятся на него.
  function joinFiles() {
    const N = S.nodes, alias = new Map(), kids = new Map(), byKey = new Map();
    for (const d of N.values()) if (d.kind === 'change') {
      if (d.parent != null) { if (!kids.has(d.parent)) kids.set(d.parent, []); kids.get(d.parent).push(d.id); }
      if (!d.file || isAssetFile(d.file)) continue;
      const solo = Array.isArray(d.range) || (d.snippet && d.snippet.length && !(d.hunks && d.hunks.length));
      const k = solo ? 'x|' + d.id : normPath(d.file) + '|' + (d.status || '') + '|' + (d.rev || '');
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(d);
    }
    const firstAt = d => { const h = d.hunks || []; return h.length ? Math.min(...h.map(x => x.at || 0)) : d.line || 0; };
    for (const list of byKey.values()) {
      const d0 = list[0], m = moduleOf(d0.id), parts = list.slice().sort((a, b) => firstAt(a) - firstAt(b));
      const file = basename(d0.file);
      const inCls = parts.filter(d => d.label && d.label !== file), clsN = new Set(inCls.map(d => d.parent)).size;
      const place = d => {
        const lb = String(d.label || ''), p = N.get(d.parent);
        if (!lb || lb === file) return T('mv.outsideClass');
        return clsN === 1 && p && p.label && lb.startsWith(p.label + '.') ? lb.slice(p.label.length + 1) : lb;
      };
      const places = [...new Set(parts.map(place))];
      const whys = [...new Set(parts.filter(d => d.why).map(d => d.why))];
      const hunks = parts.flatMap(d => d.hunks || []).sort((a, b) => (a.at || 0) - (b.at || 0));
      const marks = [...new Set(parts.flatMap(d => d.marks || []))];
      const j = Object.assign({}, d0, { parent: m ? m.id : null, label: file + ' · ' + places.join(', '), line: parts[0].line || d0.line, _places: places, _parts: list.length });
      if (hunks.length) j.hunks = hunks;
      if (marks.length) j.marks = marks;
      if (whys.length) j.why = whys.length > 1 ? parts.filter(d => d.why).map(d => place(d) + ': ' + d.why).join(' · ') : whys[0];
      for (const d of list) { alias.set(d.id, d0.id); if (d !== d0) N.delete(d.id); }
      N.set(d0.id, j);
    }
    const byPath = new Map();
    for (const d of N.values()) if (d.kind === 'change' && d.file) byPath.set(normPath(d.file), d.id);
    for (const d of [...N.values()]) if (d.kind === 'change' && d.file && extOf(d.file) === 'meta') {
      const host = byPath.get(normPath(d.file).slice(0, -5)), h = host && N.get(host);
      if (!h || h === d || extOf(h.file) === 'meta') continue;
      N.set(host, Object.assign({}, h, { _meta: d }));
      N.delete(d.id);
      alias.set(d.id, host);
    }
    const ali = id => alias.get(id) || (kids.has(id) ? alias.get(kids.get(id)[0]) || kids.get(id)[0] : id);
    S.ali = ali;
    for (const d of [...N.values()]) if (d.kind === 'group' && Array.isArray(d.children))
      N.set(d.id, Object.assign({}, d, { children: [...new Set(d.children.flatMap(c => kids.has(c) ? kids.get(c).map(ali) : [ali(c)]))] }));
    // Связи внутри одного файла (метод → метод того же файла) линией не нарисовать — их число пишется на карточке.
    const seenE = new Set(), seenI = new Set(), inner = new Map();
    S.edges = S.edges.map(e => {
      const x = Object.assign({}, e, { from: ali(e.from), to: ali(e.to) });
      const k = e.from + '>' + e.to + ':' + (e.kind || '');
      if (x.from === x.to && e.from !== e.to && !seenI.has(k)) {
        seenI.add(k);
        const v = inner.get(x.from) || { n: 0, kinds: new Set() };
        v.n++; v.kinds.add(e.kind || '');
        inner.set(x.from, v);
      }
      return x;
    }).filter(e => {
      const k = e.from + '>' + e.to + ':' + (e.kind || '');
      return e.from !== e.to && !seenE.has(k) && seenE.add(k);
    });
    for (const [id, v] of inner) { const d = N.get(id); if (d) N.set(id, Object.assign({}, d, { _inner: v })); }
  }
  // Рассказ: главы (порядок чтения), связи рассказа и заметки. id правок — через склейку файлов (одна карточка на файл);
  // карточка — не больше чем в одной главе (первая по порядку); глава без карточек на карте — не глава.
  function readStory(g) {
    const card = id => { const d = id != null && S.nodes.get(S.ali(id)); return d && d.kind === 'change' ? d.id : null; };
    const lines = l => {
      if (!Array.isArray(l) || l.length < 2) return null;
      const a = Math.round(+l[0]), b = Math.round(+l[1]);
      return isFinite(a) && isFinite(b) && a > 0 && b > 0 ? [Math.min(a, b), Math.max(a, b)] : null;
    };
    const seen = new Set();
    S.story = (Array.isArray(g.story) ? g.story : []).filter(c => c && Array.isArray(c.cards))
      .map((c, i) => ({ id: String(c.id != null ? c.id : 's:' + (i + 1)), step: isFinite(+c.step) && c.step != null ? +c.step : i + 1, title: String(c.title || ''),
        caption: c.caption ? String(c.caption) : '', next: c.next ? String(c.next) : '', cards: c.cards.map(card).filter(Boolean) }))
      .sort((a, b) => a.step - b.step);
    for (const c of S.story) c.cards = c.cards.filter(id => !seen.has(id) && seen.add(id));
    S.story = S.story.filter(c => c.cards.length);
    const end = e => e && card(e.id) ? { id: card(e.id), lines: lines(e.lines) } : null;
    S.links = (Array.isArray(g.links) ? g.links : []).map((l, i) => l && { id: String(l.id != null ? l.id : 'k' + i), from: end(l.from), to: end(l.to), label: l.label ? String(l.label) : '' })
      .filter(l => l && l.from && l.to);
    S.notes = (Array.isArray(g.notes) ? g.notes : []).map((n, i) => n && { id: String(n.id != null ? n.id : 'n' + i), card: card(n.card), lines: lines(n.lines), text: String(n.text || ''),
                                                                         kind: n.kind === 'issue' || n.kind === 'doubt' ? n.kind : null, mark: n.mark ? String(n.mark) : null })
      .filter(n => n && n.card && n.text);
    S.chOn = S.story.length > 0;
    S.storyOn = S.chOn || S.links.length > 0 || S.notes.length > 0;
    // главы сменились (Claude разложил рассказ заново) — карта раскладывается целиком, см. layoutHomes
    const sig = S.story.length ? JSON.stringify(S.story.map(c => [c.id, c.cards])) : '';
    if (S.storySig !== undefined && sig !== S.storySig) S.relayout = true;
    S.storySig = sig;
  }
  // Свёрнута ли группа по умолчанию: много карточек — да (кроме глав рассказа и их кусков: они всегда раскрыты).
  const shutByDefault = cl => S.collapseOn && !cl.story;
  const isOpen = cl => shutByDefault(cl) ? S.open.has(cl.id) : !S.shut.has(cl.id);

  function buildClusters() {
    const N = S.nodes, changes = [];
    S.kidsOf = new Map();                                       // класс/метод → его правки
    for (const d of N.values()) if (d.kind === 'change') {
      changes.push(d);
      if (!S.kidsOf.has(d.parent)) S.kidsOf.set(d.parent, []);
      S.kidsOf.get(d.parent).push(d.id);
    }
    const nCode = changes.filter(d => !isAssetFile(d.file)).length;
    S.nCode = nCode;
    // рассказ: карточки глав уходят из обычной раскладки; свёрнутость по лимиту — только у остальных
    const chOf = new Map();
    if (S.chOn) for (const ch of S.story) for (const id of ch.cards) chOf.set(id, ch);
    S.collapseOn = (S.chOn ? changes.filter(d => !isAssetFile(d.file) && !chOf.has(d.id)).length : nCode) > S.limit;
    // группы Claude (узлы group): вложенность только через parent
    const LD = S.order.map(id => N.get(id)).filter(d => d.kind === 'group');
    const lids = new Set(LD.map(d => d.id)), upOf = new Map();
    for (const d of LD) {
      let p = lids.has(d.parent) && d.parent !== d.id ? d.parent : null;
      for (let q = p, n = 0; q && n < 64; q = lids.has(q) ? N.get(q).parent : null, n++) if (q === d.id) { p = null; break; }
      upOf.set(d.id, p);
    }
    const isIn = (inner, outer) => { for (let q = upOf.get(inner), n = 0; q && n < 64; q = upOf.get(q), n++) if (q === outer) return true; return false; };
    const layerOf = new Map();
    for (const d of LD) for (const cid of d.children || []) {
      const one = N.get(cid);
      const ids = one && one.kind === 'change' ? [cid] : S.kidsOf.get(cid) || [];
      for (const id of ids) if (!layerOf.has(id) || isIn(d.id, layerOf.get(id))) layerOf.set(id, d.id);
    }
    const C = new Map();
    let roots = [];
    const mk = (id, o) => { const cl = Object.assign({ id, kids: [], nodes: [], parent: null }, o); C.set(id, cl); return cl; };
    let ci = 0;
    for (const d of LD) mk('l:' + d.id, { kind: 'layer', d, label: d.label || '', type: d.type, color: /^#[0-9a-f]{3,8}$/i.test(d.color || '') ? d.color : GROUP_COLORS[ci++ % GROUP_COLORS.length] });
    for (const d of LD) { const cl = C.get('l:' + d.id), up = upOf.get(d.id); if (up) { cl.parent = C.get('l:' + up); cl.parent.kids.push(cl); } else roots.push(cl); }
    const rest = [];
    for (const d of changes) { if (chOf.has(d.id)) continue; const l = layerOf.get(d.id); if (l) C.get('l:' + l).nodes.push(d.id); else rest.push(d); }
    const code = rest.filter(d => !isAssetFile(d.file)), assets = rest.filter(d => isAssetFile(d.file));
    const assetsByType = list => { const m = new Map(); for (const d of list) { const k = assetType(d.file)[0]; if (!m.has(k)) m.set(k, []); m.get(k).push(d.id); } return m; };
    // Пачки: ассеты одного типа из одной папки (не меньше PILE_MIN) — одна карточка со списком файлов. id — тип + папка.
    S.piles = new Map(); S.pileOf = new Map();
    {
      const by = new Map();
      for (const d of assets) {
        const f = String(d.file).replace(/\\/g, '/'), i = f.lastIndexOf('/'), dir = i < 0 ? '' : f.slice(0, i), k = assetType(d.file)[0] + '|' + normPath(dir);
        if (!by.has(k)) by.set(k, { dir, ids: [] });
        by.get(k).ids.push(d.id);
      }
      for (const [k, g] of by) if (g.ids.length >= PILE_MIN) {
        const pid = 'k:' + k;
        S.piles.set(pid, { id: pid, dir: g.dir });
        for (const id of g.ids) S.pileOf.set(id, pid);
      }
    }
    if (!S.collapseOn) {                                          // немного правок: папки (модули) и кучка ассетов, как раньше
      const byMod = new Map();
      for (const d of code) { const m = moduleOf(d.id), k = m ? m.id : '__loose'; if (!byMod.has(k)) byMod.set(k, []); byMod.get(k).push(d.id); }
      for (const [k, ids] of byMod) { const m = N.get(k); roots.push(Object.assign(mk('m:' + k, { kind: 'module', label: m ? m.label : T('mv.other'), color: FOLDER_HALO }), { nodes: ids })); }
      for (const [tk, ids] of assetsByType(assets)) roots.push(Object.assign(mk('a:assets/' + tk, { kind: 'assets', label: T(tk), color: assetType(S.nodes.get(ids[0]).file)[1] }), { nodes: ids }));
    } else {                                                      // автогруппы: папки по уровням пути, пока в группе не станет ≤ лимита
      const trie = { name: '', files: [], subs: new Map() };
      for (const d of code) {
        const parts = normPath(d.file || '').split('/').filter(Boolean);
        parts.pop();
        let t = trie;
        for (const p of parts) { if (!t.subs.has(p)) t.subs.set(p, { name: p, files: [], subs: new Map() }); t = t.subs.get(p); }
        t.files.push(d.id);
      }
      const count = t => t.n ?? (t.n = t.files.length + [...t.subs.values()].reduce((s, u) => s + count(u), 0));
      const all = t => t.files.concat(...[...t.subs.values()].map(all));
      const chunk = (cl, ids, label) => {
        const units = [], at = new Map();                       // пачка — одна единица, не делится между кусками
        for (const id of ids) {
          const p = S.pileOf.get(id);
          if (p && at.has(p)) { at.get(p).push(id); continue; }
          const u = [id];
          if (p) at.set(p, u);
          units.push(u);
        }
        if (units.length <= S.limit) { cl.nodes.push(...ids); return; }
        const k = Math.ceil(units.length / S.limit);
        for (let i = 0; i < k; i++) {
          const sub = mk(cl.id + '#' + i, { kind: 'auto', label: `${label} · ${i + 1}/${k}`, color: cl.color, parent: cl });
          sub.nodes = units.slice(i * S.limit, (i + 1) * S.limit).flat();
          cl.kids.push(sub);
        }
      };
      const build = (t, path, label, parent) => {
        while (!t.files.length && t.subs.size === 1) { t = [...t.subs.values()][0]; path += '/' + t.name; label = label ? label + '/' + t.name : t.name; }
        const cl = mk('a:' + path, { kind: 'auto', label: label || '/', color: FOLDER_HALO, parent });
        if (count(t) <= S.limit) cl.nodes = all(t);
        else {
          for (const u of t.subs.values()) cl.kids.push(build(u, path + '/' + u.name, u.name, cl));
          chunk(cl, t.files, label || '/');
        }
        return cl;
      };
      let top = trie;
      while (!top.files.length && top.subs.size === 1) top = [...top.subs.values()][0];
      if (code.length) {
        if (count(top) <= S.limit || (!top.subs.size)) { const cl = build(top, top.name, top.name, null); roots.push(cl); }
        else {
          for (const u of top.subs.values()) roots.push(build(u, u.name, u.name, null));
          if (top.files.length) { const cl = mk('a:./' + top.name, { kind: 'auto', label: top.name || '/', color: FOLDER_HALO }); chunk(cl, top.files, top.name || '/'); roots.push(cl); }
        }
      }
      for (const [tk, ids] of assetsByType(assets)) {             // ассеты — по облаку на тип
        const cl = mk('a:assets/' + tk, { kind: 'assets', label: T(tk), color: assetType(S.nodes.get(ids[0]).file)[1] });
        chunk(cl, ids, T(tk));
        roots.push(cl);
      }
    }
    // Облако типа ассетов больше ASSET_FOLD карточек при первом показе свёрнуто; дальше — как оставил пользователь.
    const assetFold = list => { for (const cl of list) if (cl.kind === 'assets' && !S.seen.has(cl.id)) { S.seen.add(cl.id); if (totOf(cl.nodes).n + cl.kids.reduce((s, k) => s + k.nodes.length, 0) > ASSET_FOLD) S.shut.add(cl.id); } };
    assetFold(roots);
    // Рассказ: верхний уровень — главы в порядке чтения; внутри главы — обычные куски (группа Claude, папка, тип
    // ассетов), один кусок — без своего облака (его имя — пометкой у главы). Остальное — последним блоком «Прочее».
    if (S.chOn) {
      const prune = list => list.filter(cl => { cl.kids = prune(cl.kids); return cl.nodes.length || cl.kids.length; });
      const restRoots = prune(roots);
      roots = S.story.map((ch, i) => {
        const cl = mk('ch:' + ch.id, { kind: 'chapter', story: true, ch, label: ch.title || '#' + ch.step, color: GROUP_COLORS[i % GROUP_COLORS.length] });
        const subs = new Map();
        for (const id of ch.cards) {
          const d = N.get(id);
          let key, o;
          if (isAssetFile(d.file)) { const t = assetType(d.file); key = 'a:' + t[0]; o = { kind: 'assets', label: T(t[0]), color: t[1] }; }
          else if (layerOf.has(id)) { const L = N.get(layerOf.get(id)), lc = C.get('l:' + L.id); key = 'l:' + L.id; o = { kind: 'layer', d: L, label: L.label || '', type: L.type, color: lc ? lc.color : FOLDER_HALO }; }
          else { const m = moduleOf(id); key = 'm:' + (m ? m.id : '__loose'); o = { kind: 'module', label: m ? m.label : T('mv.other'), color: FOLDER_HALO }; }
          if (!subs.has(key)) subs.set(key, { o, ids: [] });
          subs.get(key).ids.push(id);
        }
        if (subs.size === 1) { const s = [...subs.values()][0]; cl.nodes = s.ids; cl.note = s.o.label; }
        else for (const [key, s] of subs) { const sub = mk(cl.id + '/' + key, Object.assign({ story: true, parent: cl }, s.o)); sub.nodes = s.ids; cl.kids.push(sub); }
        return cl;
      });
      if (restRoots.length) {
        const rc = mk('ch:rest', { kind: 'chapter', story: true, rest: true, label: T('mv.other'), color: FOLDER_HALO });
        for (const r of restRoots) { r.parent = rc; rc.kids.push(r); }
        roots.push(rc);
      }
    }
    // глубина, итоги (файлы, +/−, статусы) — для плашек
    const sum = (cl, depth) => {
      cl.depth = depth;
      const t = totOf(cl.nodes);
      for (const id of cl.nodes) S.nodeCl.set(id, cl);
      for (const k of cl.kids) { const u = sum(k, depth + 1); for (const key in t) t[key] += u[key]; }
      cl.tot = t;
      return t;
    };
    S.nodeCl = new Map();
    for (const cl of roots) sum(cl, 0);
    S.clusters = C;
    S.roots = roots;
    S.layerRoots = [...C.values()].filter(cl => cl.kind === 'layer' && cl.tot && cl.tot.n);
  }

  // Итоги по правкам (файлы, +/−, статусы) — для плашек групп и свёрнутых кусков.
  function totOf(ids) {
    const t = { n: 0, code: 0, add: 0, del: 0, new: 0, mod: 0, gone: 0 };
    for (const id of ids) {
      const d = S.nodes.get(id);
      if (!d) continue;
      const df = diffOf(d), [a, r] = counts(df.hunks), fs = fileStateOf(d, df);
      t.n++; if (!isAssetFile(d.file)) t.code += d._parts || 1; t.add += a; t.del += r; t[fs === 'del' ? 'gone' : fs]++;
    }
    return t;
  }
  // Свёрнутые куски (folds): кусок облака группы, свёрнутый «−» у его заголовка, — одна плашка со своим числом
  // карточек; остальные куски той же группы живут сами по себе. { id: { cl: id группы, ids: [id правок] } }.
  // Итоги куска облака: его карточки, свёрнутые куски и схлопнутые подгруппы внутри.
  // Карточка файла (кода, ассета) или пачка — и правки, что за ней стоят.
  const isFileItem = i => i.kind === 'code' || i.kind === 'asset' || i.kind === 'pile';
  const idsOf = i => i.kind === 'pile' ? i.ids || [] : [i.d.id];
  function pieceTot(items) {
    const t = { n: 0, code: 0, add: 0, del: 0, new: 0, mod: 0, gone: 0 };
    for (const i of items) {
      if (i.dying) continue;
      const u = i.kind === 'plate' ? i.tot || i.cl.tot : isFileItem(i) ? (i._tot || (i._tot = totOf(idsOf(i)))) : null;
      if (u) for (const k in t) t[k] += u[k];
    }
    return t;
  }
  function syncFolds() {
    S.foldOf = new Map();
    for (const [fid, f] of Object.entries(S.folds)) {
      f.ids = (f.ids || []).filter(id => { const d = S.nodes.get(id); return d && d.kind === 'change' && !S.foldOf.has(id); });
      if (!S.clusters.has(f.cl) && f.ids.length) { const c = S.nodeCl.get(f.ids[0]); if (c) f.cl = c.id; }
      if (!f.ids.length || !S.clusters.has(f.cl)) { delete S.folds[fid]; continue; }
      for (const id of f.ids) S.foldOf.set(id, fid);
    }
  }
  // Какие пузыри нужны сейчас: карточки раскрытых групп (+ плашки их классов), плашки схлопнутых групп и свёрнутых кусков.
  function materialize(animate) {
    syncFolds();
    const want = new Map(), foldsByCl = new Map();
    for (const [fid, f] of Object.entries(S.folds)) { if (!foldsByCl.has(f.cl)) foldsByCl.set(f.cl, []); foldsByCl.get(f.cl).push(fid); }
    const walk = cl => {
      if (!isOpen(cl)) { want.set('p:' + cl.id, { kind: 'plate', d: { id: 'p:' + cl.id, label: cl.label }, cl }); return; }
      for (const id of cl.nodes) {
        if (S.foldOf.has(id)) continue;
        const pid = S.pileOf.get(id);
        if (pid) { if (!want.has(pid)) want.set(pid, { kind: 'pile', cl, ids: [] }); want.get(pid).ids.push(id); continue; }
        const d = S.nodes.get(id); want.set(id, { kind: itemKind(d), d, cl });
      }
      for (const fid of foldsByCl.get(cl.id) || []) want.set('f:' + fid, { kind: 'plate', d: { id: 'f:' + fid, label: cl.label }, cl, fold: fid, tot: totOf(S.folds[fid].ids) });
      for (const k of cl.kids) walk(k);
    };
    for (const cl of S.roots) walk(cl);
    for (const [pid, w] of want) if (w.kind === 'pile') {         // строки пачки: изменён, новый, удалён; имена — с числами по-человечески
      const rank = id => { const m = S.nodes.get(id), fs = fileStateOf(m, diffOf(m)); return fs === 'mod' ? 0 : fs === 'new' ? 1 : 2; };
      const rk = new Map(w.ids.map(id => [id, rank(id)]));
      w.ids.sort((a, b) => rk.get(a) - rk.get(b) || NAT.compare(basename(S.nodes.get(a).file), basename(S.nodes.get(b).file)));
      const P = S.piles.get(pid), dir = P ? P.dir : '';
      w.d = { id: pid, label: basename(dir) || '/', dir, file: S.nodes.get(w.ids[0]).file, ids: w.ids };
    }
    for (const [, w] of [...want]) if (w.kind === 'code') {
      const p = S.nodes.get(w.d.parent);
      if (p && isBoxKind(p.kind) && !want.has(p.id)) want.set(p.id, { kind: 'chip', d: p, cl: w.cl });
    }
    const changed = [];
    for (const [id, w] of want) {
      let it = S.items.get(id);
      if (!it) {
        it = { id, kind: w.kind, d: w.d, el: null, w: 0, h: 0, x: 0, y: 0, hx: 0, hy: 0, s: 0, sT: 1, o: 0, oT: 1, exp: false, expS: 1, born: !!animate, dying: false, sig: null, vis: true,
          pin: null, held: false, fling: false, vx: 0, vy: 0, chain: null };
        S.items.set(id, it);
        createEl(it);
        const p = S.pins[id];
        if (Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])) { it.pin = [+p[0], +p[1]]; it.el.classList.add('pinned'); }
      } else { if (it.dying) it.placed = false; it.dying = false; it.oT = 1; }   // вернулся — встанет заново, где нужно
      it.d = w.d; it.kind = w.kind; it.cl = w.cl; it.fold = w.fold || null; it.tot = w.tot || null; it.ids = w.ids || null;
      const sig = w.kind === 'plate' ? JSON.stringify([w.cl.label, w.tot || w.cl.tot, w.cl.kind, w.cl.type])
        : w.kind === 'pile' ? JSON.stringify([w.d, w.ids.map(id => S.nodes.get(id))])
        : JSON.stringify(w.d) + '|' + JSON.stringify((w.d.marks || []).map(markOf));
      if (sig !== it.sig) {
        it.sig = sig; it._tot = null; fill(it); it.codeReq = false; changed.push(it);
        if (it.kind === 'pile' && popItem === it && !it.ids.includes(it.row)) closePop();   // файл ушёл из пачки — его диф закрыть
        if (it.kind === 'pile' && it.pdId) { if (it.ids.includes(it.pdId)) openPileDiff(it, it.pdId, it.pdSection); else closePileDiff(it); }   // раскрытый файл — свежий диф
      }
    }
    for (const it of changed) measure(it);                      // одна раскладка на всех, а не по разу на пузырь
    for (const [id, it] of S.items) if (!want.has(id) && !it.dying) { it.dying = true; it.oT = 0; it.exp = false; if (popItem === it) closePop(); }
    for (const it of S.items.values()) {
      if (it.dying) continue;
      const ch = [];
      for (let c = it.kind === 'plate' && !it.fold ? it.cl.parent : it.cl, n = 0; c && n < 64; c = c.parent, n++) ch.unshift('c:' + c.id);
      it.chain = ch;
    }
    buildHaloGroups();
    rebuildEdges();
    updateWarn();
    dirty();
  }
  // Раскрыть / схлопнуть группу.
  function setOpen(cl, open, at) {
    const dflt = shutByDefault(cl), set = dflt ? S.open : S.shut;
    if (dflt === open) set.add(cl.id); else set.delete(cl.id);
    const from = S.items.get('p:' + cl.id);
    const before = new Set(S.items.keys());
    // раскрытая группа встаёт на место своей плашки, схлопнутая плашка — на место карточек группы
    let hint = from && !from.dying && from.placed ? { x: from.hx, y: from.hy } : null;
    if (!open) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const it of S.items.values()) if (!it.dying && it.placed && it.chain && it.chain.includes('c:' + cl.id)) {
        x0 = Math.min(x0, it.hx); y0 = Math.min(y0, it.hy); x1 = Math.max(x1, it.hx); y1 = Math.max(y1, it.hy);
      }
      hint = at || (isFinite(x0) ? { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } : null);   // свернули «−» — под мышь
    }
    materialize(true);
    saveState();
    layoutHomes(hint);
    for (const it of S.items.values()) if (!before.has(it.id)) {      // новое вылетает из плашки группы
      it.born = false;
      const src = from && from.o > 0.02 ? from : null;
      it.x = src ? src.x : it.hx; it.y = src ? src.y : it.hy; it.px = it.x; it.py = it.y;
      it.s = 0.05; it.o = 0;
    }
    kick();
  }
  // Раскрыть все группы на пути к узлу (reveal / openDiff по файлу из схлопнутой группы).
  function openTo(id) {
    let changed = false, hint = null;
    for (let cl = S.nodeCl.get(id), n = 0; cl && n < 64; cl = cl.parent, n++) if (!isOpen(cl)) {
      const p = S.items.get('p:' + cl.id);
      if (p && !p.dying && p.placed) hint = { x: p.hx, y: p.hy };
      (shutByDefault(cl) ? S.open.add(cl.id) : S.shut.delete(cl.id)); changed = true;
    }
    const fid = S.foldOf.get(id);
    if (fid) { const p = S.items.get('f:' + fid); if (p && !p.dying) hint = { x: p.hx, y: p.hy }; delete S.folds[fid]; delete S.pins['f:' + fid]; changed = true; }
    if (changed) { materialize(true); layoutHomes(hint); for (const it of S.items.values()) if (it.born) { it.born = false; it.x = it.hx; it.y = it.hy; it.px = it.x; it.py = it.y; it.s = 0.05; it.o = 0; } }
    return S.items.get(S.pileOf.has(id) ? S.pileOf.get(id) : id) || null;
  }
  function updateWarn() {
    const n = [...S.items.values()].filter(i => !i.dying && i.kind === 'code').length;
    warnEl.hidden = !(S.collapseOn && n > S.limit);
    if (!warnEl.hidden) warnEl.textContent = T('mv.tooMany', { n, limit: S.limit });
  }

  // Ореолы задней плоскости. У каждой карточки — свой ореол в каждой раскрытой группе её цепочки; группа — слой SVG
  // со своим фильтром «жидкости» (размытие + порог альфы): ореолы одной группы рядом сливаются, разных — нет.
  let haloSeq = 0;
  function buildHaloGroups() {
    const need = new Map();
    for (const it of S.items.values()) if (!it.dying && it.chain) for (const k of it.chain) if (!need.has(k)) need.set(k, S.clusters.get(k.slice(2)));
    for (const it of S.items.values()) if (it.dying && it.chain && !it.chain.every(k => need.has(k))) it.chain = null;
    for (const [k, H] of S.halo) if (!need.has(k)) { H.svg.remove(); for (const t of H.titles) t.el.remove(); S.halo.delete(k); }
    for (const [k, cl] of need) {
      let H = S.halo.get(k);
      if (!H) {
        const fid = `${UID}-h${++haloSeq}`;
        const filt = document.createElementNS(NSVG, 'filter');
        filt.setAttribute('id', fid);
        filt.setAttribute('filterUnits', 'userSpaceOnUse');
        filt.setAttribute('color-interpolation-filters', 'sRGB');
        // неон: тонкая чёткая кромка (крутой порог альфы + тонкий вычет эрозией), мягкое свечение только наружу,
        // заливки почти нет. Толщина кромки и ширина свечения — в пикселях экрана (параметры ставит renderHalos).
        filt.innerHTML = '<feGaussianBlur in="SourceGraphic" stdDeviation="24" result="b"/>' +
          '<feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 40 -14.2" result="g"/>' +
          '<feMorphology in="g" operator="erode" radius="1.2" result="e"/>' +
          '<feComposite in="g" in2="e" operator="out" result="rim"/>' +
          '<feColorMatrix in="rim" type="matrix" values="1 0 0 0 .06  0 1 0 0 .06  0 0 1 0 .06  0 0 0 1 0" result="core"/>' +
          '<feGaussianBlur in="g" stdDeviation="7" result="glow0"/>' +
          '<feComposite in="glow0" in2="g" operator="out" result="go"/>' +
          '<feColorMatrix in="go" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 .8 0" result="glow"/>' +
          '<feColorMatrix in="g" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 .055 0" result="fill"/>' +
          '<feMerge><feMergeNode in="fill"/><feMergeNode in="glow"/><feMergeNode in="core"/></feMerge>';
        // своё облако — свой svg в координатах мира и свой слой композитора: сдвиг камеры его не перерисовывает,
        // правка одного облака (перетаскивание, наведение) не трогает остальные
        const svg = document.createElementNS(NSVG, 'svg'), defs = document.createElementNS(NSVG, 'defs');
        svg.setAttribute('class', 'lcm-hs');
        const grad = document.createElementNS(NSVG, 'linearGradient');
        grad.setAttribute('id', fid + 'c');
        grad.setAttribute('gradientUnits', 'userSpaceOnUse');
        grad.innerHTML = '<stop offset="0"/><stop offset="1"/>';
        defs.appendChild(grad); defs.appendChild(filt); svg.appendChild(defs);
        const g = document.createElementNS(NSVG, 'g');
        g.setAttribute('class', 'lcm-hg');
        g.setAttribute('filter', `url(#${fid})`);
        g.setAttribute('fill', `url(#${fid}c)`);
        svg.appendChild(g);
        H = { key: k, svg, g, filt, grad, blur: filt.firstChild, thr: filt.querySelector('[result="g"]'), ero: filt.querySelector('feMorphology'),
          soft: filt.querySelector('[result="glow0"]'), rects: new Map(), titles: [], html: '' };
        S.halo.set(k, H);
      }
      H.cl = cl;
      H.depth = cl.depth;
      H.color = cl.color;
      H.fold = cl.kind !== 'layer' && cl.kind !== 'chapter';
      // цвет кромки — бирюза концепта с оттенком группы: сверху голубее, снизу зеленее
      if (H.grad._c !== H.color) {
        H.grad._c = H.color;
        H.grad.firstChild.setAttribute('stop-color', mixHex('#3fd2e6', H.color, 0.15));
        H.grad.lastChild.setAttribute('stop-color', mixHex('#3ff0b0', H.color, 0.15));
      }
      H.g.classList.toggle('outer', cl.kids.some(isOpen));
      H.svg.classList.toggle('outer', H.g.classList.contains('outer'));
      const html = haloTitleHTML(cl);
      if (html !== H.html) { H.html = html; for (const t of H.titles) t.key = null; }
    }
    for (const H of [...S.halo.values()].sort((a, b) => a.depth - b.depth)) haloRoot.appendChild(H.svg);
    updateHot();
  }
  const clTypeHTML = (cl, tot = cl.tot) => {
    if (cl.kind === 'layer') { const ty = LAYER_TYPES[cl.type] || [cl.type || 'mv.lyArea', 'area']; return `${ICON[ty[1]] || ICON.area}<span>${esc(T(ty[0]))}</span>`; }
    const icon = cl.kind === 'assets' ? ICON.stack : ICON.folder;
    const n = cl.kind === 'assets' ? T('mv.files', { n: tot.n }) : T('mv.edits', { n: tot.code });
    return `${icon}<span>${esc(n)}</span>${cl.kind === 'auto' || (cl.kind === 'assets' && S.collapseOn) ? `<em class="auto">${esc(T('mv.auto'))}</em>` : ''}`;
  };
  function haloTitleHTML(cl, tot = cl.tot) {
    if (cl.kind === 'chapter') {                       // глава: номер, число правок, заголовок, подпись под ним
      const ch = cl.ch, n = tot.code ? T('mv.edits', { n: tot.code }) : T('mv.files', { n: tot.n });
      return `<div class="ty">${ch ? `<span class="stp">${esc(ch.step)}</span>` : ICON.stack}<span>${esc(n)}</span>${cl.note ? `<small>· ${esc(cl.note)}</small>` : ''}` +
        `<b class="cl" data-collapse="${esc(cl.id)}" title="${esc(T('mv.collapseGroup'))}">−</b></div><div class="tt">${esc(cl.label)}</div>` +
        (ch && ch.caption ? `<div class="cap">${esc(ch.caption)}</div>` : '');
    }
    const note = cl.kind === 'layer' && cl.d.note ? `<small>· ${esc(cl.d.note)}</small>` : '';
    return `<div class="ty">${clTypeHTML(cl, tot)}${note}<b class="cl" data-collapse="${esc(cl.id)}" title="${esc(T('mv.collapseGroup'))}">−</b></div><div class="tt">${esc(cl.label)}</div>`;
  }
  // Ореол карточки под курсором (и выбранной) — ярче, заголовок — полной яркости; вместе с внешними.
  function updateHot() {
    const hot = new Set();
    for (const id of [S.hover, S.selected]) { const it = id && S.items.get(id); if (it && it.chain) for (const k of it.chain) hot.add(k); }
    for (const H of S.halo.values()) {
      const h = hot.has(H.key);
      H.g.classList.toggle('hot', h);
      H.svg.classList.toggle('hot', h);
      for (const t of H.titles) t.el.classList.toggle('hot', h);
    }
  }

  function createEl(it) {
    const e = document.createElement('div');
    e.dataset.id = it.id;
    e.className = it.kind === 'chip' ? 'lcm-chip' : it.kind === 'asset' ? 'lcm-asset' : it.kind === 'pile' ? 'lcm-pile' : it.kind === 'plate' ? 'lcm-plate' : 'lcm-card';
    itemsL.appendChild(e);
    it.el = e;
  }

  function assetType(f) { const x = extOf(f); return ASSET_TYPES[x] || [x || 'mv.file', '#8fb3c9']; }
  // Метка прикреплённого .meta на карточке; клик — окно дифа этого .meta.
  const innerTag = d => {
    const v = d._inner;
    if (!v || !v.n) return '';
    const kinds = [...v.kinds].map(k => T((EDGE_KINDS[k] || { label: k || 'edge.link' }).label)).join(', ');
    return `<span class="lcm-inl" title="${esc(T('mv.innerTip', { kinds }))}">${esc(T('mv.innerLinks', { n: v.n }))}</span>`;
  };
  const metaTag = d => { if (!d._meta) return ''; const [a, r] = counts(diffOf(d._meta).hunks); return `<span class="lcm-meta" title="${esc(T('mv.metaTip', { file: basename(d._meta.file), add: a, del: r }))}">+meta</span>`; };
  function counts(hunks) {
    let a = 0, r = 0;
    for (const h of hunks || []) { a += h.add || 0; r += (h.del || []).length; }
    return [a, r];
  }

  function fill(it) {
    const d = it.d, e = it.el;
    if (it.kind === 'plate') {                         // схлопнутая группа: тип, имя, число файлов, +/−, полоска статусов
      const cl = it.cl, t = it.tot || cl.tot, tot = Math.max(1, t.new + t.mod + t.gone);
      e.style.setProperty('--g', cl.color);
      e.title = T('mv.expandGroup');
      e.innerHTML = `<div class="ty">${clTypeHTML(cl, t)}</div><div class="nm">${esc(cl.label)}</div>` +
        `<div class="mt"><span>${esc(T('mv.files', { n: t.n }))}</span><span class="pl">+${t.add}</span><span class="mi">−${t.del}</span></div>` +
        `<div class="sb">${[['new', t.new], ['mod', t.mod], ['del', t.gone]].filter(x => x[1]).map(([s, n]) => `<i style="flex:${n / tot};background:${STATE_COLOR[s]}"></i>`).join('')}</div>`;
      return;
    }
    if (it.kind === 'chip') {
      const icon = d.kind === 'method' ? ICON.fn : ICON.cube;
      const kw = d.kind === 'method' ? T('mv.method') : 'class';
      e.innerHTML = `${icon}<span><span class="kw">${kw}</span>${esc(d.label)}</span>`;
      return;
    }
    if (it.kind === 'pile') {                          // пачка: «число · папка», путь, список файлов с прокруткой
      const [ty, color] = assetType(d.file), old = e.querySelector('.lcm-pls'), keep = old ? old.scrollTop : 0;
      const pd = it.pdiff, oldD = e.querySelector('.lcm-pdf'), keepD = oldD && pd && oldD.previousElementSibling && oldD.previousElementSibling.dataset.f === pd.id ? { t: oldD.scrollTop, l: oldD.scrollLeft } : null;
      const st = new Set();
      let A = 0, R = 0;
      const rows = it.ids.map(id => {
        const m = S.nodes.get(id), df = diffOf(m), [a, r] = counts(df.hunks), fs = fileStateOf(m, df);
        A += a; R += r; st.add(fs);
        return `<div class="lcm-pr${it.row === id ? ' on' : ''}" data-f="${esc(id)}" title="${esc(m.file)}"><i style="background:${STATE_COLOR[fs]}"></i>` +
          `<span class="nm">${esc(basename(m.file))}</span>${metaTag(m)}<span class="pl">+${a}</span><span class="mi">−${r}</span></div>` +
          (pd && pd.id === id ? (pd.ap ? `<div class="lcm-code lcm-pdf ap" style="height:${AP_H}px"></div>` : `<div class="lcm-code lcm-pdf" style="max-height:${PILE_DIFF_ROWS * ROW_H + 10}px">${pd.html}</div>`) : '');
      });
      e.style.setProperty('--t', color);
      e.style.setProperty('--st', STATE_COLOR[st.size === 1 ? [...st][0] : 'mod']);
      it.tip = T('mv.pileTip', { n: it.ids.length, dir: d.dir || '/' });
      e.title = it.pin ? T('mv.pinnedTip') : it.tip;
      e.innerHTML = `<div class="lcm-ph"><b>${it.ids.length}</b> · ${esc(d.label)}</div><div class="lcm-pd">${esc((d.dir || '') + '/')}&lrm;</div>` +
        `<div class="lcm-pls" style="max-height:${PILE_ROWS * PILE_ROW + (pd ? Math.max(PILE_DIFF_ROWS * ROW_H + 10, AP_H) + 7 : 0)}px">${rows.join('')}</div>` +
        `<div class="lcm-am"><span class="ty">${esc(T(ty))}</span><span class="pl">+${A}</span><span class="mi">−${R}</span></div>`;
      e.classList.toggle('pd', !!pd);
      if (keep) e.querySelector('.lcm-pls').scrollTop = keep;
      const box = pd && e.querySelector('.lcm-pdf');
      if (box && pd.ap) box.appendChild(pd.ap.node);   // живое превью переносится в новую разметку
      else if (box) { const k = keepD || pd.scroll; if (k) { box.scrollTop = k.t; box.scrollLeft = k.l || 0; } pd.scroll = null; }
      return;
    }
    if (it.kind === 'asset') {
      const [ty, color] = assetType(d.file), df = diffOf(d, it.section), [a, r] = counts(df.hunks);
      e.style.setProperty('--t', color);
      e.style.setProperty('--st', STATE_COLOR[fileStateOf(d, df)]);
      e.title = it.pin ? T('mv.pinnedTip') : d.file || '';
      e.innerHTML = `<div class="lcm-an">${esc(basename(d.file) || d.label)}</div>` +
        `<div class="lcm-am"><span class="ty">${esc(T(ty))}</span>${df.section ? `<span>${esc(T(SECTION_LABEL[df.section] || df.section))}</span>` : ''}` +
        metaTag(d) + `<span class="pl">+${a}</span><span class="mi">−${r}</span></div>`;
      return;
    }
    // Цвет карточки (рамка, полоса заголовка, бейдж) — статус файла; метка — полоса у новых строк кода (--mk).
    const marks = (d.marks || []).map(markOf);
    const df = diffOf(d, it.section), sn = d.snippet || [];
    const st = d.status || '', fs = st === 'code' ? null : fileStateOf(d, df);
    e.style.setProperty('--c', fs ? STATE_COLOR[fs] : NEUTRAL);
    e.style.setProperty('--mk', marks[0] ? marks[0].color : 'transparent');
    const fileCode = !!d.file && (df.hunks.length > 0 || Array.isArray(d.range) || fs === 'del');
    const hasCode = fileCode || sn.length;
    const codeH = (fileCode ? CODE_ROWS : Math.min(CODE_ROWS, sn.length)) * ROW_H + 22;
    // status: code — кусок кода, proposed — предложение (файл не тронут), past — правка из прошлой ревизии
    for (const s of ['code', 'proposed', 'past']) e.classList.toggle('st-' + s, st === s);
    e.classList.toggle('cs', extOf(d.file) === 'cs');                // C#: клик по вызову / имени метода — призраки
    const badge = st === 'code' ? T('mv.badgeCode') : st === 'proposed' ? T('mv.badgeProposed')
      : st === 'past' ? T('mv.badgePast') + (d.rev ? ' · ' + String(d.rev).slice(0, 8) : '')
      : fs === 'new' ? T('mv.badgeNew') : fs === 'del' ? T('mv.badgeDeleted') : T('mv.badgeChanged');
    e.innerHTML = `<div class="lcm-ch"><span class="lcm-badge">${esc(badge)}</span>` +
      marks.map(m => `<span class="lcm-mark" style="--m:${esc(m.color)}" title="${esc(m.title || '')}"><i></i>${esc(m.name)}</span>`).join('') +
      (df.section ? `<span class="lcm-sec">${esc(T(SECTION_LABEL[df.section] || df.section))}</span>` : '') +
      (d.file ? `<span class="lcm-file" title="${esc(T('mv.openInEditor', { file: d.file }))}">${esc(basename(d.file))}:${d.line || 1}</span>` : '<span class="lcm-file"></span>') +
      (hasCode ? `<span class="lcm-nav lcm-cnav"><button class="pv" title="${esc(T('mv.prev'))}">‹</button><button class="nx" title="${esc(T('mv.next'))}">›</button></span>` : '') +
      innerTag(d) + metaTag(d) + `<span class="lcm-ask" title="${esc(T('mv.askTip'))}">?</span></div>` +
      `<div class="lcm-ct">${d._places ? `<b>${esc(basename(d.file))}</b><span class="lcm-pl"> · ${esc(d._places.join(', '))}</span>` : esc(d.label)}</div>` +
      (d.why ? `<div class="lcm-why">${esc(d.why)}</div>` : '') +
      (hasCode ? `<div class="lcm-code" style="height:${codeH}px"><div class="lcm-load">${esc(T('mv.loading', { name: basename(d.file) || T('mv.code') }))}</div></div>` : '');
  }

  // Код карточки: весь файл через studio.readFile, правка — по центру окна; прокрутка запоминается.
  function loadCode(it) {
    const d = it.d, box = it.el.querySelector('.lcm-code');
    if (!box) return;
    const tok = it.codeTok = {};
    it.codeBusy = true;
    const df = diffOf(d, it.section), key = (df.section || '') + '|' + JSON.stringify(df.hunks) + '|' + (df.rev || '');
    const keep = it.codeKey === key && box.querySelector('.lcm-rows') ? { t: box.scrollTop, l: box.scrollLeft } : null;
    const put = r => {
      if (it.codeTok !== tok) return;
      mountRows(box, r, it);
      it.focus = r; it.codeKey = key; it.codeBusy = false;
      if (S.storyOn) { storyDirty = true; kick(); }                              // строки на месте — скобки рассказа к ним
      const gi = it.goLine ? r.nums.indexOf(+fitLine(r, it.goLine, it.goText)) : -1;   // переход сюда от призрака — к строке метода
      const gs = it.goLines && rowSpan(r, it.goLines[0], it.goLines[1]);   // клик по сноске, пока код грузился
      it.goLine = it.goLines = it.goText = null;
      if (gs) { const t = spanTop(box, gs); paintRows(box, t); box.scrollTop = t; }
      else if (gi >= 0) {
        const t = Math.max(0, gi * ROW_H + 4 - (boxH(box) - ROW_H) / 2);
        paintRows(box, t); box.scrollTop = t;
        const go = rowAt(box, gi);
        if (go) flashRow(go);
      } else if (keep) { paintRows(box, keep.t); box.scrollTop = keep.t; box.scrollLeft = keep.l; } else centerCode(box, r);
      cardNavUpdate(it);
    };
    const fallback = why => {
      if (it.codeTok !== tok) return;
      if (d.snippet && d.snippet.length) put(buildSnippetRows(d.snippet, true));
      else { it.codeBusy = false; it.goLines = null; box.innerHTML = `<div class="lcm-load">${esc(why)}</div>`; }
    };
    const hasRange = Array.isArray(d.range);
    if (d.status !== 'code' && fileStateOf(d, df) === 'del') {      // удалённый файл: всё — как удалённые строки
      const gone = df.hunks.flatMap(h => h.del || []);
      if (gone.length) put(buildDeletedRows(gone.join('\n'), true));
      else if (d.file && typeof studio.readFile === 'function') {
        Promise.resolve().then(() => studio.readFile(d.file, d.baseRev || 'HEAD'))
          .then(text => (isText(text) ? put(buildDeletedRows(text, true)) : fallback(T('mv.binary'))))
          .catch(() => fallback(T('mv.readFail', { file: d.file })));
      } else fallback(T('mv.noCode'));
    } else if (d.file && (df.hunks.length || hasRange) && typeof studio.readFile === 'function') {
      Promise.resolve().then(() => studio.readFile(d.file, df.rev))
        .then(text => (typeof text === 'string' ? put(buildFileRows(text, df.hunks, hasRange ? d.range : null, true)) : fallback(T('mv.readFail', { file: d.file }))))
        .catch(() => fallback(T('mv.readFail', { file: d.file })));
    } else fallback(T('mv.noCode'));
  }
  function centerCode(box, r) {
    if (!r || r.from < 0) { paintRows(box, 0); return; }
    const vis = boxH(box) - 8, span = (r.to - r.from + 1) * ROW_H;
    const t = span <= vis - 2 * ROW_H ? Math.max(0, r.from * ROW_H + span / 2 - vis / 2) : Math.max(0, (r.from - 2) * ROW_H);
    paintRows(box, t);
    box.scrollTop = t;
  }
  // ---------- строки кода карточки: в DOM — только окно у видимой части ----------
  // Код карточки — весь файл: тысячи строк на карточку, сотни тысяч узлов на карте, и каждая раскладка, пересчёт стилей
  // и отрисовка при масштабе шли по всем. Строки одной высоты, поэтому в DOM — только окно строк у видимой части;
  // высота и ширина .lcm-rows — как у всего файла, прокрутка та же. У раскрытой карточки окно только растёт (прокрутка,
  // переход к строке) — строки, к которым привязаны призраки, не пропадают; схлопнулась — окно снова узкое.
  const boxH = box => parseFloat(box.style.height) || box.clientHeight || CODE_ROWS * ROW_H + 22;
  function mountRows(box, r, it) {
    box.innerHTML = `<div class="lcm-rows" style="box-sizing:border-box;height:${r.rows * ROW_H}px;min-width:max(100%,calc(78px + ${r.wch || 0}ch))"></div>`;
    box._v = { r, el: box.firstChild, a: 0, b: 0, it };
  }
  // top — прокрутка, под которую нужно окно (нет — нынешняя); need — строка, которая должна быть в окне.
  function paintRows(box, top, need) {
    const v = box && box._v;
    if (!v || !v.el.isConnected) return;
    const n = v.r.rows, grow = !!(v.it && v.it.exp), M = grow ? 40 : 4;
    if (top == null) top = box.scrollTop;
    let na = clamp(Math.floor((top - 4) / ROW_H) - M, 0, n), nb = clamp(Math.ceil((top + boxH(box)) / ROW_H) + M, 0, n);
    if (need != null) { na = Math.min(na, Math.max(0, need - 5)); nb = Math.max(nb, Math.min(n, need + 6)); }
    if (grow && v.b > v.a) { na = Math.min(na, v.a); nb = Math.max(nb, v.b); }
    if (na === v.a && nb === v.b) return;
    const L = v.r.list, el = v.el, rows = el.querySelectorAll(':scope > .lcm-r');
    if (nb <= v.a || na >= v.b) {                        // не пересекаются — окно заново (призраки у такой карточки уже закрыты)
      for (const r of rows) r.remove();
      el.insertAdjacentHTML('afterbegin', L.slice(na, nb).join(''));
    } else {                                             // края: лишнее — убрать, недостающее — дописать; середина остаётся
      for (let i = v.a; i < na; i++) rows[i - v.a].remove();
      for (let i = nb; i < v.b; i++) rows[i - v.a].remove();
      const first = rows[Math.max(0, na - v.a)], last = rows[Math.min(v.b, nb) - 1 - v.a];
      if (na < v.a) first.insertAdjacentHTML('beforebegin', L.slice(na, v.a).join(''));
      if (nb > v.b) last.insertAdjacentHTML('afterend', L.slice(v.b, nb).join(''));
    }
    el.style.paddingTop = na * ROW_H + 'px';
    v.a = na; v.b = nb;
  }
  function rowAt(box, i) {
    const v = box && box._v;
    if (!v || i < v.a || i >= v.b) return null;
    return v.el.querySelectorAll(':scope > .lcm-r')[i - v.a] || null;
  }

  function measure(it) {
    const st = it.el.style, tr = st.transform;
    st.transform = 'none';
    it.w = it.el.offsetWidth;
    it.h = it.el.offsetHeight;
    st.transform = tr;
    if (it.kind === 'pile' && !it.pdiff) { it.w0 = it.w; it.h0 = it.h; }   // размер без раскрытого файла — от него растёт линза
    it._cg = null;                                       // окно кода (скобки рассказа) — перемерить
  }

  function updateHeader() {
    const g = S.g, ch = [...S.nodes.values()].filter(d => d.kind === 'change');
    const code = ch.filter(d => !isAssetFile(d.file)), nCh = code.reduce((s, d) => s + (d._parts || 1), 0), nA = ch.length - code.length;
    const nM = new Set(code.map(d => (moduleOf(d.id) || { id: '' }).id)).size;
    titleEl.textContent = g.title || T('mv.title');
    subEl.textContent = (slot && g.title && g.title !== T('mv.title') ? g.title + ' · ' : '') + (g.subtitle ? g.subtitle + ' · ' : '') + T('mv.summary', { edits: T('mv.codeEdits', { n: nCh }), modules: T('mv.inModules', { n: nM }) }) +
      (nA ? ' · ' + T('mv.assetsN', { n: nA }) : '');
  }

  function buildLegend() {
    const marks = [...S.marks.values()];
    const types = [...new Map([...S.nodes.values()].filter(d => d.kind === 'change' && isAssetFile(d.file)).map(d => assetType(d.file)).map(t => [t[0], t])).values()];
    legend.classList.toggle('min', !legendOpen);
    legend.innerHTML = `<button class="lcm-lg-open" title="${esc(T('mv.legendShow'))}">${ICON.stack}${esc(T('mv.legend'))}</button><div class="lcm-lg-body">
      <h4>${esc(T('mv.legend'))}<button class="lcm-lg-close" title="${esc(T('mv.collapse'))}">${ICON.chev}</button></h4>
      <div class="lcm-lr">${ICON.bubble}${esc(T('mv.lgEdit'))}</div>
      <div class="lcm-lr">${ICON.folder}${esc(T('mv.lgFolder'))}</div>
      ${S.layerRoots.length ? `<div class="lcm-lr">${ICON.area}${esc(T('mv.lgLayer'))}</div>` : ''}
      <div class="lcm-lr">${ICON.file}${esc(T('mv.lgAsset'))}</div>
      <h5>${esc(T('mv.lgStatus'))}</h5>
      ${['new', 'mod', 'del'].map(s => `<div class="lcm-lr"><span class="lcm-sq" style="--m:${STATE_COLOR[s]}"></span>${esc(T(s === 'new' ? 'mv.badgeNew' : s === 'del' ? 'mv.badgeDeleted' : 'mv.badgeChanged'))}</div>`).join('')}
      ${marks.length ? `<h5>${esc(T('mv.lgMarks'))} <small style="font-weight:400;color:#8a92c0">${esc(T('mv.lgMarksNote'))}</small></h5>` : ''}
      ${marks.map(m => `<div class="lcm-lr"><span class="lcm-dot" style="--m:${esc(m.color)}"></span><span>${esc(m.name)} <small>${esc(m.title || '')}</small></span></div>`).join('')}
      ${types.length ? `<h5>${esc(T('mv.assets'))}</h5>` : ''}
      ${types.map(t => `<div class="lcm-lr"><span class="lcm-sq" style="--m:${t[1]}"></span>${esc(T(t[0]))}</div>`).join('')}
      <h5>${esc(T('mv.lgLinks'))} <small style="font-weight:400;color:#8a92c0">${esc(T('mv.lgLinksNote'))}</small></h5>
      ${Object.values(EDGE_KINDS).map(k => `<div class="lcm-lr"><span class="lcm-sw" style="--m:${k.color}"></span>${esc(T(k.label))}</div>`).join('')}
      <div class="lcm-lg-hint">${esc(T('mv.hintMove'))}${S.collapseOn ? ' · ' + esc(T('mv.hintGroups', { limit: S.limit })) : ''}` +
        `${typeof studio.codeQuery === 'function' ? '<br>C#: ' + esc(T('mv.hintGhost')) : ''}</div></div>`;
  }

  // ---------- размеры и раскладка «домой» ----------
  const baseS = it => it.kind === 'code' ? BASE_S : 1;
  const visItems = () => [...S.items.values()].filter(i => i.vis && !(i.dying && i.o < 0.02));

  // Шапка главы (мир): заголовок и подпись, перенесённая по ширине облака W; высоту подписи меряет скрытый образец шапки.
  let probe = null;
  function chapterTitle(cl, W) {
    cl.capW = Math.max(160, W - 44);
    const cap = cl.ch && cl.ch.caption;
    if (!cap) return (cl.titleH = LAYER_TITLE);
    if (!probe) { probe = document.createElement('div'); probe.className = 'lcm-lh lcm-probe'; probe.innerHTML = '<div class="cap"></div>'; haloTitles.appendChild(probe); }
    const c = probe.firstChild;
    c.style.width = (cl.capW / TITLE_K).toFixed(0) + 'px';
    c.textContent = cap;
    return (cl.titleH = LAYER_TITLE + Math.ceil((c.offsetHeight + 5) * TITLE_K));
  }
  // Упаковка блоками: в кучке — плашка класса, под ней её карточки; кучки — полками, под пропорции окна.
  // Группа (слой или папка) — блок из своей кучки и вложенных слоёв, с полями и полосой заголовка: карточки группы
  // стоят плотно (их ореолы сразу слиты), между группами — промежуток. Закреплённые карточки держат своё место.
  function layoutHomes(hint) {
    // Claude разложил рассказ заново: прежние места (и закреплённые вручную) — от старой раскладки, по ним главы
    // встали бы вперемешку. Всё раскладывается чисто, карточки плавно едут на новые места, камера — на всю карту.
    if (S.relayout) {
      S.relayout = false;
      for (const i of S.items.values()) { if (i.pin) unpin(i); i.placed = false; }
      for (const k of Object.keys(S.pins)) delete S.pins[k];
      S.fitAfter = true;
    }
    function leaf(list, wide, gap = GAP) {                   // строки (плашка / ряд карточек) переносим по ширине
      const rows = [], used = new Set();
      for (const c of list) if (c.kind === 'chip') {
        rows.push([c]);
        used.add(c.id);
        const kids = list.filter(i => i.kind === 'code' && i.d.parent === c.id);
        kids.forEach(i => used.add(i.id));
        if (kids.length) rows.push(kids);
      }
      const rest = list.filter(i => !used.has(i.id));
      if (rest.length) rows.push(rest);
      const all = rows.flat(), area = all.reduce((s, i) => s + (i.w * baseS(i) + gap) * (i.h * baseS(i) + gap), 0);
      const maxW = Math.max(...all.map(i => i.w * baseS(i)), Math.sqrt(area) * wide);
      const pos = [];
      let y = 0, wMax = 0;
      for (const row of rows) {
        let x = 0, rh = 0;
        for (const i of row) {
          const w = i.w * baseS(i), h = i.h * baseS(i);
          if (x > 0 && x + w > maxW) { y += rh + gap; x = 0; rh = 0; }
          pos.push([i, x + w / 2, y + h / 2]);
          x += w + gap; rh = Math.max(rh, h); wMax = Math.max(wMax, x - gap);
        }
        y += rh + gap;
      }
      return { pos, w: wMax, h: Math.max(0, y - gap) };
    }
    // Закреплённые не занимают места в кучке (она смыкается), но блок группы — прежнего размера: соседние группы не прыгают.
    function leafKeep(list, wide, gap = GAP) {
      const full = leaf(list, wide, gap), rest = list.filter(i => !i.pin);
      if (rest.length === list.length) return full;
      return { pos: rest.length ? leaf(rest, wide, gap).pos : [], w: full.w, h: full.h };
    }
    function shelf(blocks, gap, aspect) {
      const total = blocks.reduce((s, b) => s + (b.w + gap) * (b.h + gap), 0);
      const W = Math.max(...blocks.map(b => b.w), Math.sqrt(total * aspect) * 1.05);
      const pos = [];
      let x = 0, y = 0, rh = 0, wMax = 0;
      for (const b of blocks) {
        if (x > 0 && x + b.w > W) { y += rh + gap; x = 0; rh = 0; }
        for (const [i, px, py] of b.pos) pos.push([i, x + px, y + py]);
        x += b.w + gap; rh = Math.max(rh, b.h); wMax = Math.max(wMax, x - gap);
      }
      return { pos, w: wMax, h: y + rh };
    }
    const shift = (b, dx, dy, dw, dh) => ({ pos: b.pos.map(([i, x, y]) => [i, x + dx, y + dy]), w: b.w + dw, h: b.h + dh });
    const framed = (b, title) => shift(b, LAYER_PAD, LAYER_PAD + title, 2 * LAYER_PAD, 2 * LAYER_PAD + title);
    // Группа: раскрытая — блок из своей кучки, плашек схлопнутых подгрупп и раскрытых подгрупп, с полями и заголовком;
    // схлопнутая — одна плашка. Схлопнутые верхнего уровня — одной кучкой плашек.
    const live = [...S.items.values()].filter(i => !i.dying), byCl = new Map();
    for (const i of live) if (i.kind !== 'plate' || i.fold) { if (!byCl.has(i.cl)) byCl.set(i.cl, []); byCl.get(i.cl).push(i); }
    const ix = i => i.kind === 'pile' ? -1e9 + (S.orderIx.get(i.ids[0]) ?? 0) : S.orderIx.get(i.id) ?? 0;   // пачки — первыми
    const plateOf = cl => S.items.get('p:' + cl.id);
    function clBlock(cl, depth) {
      const parts = [], own = (byCl.get(cl) || []).sort((a, b) => ix(a) - ix(b));
      if (own.length) parts.push(leafKeep(own, 1.5));
      const plates = cl.kids.filter(k => !isOpen(k)).map(plateOf).filter(Boolean);
      if (plates.length) parts.push(leafKeep(plates, 1.8));
      if (depth < 32) for (const k of cl.kids) if (isOpen(k)) { const b = clBlock(k, depth + 1); if (b) parts.push(b); }
      if (!parts.length) return null;
      const b = parts.length === 1 ? parts[0] : shelf(parts, LAYER_GAP, 1.6);
      return framed(b, cl.kind === 'chapter' ? chapterTitle(cl, b.w + 2 * LAYER_PAD) : cl.kind === 'layer' ? LAYER_TITLE : FOLDER_TITLE);
    }
    // рассказ: главы — в порядке чтения слева направо, рядами под пропорции окна, свёрнутая глава — плашкой на своём месте
    // «Прочее» (всё вне глав) — не в общем ряду, а в стороне: справа от рассказа, через двойной промежуток
    const blocks = [], tops = [];
    let rest = null;
    for (const cl of S.roots) {
      let b = null;
      if (isOpen(cl)) b = clBlock(cl, 0);
      else { const p = plateOf(cl); if (p) { if (S.chOn) b = leafKeep([p], 1); else tops.push(p); } }
      if (b) { if (S.chOn && cl.rest) rest = b; else blocks.push(b); }
    }
    if (tops.length) blocks.push(leafKeep(tops, 1.6, PLATE_GAP));
    const ideal = new Map();
    const main = blocks.length ? shelf(blocks, S.chOn ? STORY_GAP : GROUP_GAP, (vw - 40) / Math.max(200, vh - 40)) : null;
    if (main) for (const [i, x, y] of main.pos) ideal.set(i, [x, y]);
    if (rest) for (const [i, x, y] of rest.pos) ideal.set(i, [x + (main ? main.w + 2 * STORY_GAP : 0), y]);
    for (const i of live) if (i.pin) { i.hx = i.pin[0]; i.hy = i.pin[1]; i.placed = true; }
    // Раскладка считается целиком только на старте: стоящие пузыри дальше не двигаются (перетащили один — остальные
    // на местах). Новые (правки Claude, раскрытая группа, откреплённая карточка) встают блоками своей группы на
    // ближайшее свободное место: туда, где их группа стоит сейчас (или на место плашки — hint), без наезда на стоящих.
    const old = live.filter(i => i.placed && !i.pin), fresh = live.filter(i => !i.placed && !i.pin && ideal.has(i));
    if (!fresh.length) return;
    // чистая раскладка — только когда на карте ещё никто не стоит (ни свободных, ни закреплённых)
    if (!old.length && !live.some(i => i.pin)) { for (const i of fresh) { [i.hx, i.hy] = ideal.get(i); i.placed = true; } return; }
    const pathOf = i => { const p = []; for (let c = i.cl, n = 0; c && n < 64; c = c.parent, n++) p.unshift(c); return p; };
    const oldCl = new Set();
    for (const i of old) for (const c of pathOf(i)) oldCl.add(c);
    const byKey = new Map();
    for (const i of fresh) {
      const p = pathOf(i), k = p.find(c => !oldCl.has(c)) || p[p.length - 1] || i;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(i);
    }
    const rectOf = (i, x, y, g) => { const hw = i.w * baseS(i) / 2 + g, hh = i.h * baseS(i) / 2 + g; return [x - hw, y - hh, x + hw, y + hh]; };
    const occ = live.filter(i => i.placed);
    for (const [k, M] of byKey) {
      let dx = 0, dy = 0;
      const ref = oldCl.has(k) ? k : k.parent;
      const kin = ref ? old.filter(i => ideal.has(i) && pathOf(i).includes(ref)) : [];
      if (kin.length) {
        for (const i of kin) { const [x, y] = ideal.get(i); dx += i.hx - x; dy += i.hy - y; }
        dx /= kin.length; dy /= kin.length;
      }
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      for (const i of M) { const [x, y] = ideal.get(i), r = rectOf(i, x, y, 0); bx0 = Math.min(bx0, r[0]); by0 = Math.min(by0, r[1]); bx1 = Math.max(bx1, r[2]); by1 = Math.max(by1, r[3]); }
      if (hint) { dx = hint.x - (bx0 + bx1) / 2; dy = hint.y - (by0 + by1) / 2; }
      else if (!kin.length && ref) {                     // своя группа стоит только закреплёнными — встать у неё
        const pk = occ.filter(i => i.pin && pathOf(i).includes(ref));
        if (pk.length) {
          let cx = 0, cy = 0;
          for (const i of pk) { cx += i.hx; cy += i.hy; }
          dx = cx / pk.length - (bx0 + bx1) / 2; dy = cy / pk.length - (by0 + by1) / 2;
        }
      }
      const obs = occ.map(o => rectOf(o, o.hx, o.hy, gapOf(M[0], o)));
      const free = (ox, oy) => {
        const x0 = bx0 + ox, y0 = by0 + oy, x1 = bx1 + ox, y1 = by1 + oy;
        for (const r of obs) if (x0 < r[2] && r[0] < x1 && y0 < r[3] && r[1] < y1) return false;
        return true;
      };
      let off = null;
      const STEP = 24;
      for (let ring = 0; ring <= 120 && !off; ring++) {
        const cand = [];
        if (!ring) cand.push([0, 0]);
        else for (let t = -ring; t < ring; t++) cand.push([t, -ring], [ring, t], [-t, ring], [-ring, -t]);
        cand.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
        for (const [u, v] of cand) if (free(dx + u * STEP, dy + v * STEP)) { off = [dx + u * STEP, dy + v * STEP]; break; }
      }
      if (!off) { let y = -Infinity; for (const r of obs) y = Math.max(y, r[3]); off = [dx, y - by0 + GROUP_GAP]; }
      for (const i of M) { const [x, y] = ideal.get(i); i.hx = x + off[0]; i.hy = y + off[1]; i.placed = true; occ.push(i); }
    }
  }

  // ---------- физика ----------
  // Лупа — только у передних карточек: растут одна-две у курсора (по расстоянию до центра карточки), плавно.
  // Над легендой, окном дифа, кнопками и т.п. лупы нет (mouse = null).
  // Близость — по расстоянию от курсора до прямоугольника пузыря в его нынешнем размере (выросший держит курсор до
  // своего края): под курсором — полная лупа, ближайший сосед — чуть-чуть (NEIGHBOR_MAG), остальные не растут.
  // Курсор над двумя сразу (выросший накрыл соседа) — лупа у того, что сверху (сильнее увеличен).
  function targets() {
    const m = mouse && !(drag && drag.moved) ? mouse : null;
    const raw = new Map();
    // Над сноской её карточка держит лупу, если уже была под ней; карточки, что лежат под сноской, не растут (иначе
    // выросшая соседка накрывает сноску, и клик уходит в неё).
    if (m && overNote) { if (noteIt && noteIt === lupaIt) raw.set(noteIt, 1); }
    else if (m) {
      const R = MAG_REACH;
      for (const it of S.items.values()) {
        if (it.dying || !it.vis || it.exp || it.held || it.kind === 'pile') continue;   // пачка большая — без лупы
        const hw = it.w * it.s * cam.z / 2, hh = it.h * it.s * cam.z / 2;
        const sx = it.x * cam.z + cam.x, sy = it.y * cam.z + cam.y;
        const d = Math.hypot(Math.max(0, Math.abs(m.x - sx) - hw), Math.max(0, Math.abs(m.y - sy) - hh));
        if (d < 3 * R) raw.set(it, Math.exp(-(d / R) * (d / R)));
      }
    }
    const rank = [...raw].sort((a, b) => b[1] - a[1] || b[0].s / baseS(b[0]) - a[0].s / baseS(a[0]));
    const fOf = new Map(rank.slice(0, 2).map(([it, f], i) => [it, i ? f * NEIGHBOR_MAG : f]));
    // карточка под лупой — над стрелками и сносками соседей (их она и накрывает), её собственные — над ней
    const hot = rank.length && rank[0][1] > 0.5 && rank[0][0].kind === 'code' ? rank[0][0] : null;
    if (hot !== lupaIt) { lupaIt = hot; storyDirty = true; }
    for (const it of S.items.values()) {
      if (it.dying || !it.vis) { it.oT = 0; continue; }
      const b = baseS(it);
      const f = fOf.get(it) || 0;
      if (it.kind === 'code') it.sT = it.exp ? it.expS : b * (1 + MAG * f);
      else it.sT = it.kind === 'pile' ? b : b * (1 + (it.kind === 'asset' ? ASSET_MAG : CHIP_MAG) * f);
      it.oT = 1;
    }
  }
  // Зазор между карточками: в одной группе — GAP (ореолы слиты); в разных — чтобы их ореолы не налезали.
  function gapOf(a, b) {
    const A = a.chain, B = b.chain;
    if (!A || !B) return GAP;
    if (!A.length && !B.length) return a.kind === "plate" && b.kind === "plate" ? PLATE_GAP : GAP;
    let c = 0;
    while (c < A.length && c < B.length && A[c] === B[c]) c++;
    if (c === A.length && c === B.length) return GAP;
    const pa = c < A.length ? HALO_PAD + (A.length - 1 - c) * HALO_NEST : 0;
    const pb = c < B.length ? HALO_PAD + (B.length - 1 - c) * HALO_NEST : 0;
    return pa + pb + HALO_MARGIN;
  }
  // Линза: раскрытая карточка (и пачка с раскрытым файлом) раздвигает соседей, как лупа над газетой. Сдвиг карточки —
  // функция только её своего места (прямоугольника) относительно линзы и того, насколько линза выросла сейчас: без
  // попарных проверок между соседями и без итераций, поэтому никто никого не толкает и не ищет свободного места.
  // Поле радиальное от центра линзы в «прямоугольной» мере ρ = max(|x|/bw, |y|/bh) (bw, bh — полуразмеры линзы до
  // роста, ρ = 1 — её прежний край): ближняя точка карточки с ρ уходит на R(ρ). Внутри прежнего края — растяжение
  // вместе с линзой (R = ρk), ближнее кольцо (до LENS_RIGID) — сдвиг целиком на рост (R = ρ + k − 1: зазор до линзы
  // прежний), дальше сдвиг плавно затухает до нуля за LENS_FALL·(k − 1). R растёт монотонно (наклон не меньше ~0.57) —
  // порядок карточек вдоль луча не меняется; R ≥ k — под линзу никто не заходит; на периферии возможно лёгкое
  // наложение. Несколько линз — поля складываются. Размер линзы (ls, lw/lh) догоняет итоговый тем же ease-out, что и
  // раскрытие, поэтому соседи едут синхронно с ростом.
  const LENS_RIGID = 1.5, LENS_FALL = 3.5;
  // Линза пузыря по его месту без линз (bx, by): центр, полуразмеры до роста, рост по осям; не растёт — null.
  // fin — какой она станет, когда раскрытия доедут (место hx, hy и итоговый размер), а не какая сейчас.
  function lensOf(it, fin) {
    let bw, bh, cw, ch;
    if (it.kind === 'code') {
      const b = baseS(it), l = fin ? (it.exp ? it.expS : b) : (it.ls || b);
      if (l <= b * 1.002) return null;
      bw = it.w * b / 2; bh = it.h * b / 2; cw = it.w * l / 2; ch = it.h * l / 2;
    } else if (it.kind === 'pile' && (fin ? it.pdiff : it.lw)) {
      const lw = fin ? it.w : it.lw, lh = fin ? it.h : it.lh;
      bw = (it.w0 || it.w) / 2; bh = (it.h0 || it.h) / 2; cw = Math.max(bw, lw / 2); ch = Math.max(bh, lh / 2);
      if (cw - bw < 0.5 && ch - bh < 0.5) return null;
    } else return null;
    if (bw < 1 || bh < 1) return null;
    return { it, cx: fin ? it.hx : it.bx, cy: fin ? it.hy : it.by, bw, bh, kx: cw / bw, ky: ch / bh };
  }
  // Сдвиг пузыря it (место без линз: bx, by) от линзы F; fin — по итоговым месту и размеру пузыря.
  function lensShift(F, it, out, fin) {
    const s = it.kind === 'code' ? (fin ? (it.exp ? it.expS : baseS(it)) : (it.ls || baseS(it))) : 1, hw = it.w * s / 2, hh = it.h * s / 2;
    const dx = (fin ? it.hx : it.bx) - F.cx, dy = (fin ? it.hy : it.by) - F.cy;
    // ближняя к центру линзы точка прямоугольника пузыря (в мере ρ она же — точка с наименьшим ρ)
    const qx = Math.max(0, Math.abs(dx) - hw), qy = Math.max(0, Math.abs(dy) - hh);
    const ax = qx / F.bw, ay = qy / F.bh, rho = Math.max(ax, ay);
    // рост по оси, к которой пузырь ближе (у карточки кода он одинаков); у диагонали — плавный переход
    const t = ax + ay > 0 ? clamp((ax / (ax + ay) - 0.4) / 0.2, 0, 1) : 0.5, wx = t * t * (3 - 2 * t);
    const k = F.kx * wx + F.ky * (1 - wx), g = k - 1;
    if (g <= 0) return;
    if (rho < 1e-6) { out.x += dx * g; out.y += dy * g; return; }   // пузырь накрывает центр линзы — растягивается с ней
    let R;
    if (rho < 1) R = rho * k;
    else { const u = clamp((rho - LENS_RIGID) / Math.max(3, LENS_FALL * g), 0, 1); R = rho + g * (1 - u * u * (3 - 2 * u)); }
    const f = R / rho - 1;
    out.x += Math.sign(dx) * qx * f; out.y += Math.sign(dy) * qy * f;
  }
  // Ход раскрытия (и линзы вместе с ним) — ease-out без отскоков, ~250 мс; к своему месту — пружиной.
  const PUSH_TAU = 70;
  function physics(dt = 16.7) {
    let moved = 0;
    const ks = 1 - Math.exp(-dt / PUSH_TAU);
    for (const it of S.items.values()) {
      const ds = it.sT - it.s;
      if (Math.abs(ds) > 0.002) { it.s += ds * (it.exp || it.s > baseS(it) * (1 + MAG) + 0.01 ? ks : 0.22); moved = Math.max(moved, 1); } else it.s = it.sT;
      const dO = it.oT - it.o;
      if (Math.abs(dO) > 0.01) { it.o += dO * 0.25; moved = Math.max(moved, 1); } else it.o = it.oT;
      // размер линзы: у карточки кода — масштаб раскрытия без лупы наведения; у пачки — размер с раскрытым файлом
      if (it.kind === 'code') {
        const b = baseS(it), lt = it.exp ? it.expS : b, l = it.ls || b;
        if (Math.abs(lt - l) > 0.001) { it.ls = l + (lt - l) * ks; moved = Math.max(moved, 1); } else it.ls = lt;
      } else if (it.kind === 'pile') {
        const tw = it.pdiff ? it.w : (it.w0 || it.w), th = it.pdiff ? it.h : (it.h0 || it.h), lw = it.lw || tw, lh = it.lh || th;
        if (Math.abs(tw - lw) > 0.5 || Math.abs(th - lh) > 0.5) { it.lw = lw + (tw - lw) * ks; it.lh = lh + (th - lh) * ks; moved = Math.max(moved, 1); }
        else { it.lw = tw; it.lh = th; }
      }
    }
    const L = visItems();
    const kh = 1 - Math.pow(1 - K_HOME, dt / 16.7);
    // место без линз (bx, by): у взятой — у мыши, у брошенной — инерция, у остальных — пружина к своему месту;
    // показанное место — оно же плюс сдвиг линз (lx, ly)
    for (const it of L) {
      if (it.held) { /* позицию задаёт мышь */ }
      else if (it.fling) {                                // бросок: лёгкая инерция, потом карточка остаётся, где упала
        it.x += it.vx; it.y += it.vy; it.vx *= 0.84; it.vy *= 0.84;
        if (Math.hypot(it.vx, it.vy) < 0.08) { it.fling = false; pinAt(it); }
        moved = Math.max(moved, 1);
      }
      if (it.held || it.fling) { it.lx = it.ly = 0; it.bx = it.x; it.by = it.y; continue; }
      let bx = it.x - (it.lx || 0), by = it.y - (it.ly || 0);
      bx += (it.hx - bx) * kh; by += (it.hy - by) * kh;
      if (Math.abs(it.hx - bx) < 0.3 && Math.abs(it.hy - by) < 0.3) { bx = it.hx; by = it.hy; }
      else moved = Math.max(moved, 1);                    // дойти до места, не застрять в долях пикселя
      it.bx = bx; it.by = by;
    }
    const lenses = [];
    for (const it of L) { const F = lensOf(it); if (F) lenses.push(F); }
    const off = { x: 0, y: 0 };
    for (const it of L) {
      if (it.held || it.fling) continue;
      off.x = off.y = 0;
      for (const F of lenses) if (F.it !== it) lensShift(F, it, off);
      it.lx = off.x; it.ly = off.y;
      it.x = it.bx + off.x; it.y = it.by + off.y;
    }
    for (const it of L) {
      const d = Math.hypot(it.x - (it.px ?? it.x), it.y - (it.py ?? it.y));
      moved = Math.max(moved, d);
      it.px = it.x; it.py = it.y;
    }
    return moved;
  }

  // ---------- кадр ----------
  // сдвиг камеры — целыми пикселями устройства: слой карты не пересэмплируется на долях пикселя (текст не дрожит)
  const snapPx = v => { const d = window.devicePixelRatio || 1; return Math.round(v * d) / d; };
  function applyWorld() {
    world.style.transform = `translate(${snapPx(cam.x).toFixed(2)}px,${snapPx(cam.y).toFixed(2)}px) scale(${cam.z.toFixed(4)})`;
    // линии — в слое мира (масштаб камеры их утолщает): толщина в мире = пиксели экрана × z^0.3 / z
    const sw = (Math.pow(cam.z, 0.3) / cam.z).toFixed(4);
    if (sw !== world._sw) { world._sw = sw; for (const e of world.querySelectorAll('.lcm-lines,.lcm-sl')) e.style.setProperty('--sw', sw); }
  }
  // live — карточки двигаются (лупа, бросок): та, что только едет (масштаб тот же), на это время — своим слоем
  // композитора, сдвиг не перерастеризует её текст (иначе каждый кадр — заново все сдвинутые карточки), место —
  // целыми пикселями устройства; в покое и когда меняется масштаб — снова в общем слое, чётко.
  function applyItems(live = false) {
    const dz = cam.z * (window.devicePixelRatio || 1);
    for (const it of S.items.values()) {
      const st = it.el.style, vis = it.o > 0.02;
      st.display = vis ? '' : 'none';
      if (!vis) continue;
      const lay = live && !it.exp && it.s === it._ps && (it._lay || it.x !== it._px || it.y !== it._py);
      if (lay !== !!it._lay) { it._lay = lay; st.willChange = lay ? 'transform' : ''; }
      it._px = it.x; it._py = it.y; it._ps = it.s;
      let x = it.x - it.w * it.s / 2, y = it.y - it.h * it.s / 2;
      if (lay) { x = Math.round(x * dz) / dz; y = Math.round(y * dz) / dz; }
      st.transform = `translate(${x.toFixed(lay ? 3 : 1)}px,${y.toFixed(lay ? 3 : 1)}px) scale(${it.s.toFixed(4)})`;
      st.opacity = it.o >= 0.995 ? '' : it.o.toFixed(3);
      // выше — кто сильнее увеличен относительно своего размера: карточка под лупой — над плашками классов и соседями
      st.zIndex = String(it.held || it.fling ? 6000 : it.exp ? 5800 : it === lupaIt ? 5700 : Math.min(4900, Math.round(it.s / baseS(it) * 1000)));
      if (it.kind === "code" && !it.codeReq) {         // код миниатюры — лениво, когда карточка показалась в окне
        const z = cam.z, sx = cam.x + it.x * z, sy = cam.y + it.y * z, hw = it.w * it.s * z / 2 + 40, hh = it.h * it.s * z / 2 + 40;
        if (sx + hw > 0 && sx - hw < vw && sy + hh > 0 && sy - hh < vh) { it.codeReq = true; loadCode(it); }
      }
    }
  }
  const setA = (e, k, v) => { if (e['_' + k] !== v) { e['_' + k] = v; e.setAttribute(k, v); } };
  // Ореолы в координатах экрана: ровно вокруг карточки (те же центр, размер и масштаб, что у неё на экране),
  // поле — одинаковое со всех сторон.
  // Каждая перерисовка облака — заново фильтр «жидкости» (два размытия, эрозия, смеси) по всей его площади в
  // видеокарте: на большой карте десятки мс на кадр. Поэтому облако перерисовывается, только когда его пятна
  // поменялись не одним общим сдвигом (раскрытие, лупа, кусок разъехался). Пока что-то движется (exact=false),
  // облако, чьи пятна разъехались ровно (в пределах полпикселя), не перерисовывается вовсе — его svg растягивается
  // и сдвигается по пятнам (haloFit, композитор); остальные перерисовываются каждый кадр, а большие (HALO_LIVE_PX) —
  // не чаще раза в HALO_STEP мс (redraw=false — без перерисовок) и между перерисовками стоят, как нарисованы: неточный
  // подгон сдвинул бы и пятна, что стоят на месте. В покое — точно.
  // zoomMap — кадр масштаба: облака не перерисовываются, их слой растягивается от камеры последней отрисовки до
  // нынешней (заголовки — по нынешней камере); в конце масштаба — точная отрисовка.
  // Подгон облака: сдвиг и растяжение по осям (МНК по краям пятен) от последней отрисовки до нынешних пятен;
  // res — худшее отклонение края (мир). null — пятна поменялись не местом (прозрачность, скругление, состав).
  function haloFit(Q, wr) {
    let n = 0, px = 0, qx = 0, pxx = 0, pqx = 0, py = 0, qy = 0, pyy = 0, pqy = 0;
    for (const q of wr) {
      const p = Q.get(q[6]);
      if (!p || q[4] !== p[4] || q[5] !== p[5]) return null;
      for (let j = 0; j < 4; j += 2) {
        const a = p[j], b = q[j], c = p[j + 1], d = q[j + 1];
        px += a; qx += b; pxx += a * a; pqx += a * b;
        py += c; qy += d; pyy += c * c; pqy += c * d; n++;
      }
    }
    const vx = pxx - px * px / n, vy = pyy - py * py / n;
    const ax = vx > 1 ? (pqx - px * qx / n) / vx : 1, ay = vy > 1 ? (pqy - py * qy / n) / vy : 1;
    if (!(ax > 0.5 && ax < 2 && ay > 0.5 && ay < 2)) return null;
    const bx = (qx - ax * px) / n, by = (qy - ay * py) / n;
    let res = 0;
    for (const q of wr) {
      const p = Q.get(q[6]);
      res = Math.max(res, Math.abs(ax * p[0] + bx - q[0]), Math.abs(ax * p[2] + bx - q[2]), Math.abs(ay * p[1] + by - q[1]), Math.abs(ay * p[3] + by - q[3]));
    }
    return { ax, bx, ay, by, res };
  }
  function renderHalos(redraw = true, zoomMap = false, exact = true) {
    const keys = [...S.halo.keys()], hsig = keys.join('\u0001');
    if (hsig !== haloSig) {
      const before = haloSig.split('\u0001');
      const grew = keys.some((k) => !before.includes(k));
      haloSig = hsig;
      if (grew) shineOnce();
    }
    const z = cam.z, P = TITLE_K, sig = Math.max(1.2, HALO_SIGMA * z);
    const ofx = Math.round(vw * HALO_OVER), ofy = Math.round(vh * HALO_OVER);
    if (zoomMap && haloCam) {                            // точка слоя L → L·k + t (см. выше): из камеры haloCam в нынешнюю
      const ox = haloCam.ox, oy = haloCam.oy;
      const k = z / haloCam.z, tx = snapPx(cam.x) + ox - (ox + snapPx(haloCam.x)) * k, ty = snapPx(cam.y) + oy - (oy + snapPx(haloCam.y)) * k;
      halosEl.style.transform = `translate(${tx.toFixed(2)}px,${ty.toFixed(2)}px) scale(${k.toFixed(5)})`;
      halosEl.classList.add('live');
    } else {
      // облака — в координатах мира (слой задней плоскости начинается за краем окна); камера — целыми пикселями
      haloRoot.style.transform = `translate(${(snapPx(cam.x) + ofx).toFixed(2)}px,${(snapPx(cam.y) + ofy).toFixed(2)}px) scale(${z.toFixed(4)})`;
      haloCam = { x: cam.x, y: cam.y, z, ox: ofx, oy: ofy };
      // начало слоя облаков — тем же числом, что в сдвиге выше, а не долей окна в CSS: при ресайзе облака стоят до
      // перерисовки, а не съезжают на долю прироста окна
      const sl = -ofx + 'px', st = -ofy + 'px';
      if (shineEl.style.left !== sl) shineEl.style.left = sl;
      if (shineEl.style.top !== st) shineEl.style.top = st;
      if (halosEl.style.transform) { halosEl.style.transform = ''; halosEl.classList.remove('live'); }
    }
    const sw = sig / z, GW = 256;
    let stale = zoomMap;                                     // остались облака, нарисованные приближённо
    for (const it of S.items.values()) {
      if (it.o <= 0.02 || !it.chain || (!it.vis && !it.dying)) { it.sr = null; continue; }
      const sx = cam.x + it.x * z, sy = cam.y + it.y * z;
      it.sr = [sx, sy, it.w * it.s * z / 2, it.h * it.s * z / 2];
      // размер без лупы наведения (раскрытие — да): по нему шапка облака ищет своё место и не скачет от наведения
      const sa = it.kind === 'code' ? (it.ls || baseS(it)) : it.kind === 'pile' ? it.s : baseS(it);
      it.sa = [it.w * sa * z / 2, it.h * sa * z / 2];
    }
    // шапка облака при отдалении мельчает медленнее карты: видимый размер — как корень из масштаба, подскейл не больше ×2
    const zb = z * P, ts = zb * clamp(Math.sqrt(P / zb), 1, 2), e = sig * 0.9;
    // Видимая часть мира с запасом (HALO_OVER и хвост размытия), по сетке GW: фильтр облака считается только в ней.
    // Цена фильтра — по его площади, а на близком масштабе облако бывает во много экранов: за краем окна — не рисовать.
    const vmx = vw * HALO_OVER / z + 3 * sw, vmy = vh * HALO_OVER / z + 3 * sw;
    const vx0 = Math.floor((-cam.x / z - vmx) / GW) * GW, vy0 = Math.floor((-cam.y / z - vmy) / GW) * GW;
    const vx1 = Math.ceil(((vw - cam.x) / z + vmx) / GW) * GW, vy1 = Math.ceil(((vh - cam.y) / z + vmy) / GW) * GW;
    for (const H of S.halo.values()) {
      const rs = [], seen = new Set(), wr = [];
      let wx0 = Infinity, wy0 = Infinity, wx1 = -Infinity, wy1 = -Infinity;
      for (const it of S.items.values()) {
        const ix = it.sr ? it.chain.indexOf(H.key) : -1;
        if (ix < 0) continue;
        const k = it.chain.length - 1 - ix, pad = (HALO_PAD - HALO_GROW + k * HALO_NEST) * z, top = k * LAYER_TITLE * z;
        const [cx, cy, hw, hh] = it.sr;
        const [aw, ah] = it.sa;
        const r = { x0: cx - hw - pad, y0: cy - hh - pad - top, x1: cx + hw + pad, y1: cy + hh + pad, p: null, it,
          a0: cx - aw - pad, b0: cy - ah - pad - top, a1: cx + aw + pad, b1: cy + ah + pad,     // a/b — без лупы
          ar: (2 * (aw + pad)) * (2 * (ah + pad) + top) };
        rs.push(r);
        seen.add(it.id);
        // прямоугольник в мире, целыми единицами: при сдвиге камеры не меняется вовсе
        const wp = HALO_PAD - HALO_GROW + k * HALO_NEST, hw0 = it.w * it.s / 2, hh0 = it.h * it.s / 2;
        const q = [Math.round(it.x - hw0 - wp), Math.round(it.y - hh0 - wp - k * LAYER_TITLE), Math.round(it.x + hw0 + wp), Math.round(it.y + hh0 + wp), Math.round(Math.min(wp, 30)), Math.min(1, it.o).toFixed(2), it.id];
        wr.push(q);
        wx0 = Math.min(wx0, q[0]); wy0 = Math.min(wy0, q[1]); wx1 = Math.max(wx1, q[2]); wy1 = Math.max(wy1, q[3]);
      }
      if (wr.length) {
        // общий сдвиг пятен с последней отрисовки облака (по центрам) и отличается ли от него хоть одно пятно
        let mx = 0, my = 0;
        for (const q of wr) { mx += q[0] + q[2]; my += q[1] + q[3]; }
        mx /= 2 * wr.length; my /= 2 * wr.length;
        const Q = H.q0, dx = Q ? mx - H.m0[0] : 0, dy = Q ? my - H.m0[1] : 0, tol = Math.max(1.5, 0.75 / z);
        let need = !Q || Q.size !== wr.length || H.sw0 !== sw;
        if (!need) for (const q of wr) {
          const p = Q.get(q[6]);
          if (!p || q[4] !== p[4] || q[5] !== p[5] || Math.abs(q[0] - p[0] - dx) > tol || Math.abs(q[1] - p[1] - dy) > tol
            || Math.abs(q[2] - p[2] - dx) > tol || Math.abs(q[3] - p[3] - dy) > tol) { need = true; break; }
        }
        // в ходе — подгон растяжением, только если он неотличим от перерисовки (края — в пределах полпикселя экрана):
        // иначе он сдвигает и пятна, что стоят на месте (соседний кусок облака дёргается, потом прыгает назад).
        const fit = need && Q && !exact && Q.size === wr.length && H.sw0 === sw ? haloFit(Q, wr) : null;
        const good = fit && fit.res * z <= 0.5 && Math.abs(fit.ax - 1) <= 0.2 && Math.abs(fit.ay - 1) <= 0.2;
        // не подгоняется — перерисовка каждый кадр (рост за лупой — плавный); реже (раз в HALO_STEP) — только у облака
        // больше HALO_LIVE_PX пикселей экрана, а между перерисовками оно стоит, как нарисовано
        // область фильтра: пятна с полем размытия, обрезанные видимой частью мира; обрезанный край стоит на сетке
        // окна — сменился (камера ушла далеко) — перерисовать
        const m = sw * 3 + 24 / z;
        const rx0 = Math.max(Math.floor(wx0 - m), vx0), ry0 = Math.max(Math.floor(wy0 - m), vy0);
        const rx1 = Math.min(Math.ceil(wx1 + m), vx1), ry1 = Math.min(Math.ceil(wy1 + m), vy1);
        const clip = [wx0 - m < vx0 ? vx0 : '', wy0 - m < vy0 ? vy0 : '', wx1 + m > vx1 ? vx1 : '', wy1 + m > vy1 ? vy1 : ''].join(',');
        const reclip = !!Q && H.clip !== clip && !zoomMap;
        const small = Math.max(0, rx1 - rx0) * Math.max(0, ry1 - ry0) * z * z <= HALO_LIVE_PX;
        const draw = reclip || (need && (!Q || exact || (!good && (redraw || (small && !zoomMap)))));   // первая — сразу; в кадрах масштаба — по шагу
        if (need && !draw) stale = true;
        if (draw) {
          // svg облака — по сетке мира (GW): размер и начало не меняются, пока кусок едет внутри клетки
          const ox = Math.floor((wx0 - m) / GW) * GW, oy = Math.floor((wy0 - m) / GW) * GW;
          const W = Math.ceil((wx1 + m) / GW) * GW - ox, Hh = Math.ceil((wy1 + m) / GW) * GW - oy;
          setA(H.svg, 'width', String(W)); setA(H.svg, 'height', String(Hh));
          H.ox = ox; H.oy = oy; H.clip = clip;
          setA(H.filt, 'x', String(rx0 - ox)); setA(H.filt, 'y', String(ry0 - oy));
          setA(H.filt, 'width', String(Math.max(1, rx1 - rx0))); setA(H.filt, 'height', String(Math.max(1, ry1 - ry0)));
          setA(H.grad, 'x1', String(Math.round(W * 0.25))); setA(H.grad, 'y1', String(Math.round(wy0 - oy)));
          setA(H.grad, 'x2', String(Math.round(W * 0.6))); setA(H.grad, 'y2', String(Math.round(wy1 - oy)));
          for (const [x0, y0, x1, y1, rr, op, id] of wr) {
            let el = H.rects.get(id);
            if (!el) { el = document.createElementNS(NSVG, 'rect'); H.g.appendChild(el); H.rects.set(id, el); }
            setA(el, 'x', String(x0 - ox)); setA(el, 'y', String(y0 - oy));
            setA(el, 'width', String(x1 - x0)); setA(el, 'height', String(y1 - y0));
            setA(el, 'rx', String(rr)); setA(el, 'fill-opacity', op);
          }
          for (const [id, el] of H.rects) if (!seen.has(id)) { el.remove(); H.rects.delete(id); }
          H.q0 = new Map(wr.map(q => [q[6], q])); H.m0 = [mx, my]; H.sw0 = sw;
        }
        const t = draw ? `translate(${H.ox}px,${H.oy}px)`
          : !need ? `translate(${(H.ox + dx).toFixed(2)}px,${(H.oy + dy).toFixed(2)}px)`   // все пятна сдвинулись вместе
          : good ? `translate(${(fit.ax * H.ox + fit.bx).toFixed(2)}px,${(fit.ay * H.oy + fit.by).toFixed(2)}px) scale(${fit.ax.toFixed(4)},${fit.ay.toFixed(4)})`
          : H.svg._t;                                    // большое облако между перерисовками — как нарисовано
        if (t && H.svg._t !== t) { H.svg._t = t; H.svg.style.transform = t; }
      }
      H.comps = [];
      if (!rs.length) { H.svg.style.display = 'none'; for (const t of H.titles) t.el.style.display = 'none'; continue; }
      H.svg.style.display = '';
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const r of rs) { x0 = Math.min(x0, r.x0); y0 = Math.min(y0, r.y0); x1 = Math.max(x1, r.x1); y1 = Math.max(y1, r.y1); }
      // параметры фильтра — в единицах мира: кромка — постоянной ширины на экране, свечение — по миру (не раздувается при
      // отдалении), но не шире HALO_GLOW_MAX px; меняются только с масштабом
      if (!zoomMap && (redraw || !H.kz0)) {             // в кадрах масштаба — нет (слой растянут), в ходе — раз в HALO_STEP
        const kz = 40 * Math.max(1, z);
        H.kz0 = 1;
        setA(H.blur, 'stdDeviation', sw.toFixed(3));
        setA(H.thr, 'values', `1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${kz.toFixed(2)} ${(0.5 - kz * 0.367).toFixed(3)}`);
        setA(H.ero, 'radius', (HALO_RIM / z).toFixed(3));
        setA(H.soft, 'stdDeviation', Math.max(0.5 / z, Math.min(HALO_GLOW, HALO_GLOW_MAX / z)).toFixed(3));
      }
      // слитые пятна группы (связные компоненты): заголовок — над большим, у остальных — маленькая подпись
      const root = r => { while (r.p) r = r.p; return r; };
      for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i], b = rs[j];
        if (a.a0 - e < b.a1 + e && b.a0 - e < a.a1 + e && a.b0 - e < b.b1 + e && b.b0 - e < a.b1 + e) { const ra = root(a), rb = root(b); if (ra !== rb) rb.p = ra; }
      }
      const comps = new Map();
      for (const r of rs) {
        const c0 = root(r);
        let c = comps.get(c0);
        if (!c) comps.set(c0, c = { x0: r.a0, y0: r.b0, x1: r.a1, area: 0, items: [], rects: [], top: r });
        c.items.push(r.it); c.rects.push(r);
        // шапка — на самом облаке: над верхним левым ореолом куска, а не в углу общей рамки (всё — по размерам без лупы)
        if (r.b0 < c.top.b0 - 30 * z || (r.b0 < c.top.b0 + 30 * z && r.a0 < c.top.a0 - 0.5)) c.top = r;
        c.x0 = Math.min(c.x0, r.a0); c.y0 = Math.min(c.y0, r.b0); c.x1 = Math.max(c.x1, r.a1);
        // площадь — из размеров, не из разности краёв на экране: та зависит от места камеры в последних знаках, и у
        // одинаковых кусков порядок (а с ним главная шапка) менялся при каждом сдвиге камеры или куска
        c.area += r.ar;
      }
      H.comps = [...comps.values()];
      // заголовок — у кусков с карточками; кусок из одних свёрнутых плашек подписан самой плашкой
      const list = H.comps.filter(c => c.items.some(i => !i.fold)).sort((a, b) => b.area - a.area);
      const chap = H.cl.kind === 'chapter', fold = H.fold, hCss = (chap ? H.cl.titleH || LAYER_TITLE : fold ? FOLDER_TITLE : LAYER_TITLE) / P;
      for (let i = 0; i < Math.max(list.length, H.titles.length); i++) {
        let t = H.titles[i];
        if (i >= list.length) { if (t) t.el.style.display = 'none'; continue; }
        if (!t) {
          const el = document.createElement('div');
          el.className = 'lcm-lh' + (fold ? ' fold' : '') + (i ? ' small' : '');
          el.style.setProperty('--lg', H.color);
          haloTitles.appendChild(el);
          H.titles.push(t = { el, main: !i });
          el.classList.toggle('hot', H.g.classList.contains('hot'));
        }
        const c = list[i], st = t.el.style;
        t.el._comp = c; t.el._H = H;
        const tot = pieceTot(c.items), key = tot.n + '|' + tot.code + '|' + H.html;   // число файлов — этого куска
        if (t.key !== key) { t.key = key; t.el.innerHTML = haloTitleHTML(H.cl, tot); }
        const shown = st.display !== 'none';
        st.display = '';
        st.zIndex = String(H.depth);
        const tr = c.top;
        st.maxWidth = (Math.max(200, (c.x1 - tr.a0) / ts + 40)).toFixed(0) + "px";
        if (chap) {                                      // глава: высота шапки с подписью; подпись — по ширине облака (при отдалении шапка крупнее карты)
          const h = hCss.toFixed(1) + 'px', cap = t.el.querySelector('.cap'), cw = Math.max(140, (H.cl.capW || 300) * z / ts).toFixed(0) + 'px';
          if (st.height !== h) st.height = h;
          if (cap && cap.style.width !== cw) cap.style.width = cw;
        }
        // место шапки — угол куска в мире; встала над другой карточкой (раскладка переставилась) — переезд с замедлением,
        // а ход своей карточки (пружина, перетаскивание облака) — следом без задержки (placeTitles)
        const wx = (tr.a0 - cam.x) / z, wy = (tr.b0 - cam.y) / z;
        if (t.wx == null || !shown) { t.ox = t.oy = 0; t.t0 = 0; }
        else if (t.aid !== tr.it.id && Math.hypot(wx - t.wx, wy - t.wy) * z > 4) {
          const now = performance.now(), k = titleEase(t, now);
          t.ox = t.ox * k + t.wx - wx; t.oy = t.oy * k + t.wy - wy; t.t0 = now;
        }
        t.aid = tr.it.id; t.wx = wx; t.wy = wy; t.dx = Math.max(10, 22 * z); t.dy = 8 * z - hCss; t.ts = ts;
      }
    }
    titleCam = { x: cam.x, y: cam.y, z };
    placeTitles();
    return stale;
  }
  // Шапки облаков: место — из renderHalos (мир), переезд после скачка — ease-out TITLE_MOVE мс; камера — та, с которой
  // нарисованы облака (при одном сдвиге камеры задний слой едет целиком).
  const TITLE_MOVE = 260;
  let titleCam = null, titleAnim = false;
  function titleEase(t, now) {                           // какая доля отступа после скачка ещё осталась
    if (!t.t0) return 0;
    const p = clamp((now - t.t0) / TITLE_MOVE, 0, 1);
    return (1 - p) * (1 - p) * (1 - p);
  }
  function placeTitles() {
    if (!titleCam) return;
    const now = performance.now(), Z = titleCam.z;
    titleAnim = false;
    for (const H of S.halo.values()) for (const t of H.titles) {
      if (t.wx == null || t.el.style.display === 'none') continue;
      const k = titleEase(t, now);
      if (k > 0) titleAnim = true; else t.t0 = 0;
      const x = (t.wx + t.ox * k) * Z + titleCam.x + t.dx, y = (t.wy + t.oy * k) * Z + titleCam.y + t.dy;
      const tr = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${t.ts.toFixed(4)})`;
      if (t.tr !== tr) { t.tr = tr; t.el.style.transform = tr; }
    }
  }
  const NSVG = 'http://www.w3.org/2000/svg';
  function take(key, parent, html, cls) {
    let e = pool.get(key);
    if (!e) { e = document.createElementNS(NSVG, 'g'); e.setAttribute('class', cls); e.innerHTML = html; parent.appendChild(e); pool.set(key, e); }
    used.add(key);
    return e;
  }
  const f1 = v => v.toFixed(1);
  function edgePoint(it, to) {
    const hw = it.w * it.s / 2, hh = it.h * it.s / 2, dx = to.x - it.x, dy = to.y - it.y;
    if (!dx && !dy) return { x: it.x, y: it.y };
    const s = Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9));
    return { x: it.x + dx * s, y: it.y + dy * s };
  }
  function path(a, b, bend) {
    const p1 = edgePoint(a, b), p2 = edgePoint(b, a);
    const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2, len = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
    const qx = mx - (p2.y - p1.y) / len * len * bend, qy = my + (p2.x - p1.x) / len * len * bend;
    return { d: `M${f1(p1.x)},${f1(p1.y)} Q${f1(qx)},${f1(qy)} ${f1(p2.x)},${f1(p2.y)}`, p1, p2 };
  }
  // Связи. Видимый конец связи — карточка, если она на карте, иначе плашка её схлопнутой группы. Все связи одной пары
  // концов (карточек, плашек, в одном облаке или в разных) сводятся в одну линию: одна связь — линия её типа, несколько —
  // сводная, толщина и число — сколько связей. Связи внутри одного файла (одна карточка) не рисуются.
  // Пересчёт — только при смене состава карты или наведения, не каждый кадр.
  function repOf(id) {
    const pid = S.pileOf.get(id), it = S.items.get(pid && !S.foldOf.has(id) ? pid : id);
    if (it && !it.dying) return it;
    const fid = S.foldOf.get(id), fp = fid && S.items.get('f:' + fid);
    if (fp && !fp.dying) return fp;
    const d = S.nodes.get(id);
    let cl = S.nodeCl.get(id);
    if (!cl && d && isBoxKind(d.kind)) { const k = (S.kidsOf.get(id) || [])[0]; cl = k && S.nodeCl.get(k); }
    let top = null;
    for (let c = cl, n = 0; c && n < 64; c = c.parent, n++) if (!isOpen(c)) top = c;
    const p = top && S.items.get('p:' + top.id);
    return p && !p.dying ? p : null;
  }
  function rebuildEdges() {
    const focus = S.hover || S.selected, list = [], agg = new Map();
    for (const e of S.edges) {
      const a = repOf(e.from), b = repOf(e.to);
      if (!a || !b || a === b) continue;
      const [x, y] = a.id < b.id ? [a, b] : [b, a], key = 'g:' + x.id + '|' + y.id;
      let g = agg.get(key);
      if (!g) agg.set(key, g = { key, a: x, b: y, n: 0, agg: true, one: null, kinds: new Set() });
      g.n++;
      g.kinds.add(e.kind || '');
      if (g.n === 1) g.one = { key: 'e:' + a.id + '>' + b.id + ':' + (e.kind || ''), a, b, e, n: 1 };
    }
    for (const g of agg.values()) list.push(g.n === 1 && g.a.kind !== 'plate' && g.b.kind !== 'plate' ? g.one : g);
    S.vedges = list;
    svg.classList.toggle('story', S.links.length > 0);
    svg.classList.toggle('many', S.vedges.length > 40);
    svg.classList.toggle('dim', !!focus && list.some(v => v.a.id === focus || v.b.id === focus));
    linesDirty = true;
  }
  function drawLines() {
    used = new Set();
    for (const it of S.items.values()) {                  // карточка → её класс
      if (it.kind !== 'code' || it.o < 0.02) continue;
      const p = S.items.get(it.d.parent);
      if (!p || p.o < 0.02 || p.kind !== 'chip') continue;
      const g = take('s:' + it.id, gS, '<path class="glow"/><path class="core"/>', 'lcm-stem');
      const { d } = path(it, p, 0.08);
      g.childNodes[0].setAttribute('d', d); g.childNodes[1].setAttribute('d', d);
      const mk = (it.d.marks || [])[0];
      g.style.setProperty('--ec', mk ? markOf(mk).color : NEUTRAL);
      g.style.opacity = Math.min(it.o, p.o).toFixed(2);
    }
    const focus = S.hover || S.selected;
    for (const v of S.vedges) {
      const a = v.a, b = v.b;
      if (a.o < 0.02 || b.o < 0.02 || a.dying || b.dying) continue;
      if (v.agg) {
        const g = take(v.key, gE, '<path class="glow"/><path class="core"/><path class="hit"/><text class="n"></text>', 'lcm-e lcm-agg');
        const { d, p1, p2 } = path(a, b, 0.1);
        for (let i = 0; i < 3; i++) g.childNodes[i].setAttribute('d', d);
        if (g._n !== v.n) {
          g._n = v.n;
          g.style.setProperty('--w', (0.9 + Math.log2(v.n) * 0.45).toFixed(2));
          g.childNodes[3].textContent = v.n > 1 ? String(v.n) : '';
        }
        const kk = v.kinds.size === 1 && EDGE_KINDS[[...v.kinds][0]], end = i => esc(i.kind === 'plate' ? (i.cl ? i.cl.label : '') : i.d.label);
        const kinds = [...v.kinds].map(k => T((EDGE_KINDS[k] || {}).label || 'edge.link')).join(', ');
        g._tip = { color: kk ? kk.color : '#b6bdf0', html: `<b>${esc(T('mv.links', { n: v.n }))}</b> (${esc(kinds)}) · ${end(a)} ↔ ${end(b)}` };
        g.childNodes[3].setAttribute('x', f1((p1.x + p2.x) / 2)); g.childNodes[3].setAttribute('y', f1((p1.y + p2.y) / 2));
        g.style.setProperty('--ec', kk ? kk.color : '#9aa3d7');
        g.style.opacity = Math.min(a.o, b.o).toFixed(2);
        g.classList.toggle('hot', !!focus && (a.id === focus || b.id === focus));
        continue;
      }
      const e = v.e, g = take(v.key, gE, '<path class="glow"/><path class="core"/><path class="hit"/>', 'lcm-e');
      const k = EDGE_KINDS[e.kind] || { label: e.kind || 'edge.link', color: '#9aa3c7' };
      const { d } = path(a, b, 0.12);
      for (const c of g.childNodes) c.setAttribute('d', d);
      g.style.setProperty('--ec', k.color);
      g.style.opacity = Math.min(a.o, b.o).toFixed(2);
      g._tip = { color: k.color, html: `<b>${esc(e.label || (e.via ? T('edge.via', { name: e.via }) : T(k.label)))}</b> · ${esc(a.d.label)} → ${esc(b.d.label)}` };
      g.classList.toggle('hot', !!focus && (a.id === focus || b.id === focus));
    }
    for (const [k, e] of pool) if (!used.has(k)) { e.remove(); pool.delete(k); }
  }
  // ---------- рассказ: скобки у строк кода, связи рассказа, заметки, стрелки между главами ----------
  // Слой над карточками, в координатах мира (сдвиг камеры его не трогает). Перерисовка — когда двигаются пузыри,
  // прокручивается код карточки со скобками, меняется масштаб (подписи и скобки держат видимый размер) или состав карты.
  // Скобка — слева или справа от окна кода, со стороны другого конца связи (у заметки — со свободной); тянется от первой
  // до последней строки куска, прижата к краям окна; кусок целиком за краем — короткая черта у края, несколько таких —
  // стопкой наружу (ближняя по тексту — у угла). Нос — посередине видимой части. Перекрывающиеся куски — по дорожкам:
  // короче — ближе к коду.
  const storySvg = $('.lcm-sl:not(.top)'), storyX = $('.lcm-sx:not(.top)'), storyTop = $('.lcm-sl.top'), storyXTop = $('.lcm-sx.top'), storyEls = new Map();
  let storyDirty = true, storyZ = 0;
  // Окно кода карточки в её px (без масштаба): верх/лево внутренней части, ширина, видимая высота; кэш до смены раскрытия.
  function codeGeo(it) {
    let g = it._cg;
    if (g && g.exp === it.exp && g.box.isConnected && g.box._v && g.box._v.el.isConnected) return g;
    const box = it.el.querySelector('.lcm-code');
    if (!box || !box._v || !box._v.el.isConnected) return (it._cg = null);
    return (it._cg = { box, exp: it.exp, top: it.el.clientTop + box.offsetTop + box.clientTop, left: it.el.clientLeft + box.offsetLeft, w: box.offsetWidth, h: box.clientHeight });
  }
  // Строки файла a..b → строки окна [ia, ib]; номера, которых нет, — к ближайшим внутри куска.
  function rowSpan(r, a, b) {
    const N = r.nums;
    if (!r._ix) { r._ix = new Map(); N.forEach((n, i) => { if (n !== '' && !r._ix.has(n)) r._ix.set(n, i); }); }
    let ia = r._ix.get(a), ib = r._ix.get(b);
    if (ia == null) ia = N.findIndex(n => n !== '' && n >= a);
    if (ib == null) { ib = -1; for (let i = N.length - 1; i >= 0; i--) if (N[i] !== '' && N[i] <= b) { ib = i; break; } }
    return ia >= 0 && ib >= ia ? [ia, ib] : null;
  }
  // верхний слой истории — у раскрытых и у карточки под лупой: она над соседями и их стрелками, свои — поверх неё
  const upper = it => !!it && (it.exp || it === lupaIt);
  // mk — пометка ревью у заметки с kind ({ name, color }): пузырь её цвета и её имя строкой над текстом
  function storyEl(key, cls, text, used, top, mk) {
    used.add(key);
    let e = storyEls.get(key);
    const host = top ? storyXTop : storyX;              // у раскрытой карточки — над ней
    if (!e) { e = document.createElement('div'); host.appendChild(e); storyEls.set(key, e); }
    else if (e.parentNode !== host) host.appendChild(e);
    const m = mk ? mk.name + '|' + mk.color : '';
    if (e._t !== text || e._c !== cls || e._m !== m) {
      e.className = mk ? cls + ' k' : cls; e.textContent = text; e._t = text; e._c = cls; e._m = m;
      if (mk) { e.dataset.k = mk.name; e.style.setProperty('--nk', mk.color); }
      else { delete e.dataset.k; e.style.removeProperty('--nk'); }
      e._w = e.offsetWidth; e._h = e.offsetHeight;
    }
    return e;
  }
  // цвет и имя пометки ревью для заметки с kind: из списка пометок графа (имя — на языке окна), иначе — свои по виду
  const noteMark = n => !n.kind ? null
    : n.mark && S.marks.has(n.mark) ? markOf(n.mark)
    : { name: n.mark || n.kind, color: n.kind === 'issue' ? '#ff3b3b' : '#ffa53a' };
  const storyPut = (e, x, y, k, center) => {
    const t = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${k.toFixed(3)})${center ? ' translate(-50%,-50%)' : ''}`;
    if (e._tr !== t) { e._tr = t; e.style.transform = t; }
  };
  function drawStory() {
    storyDirty = false; storyZ = cam.z;
    const used = new Set();
    if (!S.storyOn) {
      if (storySvg.firstChild) storySvg.innerHTML = '';
      if (storyTop.firstChild) { storyTop.innerHTML = ''; storyTop._h = ''; }
      for (const e of storyEls.values()) e.remove();
      storyEls.clear();
      return;
    }
    // u — мировых единиц на пиксель экрана, растущий при приближении слабо (как толщина линий); подписи — так же
    const z = cam.z, u = Math.pow(z, 0.3) / z, k = z > 1 ? u : clamp(1 / Math.sqrt(z), 1, 2.2), f = v => v.toFixed(1);
    const live = it => !!it && !it.dying && it.o > 0.02;
    // слой 0 — под раскрытыми карточками, 1 — над ними: связи, скобки и заметки раскрытых
    const LY = [0, 1].map(t => ({ top: !!t, br: '', ln: '', nc: '', ah: '', dt: '' }));
    let flow = '', flowHd = '', flowLn = '';
    const R = 2.4 * u, dot = (x, y) => `M${f(x - R)},${f(y)}a${f(R)},${f(R)} 0 1,0 ${f(2 * R)},0a${f(R)},${f(R)} 0 1,0 ${f(-2 * R)},0`;
    const pills = [], obst = [];                         // подписи связей ставятся последними — в обход выносок и друг друга
    const head =(x, y, ux, uy, len, wd) => `M${f(x)},${f(y)}L${f(x - ux * len - uy * wd)},${f(y - uy * len + ux * wd)}L${f(x - ux * len + uy * wd)},${f(y - uy * len - ux * wd)}Z`;
    // 1. концы связей и заметок → скобки (одна на кусок и сторону)
    const sides = new Map();
    const want = (it, id, lines, side) => {
      if (!lines || it.kind !== 'code' || it.d.id !== id) return null;
      const g = codeGeo(it), span = g && rowSpan(g.box._v.r, lines[0], lines[1]);
      if (!span) return null;
      let s = sides.get(it.id);
      if (!s) sides.set(it.id, s = { it, g, L: new Map(), R: new Map() });
      const key = span[0] + ':' + span[1];
      let b = s[side].get(key);
      if (!b) s[side].set(key, b = { ia: span[0], ib: span[1] });
      return b;
    };
    const links = [];
    for (const l of S.links) {
      const A = repOf(l.from.id), B = repOf(l.to.id);
      if (!live(A) || !live(B) || (A === B && (A.kind === 'plate' || !(l.from.lines && l.to.lines)))) continue;   // оба конца в свёрнутом облаке — не рисуется
      const sA = A === B || B.x >= A.x ? 'R' : 'L', sB = A === B || A.x >= B.x ? 'R' : 'L';
      links.push({ l, A, B, ba: want(A, l.from.id, l.from.lines, sA), bb: want(B, l.to.id, l.to.lines, sB) });
    }
    const notes = [];
    for (const n of S.notes) {
      const it = repOf(n.card);
      if (!live(it) || it.kind === 'plate') continue;                 // карточка в свёрнутом облаке — заметка ждёт раскрытия
      const s = sides.get(it.id), side = s && s.R.size > s.L.size ? 'L' : 'R';
      notes.push({ n, it, side, b: want(it, n.card, n.lines, side) });
    }
    // 2. скобки: дорожки, прижатие к краям окна, стопки свёрнутых
    for (const s of sides.values()) {
      const { it, g } = s, sc = it.s, st = g.box.scrollTop, Q = LY[upper(it) ? 1 : 0];
      const X0 = it.x - it.w * sc / 2, Y0 = it.y - it.h * sc / 2;
      const vt = st - 4, vb = st - 4 + g.h, ly = y => Y0 + (g.top + 4 + y - st) * sc;
      const D = Math.max(7 * sc, 5 / z), LW = Math.max(11 * sc, 8 / z), STK = Math.max(4 * sc, 3.5 / z), GX = Math.max(3 * sc, 2.5 / z);
      for (const side of ['L', 'R']) {
        const list = [...s[side].values()];
        if (!list.length) continue;
        const dir = side === 'R' ? 1 : -1, edge = X0 + (side === 'R' ? g.left + g.w : g.left) * sc;
        list.sort((a, b) => (a.ib - a.ia) - (b.ib - b.ia) || a.ia - b.ia);
        const placed = [];
        for (const b of list) { let lane = 0; while (placed.some(p => p.lane === lane && p.ia <= b.ib && b.ia <= p.ib)) lane++; b.lane = lane; placed.push(b); }
        const up = [], down = [];
        let outer = it.x + dir * it.w * sc / 2;
        for (const b of list) {
          b.dir = dir;
          const ct = b.ia * ROW_H, cb = (b.ib + 1) * ROW_H;
          if (cb <= vt) { up.push(b); continue; }
          if (ct >= vb) { down.push(b); continue; }
          const y0 = ly(Math.max(ct, vt)), y1 = ly(Math.min(cb, vb)), x = edge + dir * (GX + b.lane * LW), h = dir * D, hx = x + h / 2;
          const ym = (y0 + y1) / 2, r = Math.min(D / 2, (y1 - y0) / 4), cutT = ct < vt, cutB = cb > vb;
          b.nx = x + h; b.ny = ym;
          Q.br += (cutT ? `M${f(hx)},${f(y0)}` : `M${f(x)},${f(y0)}Q${f(hx)},${f(y0)} ${f(hx)},${f(y0 + r)}`) +
            `L${f(hx)},${f(ym - r)}Q${f(hx)},${f(ym)} ${f(b.nx)},${f(ym)}Q${f(hx)},${f(ym)} ${f(hx)},${f(ym + r)}` +
            (cutB ? `L${f(hx)},${f(y1)}` : `L${f(hx)},${f(y1 - r)}Q${f(hx)},${f(y1)} ${f(x)},${f(y1)}`);
          outer = dir > 0 ? Math.max(outer, b.nx) : Math.min(outer, b.nx);
        }
        up.sort((a, b) => b.ib - a.ib);
        down.sort((a, b) => a.ia - b.ia);
        const x = edge + dir * GX;
        const tick = (b, y) => { b.nx = x + dir * D; b.ny = y; Q.br += `M${f(x)},${f(y)}L${f(b.nx)},${f(y)}`; };
        up.forEach((b, j) => tick(b, ly(vt) - j * STK));
        down.forEach((b, j) => tick(b, ly(vb) + j * STK));
        s['o' + side] = outer;
      }
    }
    // 3. связи: кривая от носа к носу (или к краю карточки), выходит и входит поперёк края; стрелка — у «куда»
    const endOf = (b, it, to) => {
      if (b && b.nx != null) return { x: b.nx, y: b.ny, ux: b.dir, uy: 0 };
      const p = edgePoint(it, to), hw = it.w * it.s / 2;
      return Math.abs(Math.abs(p.x - it.x) - hw) < 0.5 ? { x: p.x, y: p.y, ux: Math.sign(p.x - it.x) || 1, uy: 0 } : { x: p.x, y: p.y, ux: 0, uy: Math.sign(p.y - it.y) || 1 };
    };
    for (const L of links) {
      const Q = LY[upper(L.A) || upper(L.B) ? 1 : 0];
      const pa = endOf(L.ba, L.A, L.bb && L.bb.nx != null ? { x: L.bb.nx, y: L.bb.ny } : L.B);
      const pb = endOf(L.bb, L.B, { x: pa.x, y: pa.y });
      const dist = Math.hypot(pb.x - pa.x, pb.y - pa.y), kk = clamp(dist * 0.45, 26 / z, 420);
      const c1x = pa.x + pa.ux * kk, c1y = pa.y + pa.uy * kk, c2x = pb.x + pb.ux * kk, c2y = pb.y + pb.uy * kk;
      const hl = 10 * u, ex = pb.x + pb.ux * hl * 0.6, ey = pb.y + pb.uy * hl * 0.6;   // кривая кончается у основания стрелки
      Q.ln += `M${f(pa.x)},${f(pa.y)}C${f(c1x)},${f(c1y)} ${f(c2x)},${f(c2y)} ${f(ex)},${f(ey)}`;
      Q.ah += head(pb.x, pb.y, -pb.ux, -pb.uy, hl, 4.5 * u);
      Q.dt += dot(pa.x, pa.y);
      if (L.l.label) {
        const mx = (pa.x + 3 * c1x + 3 * c2x + ex) / 8, my = (pa.y + 3 * c1y + 3 * c2y + ey) / 8;
        pills.push({ e: storyEl('l:' + L.l.id, 'lcm-sp', L.l.label, used, Q.top), x: mx, y: my });
      }
    }
    // 4. заметки: выноска сбоку на стороне скобки, короткая линия к носу; несколько у карточки — стопкой без наложения
    const byCard = new Map();
    for (const N of notes) { const key = N.it.id + N.side; if (!byCard.has(key)) byCard.set(key, []); byCard.get(key).push(N); }
    for (const list of byCard.values()) {
      const it = list[0].it, side = list[0].side, dir = side === 'R' ? 1 : -1, s = sides.get(it.id), Q = LY[upper(it) ? 1 : 0];
      const outer = s && s['o' + side] != null ? s['o' + side] : it.x + dir * it.w * it.s / 2;
      for (const N of list) N.a = N.b && N.b.nx != null ? { x: N.b.nx, y: N.b.ny } : { x: it.x + dir * it.w * it.s / 2, y: it.y };
      list.sort((a, b) => a.a.y - b.a.y);
      let low = -Infinity;
      for (const N of list) {
        const e = storyEl('n:' + N.n.id, 'lcm-sn', N.n.text, used, Q.top, noteMark(N.n)), w = e._w * k, h = e._h * k;
        e._note = N.n;
        const top = Math.max(N.a.y - h / 2, low + 8 * k), x = dir > 0 ? outer + 18 * k : outer - 18 * k - w;
        low = top + h;
        storyPut(e, x, top, k, false);
        obst.push([x, top, x + w, top + h]);
        const cx = dir > 0 ? x : x + w, cy = clamp(N.a.y, top + 10 * k, top + h - 10 * k);
        Q.nc += `M${f(N.a.x)},${f(N.a.y)}L${f(cx)},${f(cy)}`;
        Q.dt += dot(N.a.x, N.a.y);
      }
    }
    // 5. порядок чтения: широкая мягкая стрелка от главы к следующей, на ней — подпись next. Целится в шапку следующей
    // главы (она — над верхним левым пузырём главы, как её рисует облако), выходит из ближайшего к шапке пузыря своей:
    // углы общей рамки облака бывают пустыми.
    const chs = S.roots.filter(c => c.kind === 'chapter' && !c.rest);
    if (chs.length > 1) {
      const R = new Map();
      for (const it of S.items.values()) {
        if (!live(it) || !it.cl) continue;
        let c = it.cl;
        for (let n = 0; c.parent && n < 64; n++) c = c.parent;
        if (c.kind !== 'chapter') continue;
        const hw = it.w * it.s / 2, hh = it.h * it.s / 2, rc = [it.x - hw, it.y - hh, it.x + hw, it.y + hh];
        let r = R.get(c);
        if (!r) R.set(c, r = { rs: [], top: null, plate: null });
        r.rs.push(rc);
        if (it.kind === 'plate' && !it.fold && it.cl === c) { r.plate = rc; continue; }   // свёрнутая глава: плашка — она же шапка
        // облако главы вокруг пузыря (как его рисует renderHalos): поле растёт с вложенностью, сверху — шапки вложенных групп
        const kk = it.chain ? Math.max(0, it.chain.length - 1 - it.chain.indexOf('c:' + c.id)) : 0;
        const pad = HALO_PAD - HALO_GROW + kk * HALO_NEST, hr = [rc[0] - pad, rc[1] - pad - kk * LAYER_TITLE];
        if (!r.top || hr[1] < r.top[1] - 30 || (hr[1] < r.top[1] + 30 && hr[0] < r.top[0])) r.top = hr;
      }
      const bw = Math.max(14 * u, 7 / z), hw2 = bw * 1.25, hl = bw * 1.6;
      const near = (rs, x, y) => { let b = null, bd = Infinity; for (const q of rs) { const d = Math.hypot(Math.max(0, q[0] - x, x - q[2]), Math.max(0, q[1] - y, y - q[3])); if (d < bd) { bd = d; b = q; } } return b; };
      for (let i = 0; i + 1 < chs.length; i++) {
        const a = R.get(chs[i]), b = R.get(chs[i + 1]), next = chs[i].ch && chs[i].ch.next;
        if (!a || !b) continue;
        if (!b.plate && !b.top) continue;
        const th = chs[i + 1].titleH || LAYER_TITLE;
        const hx0 = b.plate ? b.plate[0] : b.top[0] + 22, hy1 = b.plate ? b.plate[3] : b.top[1] + 8, hy0 = b.plate ? b.plate[1] : hy1 - th;
        // ближний к шапке пузырь своей главы — с полем облака
        const q = near(a.rs, hx0, (hy0 + hy1) / 2), P2 = HALO_PAD * 0.8, s0 = [q[0] - P2, q[1] - P2, q[2] + P2, q[3] + P2];
        let d, mx, my, tip, ux, uy;
        if (s0[3] <= hy0 - 30) {                                          // шапка ниже: вниз, по промежутку, вниз в шапку сверху
          const ex = hx0 + 34, ey = hy0 - 4, sx = clamp(ex, s0[0] + 24, s0[2] - 24), sy = s0[3];
          const mid = Math.max(sy + 26, ey - Math.min(STORY_GAP * 0.5, (ey - sy) / 2)), sg = ex < sx ? -1 : 1;
          const rr = Math.min(60, Math.abs(ex - sx) / 2, (mid - sy) * 0.8, (ey - mid) * 0.8);
          tip = { x: ex, y: ey }; ux = 0; uy = 1;
          d = Math.abs(ex - sx) < 2 ? `M${f(sx)},${f(sy)}L${f(ex)},${f(ey - hl)}`
            : `M${f(sx)},${f(sy)}L${f(sx)},${f(mid - rr)}Q${f(sx)},${f(mid)} ${f(sx + sg * rr)},${f(mid)}L${f(ex - sg * rr)},${f(mid)}Q${f(ex)},${f(mid)} ${f(ex)},${f(mid + rr)}L${f(ex)},${f(ey - hl)}`;
          mx = (sx + ex) / 2; my = mid;
        } else {                                                          // иначе — к началу шапки слева, мягкой кривой
          const ex = hx0 - 6, ey = (hy0 + hy1) / 2;
          let sx, sy, sux = 0, suy = 0;
          if (ex >= s0[2]) { sx = s0[2]; sy = clamp(ey, s0[1] + 20, s0[3] - 20); sux = 1; }
          else if (ey >= s0[3]) { sx = clamp(ex, s0[0] + 20, s0[2] - 20); sy = s0[3]; suy = 1; }
          else if (ex <= s0[0]) { sx = s0[0]; sy = clamp(ey, s0[1] + 20, s0[3] - 20); sux = -1; }
          else { sx = clamp(ex, s0[0] + 20, s0[2] - 20); sy = s0[1]; suy = -1; }
          const kk = clamp(Math.hypot(ex - sx, ey - sy) * 0.45, 40, 360), bx = ex - hl;
          const c1x = sx + sux * kk, c1y = sy + suy * kk, c2x = bx - kk, c2y = ey;
          tip = { x: ex, y: ey }; ux = 1; uy = 0;
          d = `M${f(sx)},${f(sy)}C${f(c1x)},${f(c1y)} ${f(c2x)},${f(c2y)} ${f(bx)},${f(ey)}`;
          mx = (sx + 3 * c1x + 3 * c2x + bx) / 8; my = (sy + 3 * c1y + 3 * c2y + ey) / 8;
        }
        flow += d;
        flowLn += d;
        flowHd += head(tip.x, tip.y, ux, uy, hl, hw2);
        if (next) { const e = storyEl('c:' + chs[i].id, 'lcm-sp next', next, used); storyPut(e, mx, my, k, true); obst.push([mx - e._w * k / 2, my - e._h * k / 2, mx + e._w * k / 2, my + e._h * k / 2]); }
      }
      if (flow) flow = `<g class="flow"><path d="${flow}" style="stroke-width:${f(bw)}px"/><path class="hd" d="${flowHd}"/></g><path class="fl" d="${flowLn}"/>`;
    }
    // подпись связи — у середины кривой; занято (выноска, другая подпись) — чуть выше или ниже, ближайшее свободное место
    for (const P of pills) {
      const w = P.e._w * k + 6 * k, h = P.e._h * k + 4 * k;
      const hit = (x, y) => obst.some(r => x - w / 2 < r[2] && r[0] < x + w / 2 && y - h / 2 < r[3] && r[1] < y + h / 2);
      let y = P.y;
      for (let i = 1; i < 12 && hit(P.x, y); i++) y = P.y + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * h * 0.6;
      if (hit(P.x, y)) y = P.y;
      obst.push([P.x - w / 2, y - h / 2, P.x + w / 2, y + h / 2]);
      storyPut(P.e, P.x, y, k, true);
    }
    const paths = q => (q.ln ? `<path class="gl" d="${q.ln}"/>` : '') +
      (q.br || q.ln ? `<path class="cs" d="${q.br}${q.ln}"/><path class="co" d="${q.br}${q.ln}"/>` : '') +
      (q.nc ? `<path class="nc" d="${q.nc}"/>` : '') + (q.ah ? `<path class="ah" d="${q.ah}"/>` : '') + (q.dt ? `<path class="dt" d="${q.dt}"/>` : '');
    storySvg.innerHTML = flow + paths(LY[0]);
    const top = paths(LY[1]);
    if (top !== storyTop._h) { storyTop._h = top; storyTop.innerHTML = top; }
    for (const [key, e] of storyEls) if (!used.has(key)) { e.remove(); storyEls.delete(key); }
  }
  // Окно дифа всегда по центру карты, что бы ни двигалось под ним (камера, сам блок).
  function placePop() {
    if (pop.hidden) return;
    const pw = pop.offsetWidth || 640, ph = pop.offsetHeight || 450;
    pop.style.left = Math.max(10, (vw - pw) / 2).toFixed(0) + 'px';
    pop.style.top = Math.max(10, (vh - ph) / 2).toFixed(0) + 'px';
  }

  function kick() { if (!raf && !destroyed) raf = requestAnimationFrame(frame); }
  // Ореолы и линии перерисовываются, только когда двигаются пузыри или меняется масштаб; при одном сдвиге камеры
  // задний слой просто едет вместе с картой (композитор, без перерисовки фильтров).
  // Пока что-то движется (раскрытие, линза, масштаб), облако, что сдвинулось целиком или растянулось почти ровно,
  // не перерисовывается (сдвиг/растяжение svg на композиторе); остальные перерисовываются каждый кадр, а облака
  // больше HALO_LIVE_PX пикселей экрана — не чаще раза в HALO_STEP мс (renderHalos); карточки, что только едут, —
  // своими слоями (applyItems).
  const HALO_STEP = 90, HALO_LIVE_PX = 400000;
  let lupaIt = null;                                       // карточка под лупой (targets)
  let hcam = null, linesDirty = true, haloT = -1e9, haloStale = false;
  const dirty = () => { hcam = null; linesDirty = true; storyDirty = true; };
  function frame(t) {
    raf = 0;
    const dt = lastT ? clamp(t - lastT, 1, 50) : 16.7;
    lastT = t;
    let moving = stepCamera(dt);
    targets();
    const itemsMoving = physics(dt) > 0.25;
    if (itemsMoving) moving = true;
    applyWorld();
    applyItems(itemsMoving);
    placeGhosts();
    if (itemsMoving || !hcam || hcam.z !== cam.z || (!moving && (haloStale || hcam.x !== cam.x || hcam.y !== cam.y))
      || Math.abs(cam.x - hcam.x) > vw * HALO_OVER * 0.8 || Math.abs(cam.y - hcam.y) > vh * HALO_OVER * 0.8) {
      // в покое — точно; в ходе — перерисовка облаков не чаще раза в HALO_STEP, при масштабе слой облаков растянут от
      // последней полной отрисовки, полная — когда масштаб или сдвиг ушли от неё далеко
      const exact = !moving || !hcam, step = t - haloT >= HALO_STEP;
      const far = !!hcam && (cam.z / hcam.z < 0.8 || cam.z / hcam.z > 1.25
        || Math.abs(cam.x - hcam.x) > vw * HALO_OVER * 0.8 || Math.abs(cam.y - hcam.y) > vh * HALO_OVER * 0.8);
      const zoomMap = !exact && hcam.z !== cam.z && !(far && step), redraw = exact || step;
      if (redraw) haloT = t;
      haloStale = renderHalos(redraw, zoomMap, exact);
      if (!zoomMap) hcam = { x: cam.x, y: cam.y, z: cam.z };   // растянутый слой — от прежней камеры: в покое перерисуется
      back.style.transform = '';
    } else {
      back.style.transform = `translate(${(snapPx(cam.x) - snapPx(hcam.x)).toFixed(2)}px,${(snapPx(cam.y) - snapPx(hcam.y)).toFixed(2)}px)`;
    }
    let titlesMoving = false;
    if (titleAnim) { placeTitles(); titlesMoving = titleAnim; }     // шапка облака доезжает после скачка
    // передний слой — отдельным слоем композитора (сдвиг без перерисовки карточек; в конце инерции слой не снимается,
    // текст не перерастеризуется); при масштабе — без него, чтобы текст перерисовывался чётко
    const camOnly = cam.zT === cam.z;
    if (camOnly !== !!world._wc) { world._wc = camOnly; world.style.willChange = camOnly ? 'transform' : ''; }
    if (S.storyOn ? itemsMoving || linesDirty || storyDirty || storyZ !== cam.z : storyEls.size || storySvg.firstChild || storyTop.firstChild) drawStory();
    if (itemsMoving || linesDirty) { drawLines(); linesDirty = false; }
    placePop();
    if (S.dropCheck && !S.dropCheck.items.some(i => i.fling || i.held)) { const dc = S.dropCheck; S.dropCheck = null; mergeDrop(dc); moving = true; }
    if (moving || titlesMoving) kick(); else { lastT = 0; reap(); }
  }
  function reap() {
    for (const [id, it] of S.items) if (it.dying && it.o <= 0.02) { if (it.kind === 'pile') dropPileAp(it); it.el.remove(); S.items.delete(id); }
  }

  // ---------- камера ----------
  // Колесо копит целевой масштаб (cam.zT), камера догоняет его экспоненциально (~150 мс), держа точку под курсором.
  // Сдвиг — с инерцией после отпускания и «резиновыми» краями: за границы содержимого тянется с сопротивлением,
  // потом пружинит обратно.
  const setAnchor = (mx, my) => { cam.ax = mx; cam.ay = my; cam.wx = (mx - cam.x) / cam.z; cam.wy = (my - cam.y) / cam.z; };
  // границы камеры — по местам карточек без лупы и толкания: увеличение под курсором не двигает камеру (иначе у края
  // карты лупа и камера раскачивают друг друга — дёргается вся картинка)
  function camBounds() {
    const b = worldBox(true);
    if (!b) return null;
    if (G) for (const e of G.els) if (e._s) {            // призраки — тоже содержимое: камера не отталкивает их за край
      b.x0 = Math.min(b.x0, e._x); b.y0 = Math.min(b.y0, e._y); b.x1 = Math.max(b.x1, e._x + e._w * e._s); b.y1 = Math.max(b.y1, e._y + e._h * e._s);
    }
    const z = cam.z;
    return { lx: vw * 0.3 - b.x1 * z, hx: vw * 0.7 - b.x0 * z, ly: vh * 0.3 - b.y1 * z, hy: vh * 0.7 - b.y0 * z };
  }
  function rubber(v, lo, hi) {
    const R = 0.22 * Math.max(vw, vh), f = o => R * (1 - 1 / (1 + o * 0.55 / R));
    return v < lo ? lo - f(lo - v) : v > hi ? hi + f(v - hi) : v;
  }
  function stepCamera(dt) {
    let moving = false;
    if (cam.tx != null) {
      const dx = cam.tx - cam.x, dy = cam.ty - cam.y;
      if (Math.hypot(dx, dy) < 0.5) { cam.x = cam.tx; cam.y = cam.ty; cam.tx = cam.ty = null; }
      else { cam.x += dx * 0.2; cam.y += dy * 0.2; moving = true; }
    }
    const zooming = cam.zT !== cam.z;
    if (zooming) {
      const lz = Math.log(cam.zT / cam.z);
      cam.z = Math.abs(lz) < 0.0008 ? cam.zT : cam.z * Math.exp(lz * (1 - Math.exp(-dt / ZOOM_TAU)));
      cam.x = cam.ax - cam.wx * cam.z; cam.y = cam.ay - cam.wy * cam.z;
      moving = true;
    }
    const panning = drag && drag.moved && !drag.item && !drag.group;
    if (!panning && cam.tx == null) {
      let B = null;
      if (cam.vx || cam.vy) {
        cam.x += cam.vx * dt; cam.y += cam.vy * dt;
        B = camBounds();
        const out = B && (cam.x < B.lx || cam.x > B.hx || cam.y < B.ly || cam.y > B.hy);
        const k = Math.exp(-dt / (out ? 40 : PAN_TAU));
        cam.vx *= k; cam.vy *= k;
        if (Math.hypot(cam.vx, cam.vy) < 0.01) cam.vx = cam.vy = 0;
        moving = true;
      }
      if (!zooming) {
        B = B || camBounds();
        if (B) {
          const gx = clamp(cam.x, B.lx, B.hx), gy = clamp(cam.y, B.ly, B.hy);
          if (Math.abs(gx - cam.x) > 0.4 || Math.abs(gy - cam.y) > 0.4) {
            const a = 1 - Math.exp(-dt / RUBBER_TAU);
            cam.x += (gx - cam.x) * a; cam.y += (gy - cam.y) * a;
            moving = true;
          } else { cam.x = gx; cam.y = gy; }
        }
      }
      if (!zooming && cam.ax != null) setAnchor(cam.ax, cam.ay);
    }
    return moving;
  }
  const area = () => ({ l: 20, t: LABEL_H + 10, r: vw - (legendOpen ? LEGEND_W : 120), b: vh - 30 });
  function worldBox(useHome) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const it of S.items.values()) {
      if (it.dying || !it.vis) continue;
      const s = useHome ? baseS(it) : it.s, x = useHome ? it.hx : it.x, y = useHome ? it.hy : it.y;
      const k = it.chain ? it.chain.length - 1 : 0, pad = HALO_PAD + k * HALO_NEST, top = pad + (k + 1) * LAYER_TITLE;
      x0 = Math.min(x0, x - it.w * s / 2 - pad); x1 = Math.max(x1, x + it.w * s / 2 + pad);
      y0 = Math.min(y0, y - it.h * s / 2 - top); y1 = Math.max(y1, y + it.h * s / 2 + pad);
    }
    return isFinite(x0) ? { x0, y0, x1, y1 } : null;
  }
  function fit(immediate, useHome) {
    const b = worldBox(useHome), A = area();
    if (!b) return;
    const z = clamp(Math.min((A.r - A.l) / (b.x1 - b.x0), (A.b - A.t) / (b.y1 - b.y0)), 0.12, 1.6);
    cam.z = cam.zT = z;
    cam.vx = cam.vy = 0;
    const x = (A.l + A.r) / 2 - (b.x0 + b.x1) / 2 * z, y = (A.t + A.b) / 2 - (b.y0 + b.y1) / 2 * z;
    if (immediate) { cam.x = x; cam.y = y; cam.tx = cam.ty = null; } else { cam.tx = x; cam.ty = y; }
    kick();
  }
  // Где пузырь встанет, когда раскрытия доедут: его место плюс сдвиг от линз итогового размера. Пока соседняя
  // раскрытая карточка сворачивается, пузырь ещё едет назад — камера целится туда, куда он приедет.
  function settledAt(it) {
    if (it.held || it.fling || it.hx == null) return { x: it.x, y: it.y };
    const out = { x: 0, y: 0 };
    for (const o of visItems()) if (o !== it && !o.held && !o.fling && o.hx != null) { const F = lensOf(o, true); if (F) lensShift(F, it, out, true); }
    return { x: it.hx + out.x, y: it.hy + out.y };
  }
  // Камера на прямоугольник мира после клика. Клик — значит, читаемо уже сейчас: камера никогда не приближает.
  // Влезает в окно — сдвиг ровно настолько, чтобы стал виден целиком; не влезает — плавно отъезжает, пока не влезет.
  function revealRect(x0, y0, x1, y1) {
    if (cam.zT !== cam.z) { cam.z = cam.zT; cam.x = cam.ax - cam.wx * cam.z; cam.y = cam.ay - cam.wy * cam.z; }
    cam.vx = cam.vy = 0;
    const A = area(), z = cam.z, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const z2 = Math.max(0.08, Math.min(z, 0.97 * Math.min((A.r - A.l) / Math.max(1, x1 - x0), (A.b - A.t) / Math.max(1, y1 - y0))));
    // отъезд — вокруг центра рамки (он остаётся на экране, где был), потом сдвиг, чтобы рамка целиком вошла в окно
    let tx = (cam.tx ?? cam.x) + cx * (z - z2), ty = (cam.ty ?? cam.y) + cy * (z - z2);
    const X0 = x0 * z2 + tx, X1 = x1 * z2 + tx, Y0 = y0 * z2 + ty, Y1 = y1 * z2 + ty;
    if (X0 < A.l) tx += A.l - X0; else if (X1 > A.r) tx -= X1 - A.r;
    if (Y0 < A.t) ty += A.t - Y0; else if (Y1 > A.b) ty -= Y1 - A.b;
    if (z - z2 < 1e-4) {
      if (Math.abs(tx - (cam.tx ?? cam.x)) < 1 && Math.abs(ty - (cam.ty ?? cam.y)) < 1) return;
      cam.tx = tx; cam.ty = ty; kick(); return;
    }
    // масштаб и сдвиг одним ходом: неподвижная на экране точка мира, пока z → z2, приводит камеру ровно в (tx, ty)
    const wx = (tx - cam.x) / (z - z2), wy = (ty - cam.y) / (z - z2);
    cam.tx = cam.ty = null;
    cam.wx = wx; cam.wy = wy; cam.ax = cam.x + wx * z; cam.ay = cam.y + wy * z;
    cam.zT = z2;
    kick();
  }
  // Пузырь размера s — там, где он встанет.
  function reveal2(it, s) {
    const p = settledAt(it), hw = it.w * s / 2, hh = it.h * s / 2;
    revealRect(p.x - hw, p.y - hh, p.x + hw, p.y + hh);
  }
  // Все раскрытые карточки разом (с Ctrl их несколько), там, где они встанут.
  function revealExp() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const it of S.items.values()) {
      if (!it.exp || it.dying) continue;
      const p = settledAt(it), hw = it.w * it.expS / 2, hh = it.h * it.expS / 2;
      x0 = Math.min(x0, p.x - hw); x1 = Math.max(x1, p.x + hw); y0 = Math.min(y0, p.y - hh); y1 = Math.max(y1, p.y + hh);
    }
    if (isFinite(x0)) revealRect(x0, y0, x1, y1);
  }

  // ---------- закрепление карточек (переживает перезапуск) ----------
  const stateKey = () => 'lcm.view.' + ((S.g && (S.g.sheet || S.g.subtitle || S.g.title)) || 'map');
  function loadState() {
    let st = null;
    try { if (typeof studio.viewState === 'function') st = studio.viewState(); } catch (_) { st = null; }
    if (!st && S.g && S.g.view && typeof S.g.view === 'object') st = S.g.view;
    if (!st && typeof studio.saveViewState !== 'function') try { st = JSON.parse(localStorage.getItem(stateKey()) || 'null'); } catch (_) { st = null; }
    return st && typeof st === 'object' ? st : {};
  }
  function viewState() {
    const pins = {};
    for (const [id, p] of Object.entries(S.pins)) pins[id] = [Math.round(p[0]), Math.round(p[1])];
    const folds = {};
    for (const [fid, f] of Object.entries(S.folds)) folds[fid] = { cl: f.cl, ids: f.ids.slice(), rel: f.rel || {} };
    return { pins, folds, shut: [...S.shut], open: [...S.open], seen: [...S.seen], story: S.storySig || '' };
  }
  function saveState() {
    const st = viewState();
    try {
      if (typeof studio.saveViewState === 'function') studio.saveViewState(st);
      else localStorage.setItem(stateKey(), JSON.stringify(st));
    } catch (_) { /* нет хранилища — закрепление живёт до закрытия */ }
  }
  // Место без линз для показанного места пузыря (отпустили у раскрытой карточки): обратное поле — простым
  // повторением b = p − сдвиг(b) (сдвиг вне прежнего края линзы меняется медленнее места, повторение сходится).
  function unlens(it) {
    const lenses = [];
    for (const o of S.items.values()) if (o !== it && !o.dying && o.vis && o.bx != null) { const F = lensOf(o); if (F) lenses.push(F); }
    const px = it.x, py = it.y, off = { x: 0, y: 0 };
    it.bx = px; it.by = py; it.lx = it.ly = 0;
    if (!lenses.length) return;
    for (let i = 0; i < 16; i++) {
      off.x = off.y = 0;
      for (const F of lenses) lensShift(F, it, off);
      const nx = px - off.x, ny = py - off.y, d = Math.abs(nx - it.bx) + Math.abs(ny - it.by);
      it.bx = nx; it.by = ny;
      if (d < 0.1) { it.lx = off.x; it.ly = off.y; return; }
    }
    it.bx = px; it.by = py;                              // не сошлось (отпустили на саму линзу) — место как есть
  }
  function pinAt(it) {
    unlens(it);
    it.pin = [it.bx, it.by]; it.hx = it.bx; it.hy = it.by;
    S.pins[it.id] = it.pin;
    it.placed = true;
    it.el.classList.add('pinned');
    it.el.title = T('mv.pinnedTip');
    saveState();
  }
  function unpin(it) {
    if (!it.pin) return;
    it.pin = null;
    it.placed = false;                                   // встанет к своей группе на свободное место
    delete S.pins[it.id];
    it.el.classList.remove('pinned');
    it.el.removeAttribute('title');
    if (it.kind === 'asset') it.el.title = it.d.file || '';
    if (it.kind === 'pile') it.el.title = it.tip || '';
    layoutHomes();
    saveState();
    kick();
  }

  // ---------- свёрнутые куски ----------
  // Места карточек свёрнутого куска хранятся относительно его плашки: rel[id] = [dx, dy, закреплена].
  function absOfFold(f, plate) {
    const out = {};
    for (const [id, r] of Object.entries((f && f.rel) || {})) out[id] = [plate.hx + r[0], plate.hy + r[1], r[2]];
    return out;
  }
  const relTo = (abs, plate) => { const rel = {}; for (const [id, a] of Object.entries(abs)) rel[id] = [Math.round(a[0] - plate.hx), Math.round(a[1] - plate.hy), a[2] ? 1 : 0]; return rel; };
  // Поставить пузыри на ближайшие свободные места от их нынешних (hx, hy), по очереди; стоящие не двигаются.
  function settleFree(list) {
    const mine = new Set(list), occ = [...S.items.values()].filter(o => !o.dying && o.placed && !mine.has(o)), STEP = 12;
    for (const i of list) {
      const hw = i.w * baseS(i) / 2, hh = i.h * baseS(i) / 2;
      const obs = occ.map(o => { const g = gapOf(i, o) - 0.5, ow = o.w * baseS(o) / 2 + g, oh = o.h * baseS(o) / 2 + g; return [o.hx - ow, o.hy - oh, o.hx + ow, o.hy + oh]; });
      const free = (x, y) => !obs.some(r => x - hw < r[2] && r[0] < x + hw && y - hh < r[3] && r[1] < y + hh);
      let best = null;
      for (let ring = 0; ring <= 100 && !best; ring++) {
        const cand = [];
        if (!ring) cand.push([0, 0]);
        else for (let t = -ring; t < ring; t++) cand.push([t, -ring], [ring, t], [-t, ring], [-ring, -t]);
        cand.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
        for (const [u, v] of cand) if (free(i.hx + u * STEP, i.hy + v * STEP)) { best = [i.hx + u * STEP, i.hy + v * STEP]; break; }
      }
      if (best) { i.hx = best[0]; i.hy = best[1]; }
      i.placed = true;
      occ.push(i);
    }
  }
  // «−» у заголовка куска: свернуть только этот кусок (связное облако) в плашку — к шапке, под мышь (at; без него — в
  // середину куска); места карточек — запомнить.
  function foldPiece(items, cl, at) {
    items = items.filter(i => !i.dying);
    const ids = [], abs = {};
    let pinned = false, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of items) {
      if (i.fold) { const f = S.folds[i.fold]; if (f) { ids.push(...f.ids); Object.assign(abs, absOfFold(f, i)); } delete S.folds[i.fold]; delete S.pins[i.id]; }
      else if (isFileItem(i)) { ids.push(...idsOf(i)); abs[i.id] = [i.hx, i.hy, !!i.pin]; delete S.pins[i.id]; }
      else if (i.kind === 'chip') { abs[i.id] = [i.hx, i.hy, !!i.pin]; continue; }
      else continue;
      if (i.pin) pinned = true;
      x0 = Math.min(x0, i.hx); y0 = Math.min(y0, i.hy); x1 = Math.max(x1, i.hx); y1 = Math.max(y1, i.hy);
    }
    if (!ids.length) return;
    for (const id of ids) delete S.pins[id];
    const fid = 'f' + Date.now().toString(36) + (++foldSeq);
    S.folds[fid] = { cl: cl.id, ids };
    materialize(true);
    layoutHomes(at || { x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
    const p = S.items.get('f:' + fid);
    if (p) {
      p.born = false; p.x = p.px = p.hx; p.y = p.py = p.hy; p.s = 0.05; p.o = 0;
      S.folds[fid].rel = relTo(abs, p);
      if (pinned) pinAt(p);                              // кусок был утащен — плашка помнит место
    }
    saveState();
    kick();
  }
  // Кусок, влитый в раскрытое облако: форма куска та же, но весь он встаёт вплотную к ближайшей карточке облака
  // (обычный зазор группы) — со стороны, откуда его принесли; иначе развернулся бы на прежних местах и остался оторван.
  function hugInto(list, targets) {
    const box = arr => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const i of arr) { const hw = i.w * baseS(i) / 2, hh = i.h * baseS(i) / 2; x0 = Math.min(x0, i.hx - hw); y0 = Math.min(y0, i.hy - hh); x1 = Math.max(x1, i.hx + hw); y1 = Math.max(y1, i.hy + hh); }
      return { x0, y0, x1, y1 };
    };
    const B = box(list);
    let T = null, td = Infinity;
    for (const t of targets) { const b = box([t]), d = Math.max(b.x0 - B.x1, B.x0 - b.x1, b.y0 - B.y1, B.y0 - b.y1); if (d < td) { td = d; T = b; } }
    if (!T) return;
    const sepX = Math.max(T.x0 - B.x1, B.x0 - T.x1), sepY = Math.max(T.y0 - B.y1, B.y0 - T.y1);
    const side = (b0, b1, t0, t1) => (b0 + b1) / 2 < (t0 + t1) / 2 ? t0 - GAP - b1 : t1 + GAP - b0;   // вплотную сбоку
    const span = (b0, b1, t0, t1) => b1 < t0 ? t0 - b0 : b0 > t1 ? t1 - b1 : 0;                          // поперёк — хоть краем напротив
    const dx = sepX >= sepY ? side(B.x0, B.x1, T.x0, T.x1) : span(B.x0, B.x1, T.x0, T.x1);
    const dy = sepX >= sepY ? span(B.y0, B.y1, T.y0, T.y1) : side(B.y0, B.y1, T.y0, T.y1);
    for (const i of list) { i.hx += dx; i.hy += dy; }
  }
  // Развернуть свёрнутый кусок: карточки — ровно на свои места (относительно плашки, если её двигали); место занято —
  // ближайшее свободное; без запомненного места — у плашки. Стоящие не двигаются. into — карточки раскрытого облака,
  // в которое кусок влили: он встаёт вплотную к нему (hugInto).
  function unfold(fid, hint, pinNew, into) {
    const from = S.items.get('f:' + fid), f = S.folds[fid];
    const abs = from && !from.dying ? absOfFold(f, from) : {};
    delete S.folds[fid];
    delete S.pins['f:' + fid];
    const before = new Set([...S.items.values()].filter(i => !i.dying).map(i => i.id));
    materialize(true);
    const fresh = [...S.items.values()].filter(it => !it.dying && !before.has(it.id));
    const back = fresh.filter(it => abs[it.id]);
    for (const it of back) { it.hx = abs[it.id][0]; it.hy = abs[it.id][1]; }
    if (into && into.length && back.length) hugInto(back, into);
    settleFree(back);
    layoutHomes(hint);
    for (const it of fresh) {
      it.born = false;
      it.x = from ? from.x : it.hx; it.y = from ? from.y : it.hy; it.px = it.x; it.py = it.y;
      it.s = 0.05; it.o = 0;
      if (it.kind !== 'chip' && (pinNew || (abs[it.id] && abs[it.id][2]))) { it.pin = [it.hx, it.hy]; S.pins[it.id] = it.pin; it.el.classList.add('pinned'); it.el.title = T('mv.pinnedTip'); }
    }
    saveState();
    kick();
  }
  // Отпустили кусок рядом с куском той же группы — слить, как жидкость: свёрнутый со свёрнутым — одна плашка;
  // свёрнутый в раскрытый — раскрывается в нём (пришедшие — на свободные места у края, облако стоит); раскрытый в
  // свёрнутый — сворачивается в эту плашку.
  const MERGE_D = 2 * (HALO_PAD - HALO_GROW) + 1.8 * HALO_SIGMA;
  function mergeDrop({ items, cl }) {
    items = items.filter(i => !i.dying);
    if (!items.length || !cl) return;
    const mine = new Set(items);
    const near = (a, b) => Math.max(Math.abs(a.x - b.x) - (a.w * a.s + b.w * b.s) / 2, Math.abs(a.y - b.y) - (a.h * a.s + b.h * b.s) / 2) < MERGE_D;
    // сливаются только куски одного исходного облака: своё облако, не вложенное и не соседнее
    const ofCl = o => o.fold ? S.folds[o.fold] && S.folds[o.fold].cl === cl.id : isFileItem(o) && o.cl === cl;
    const hits = [...S.items.values()].filter(o => !o.dying && !mine.has(o) && ofCl(o) && items.some(i => near(i, o)));
    if (!hits.length) return;
    const X = items.length === 1 && items[0].fold ? items[0] : null;
    if (X) {
      if (hits.some(o => !o.fold)) { unfold(X.fold, { x: X.hx, y: X.hy }, true, hits.filter(o => !o.fold)); return; }
      const tgt = hits[0], into = S.folds[tgt.fold], f = S.folds[X.fold];
      into.ids.push(...f.ids);
      into.rel = Object.assign(into.rel || {}, relTo(absOfFold(f, X), tgt));
      delete S.folds[X.fold]; delete S.pins[X.id];
    } else {
      const tgt = hits.find(o => o.fold);
      if (!tgt) return;
      const into = S.folds[tgt.fold], abs = {};
      for (const i of items) {
        if (i.fold ? !S.folds[i.fold] || S.folds[i.fold].cl !== cl.id : i.cl !== cl) continue;   // чужое облако не вливается
        if (i.fold) { const f = S.folds[i.fold]; if (f && f !== into) { into.ids.push(...f.ids); Object.assign(abs, absOfFold(f, i)); delete S.folds[i.fold]; delete S.pins[i.id]; } }
        else if (isFileItem(i)) { into.ids.push(...idsOf(i)); abs[i.id] = [i.hx, i.hy, 1]; delete S.pins[i.id]; }
        else if (i.kind === 'chip') abs[i.id] = [i.hx, i.hy, 1];
      }
      into.rel = Object.assign(into.rel || {}, relTo(abs, tgt));
    }
    materialize(true);
    layoutHomes();
    saveState();
    kick();
  }
  // Раскрытое облако под точкой экрана (за поле ореола): внутренние группы первыми; внешние области — только за заголовок.
  function haloAt(p) {
    const ox = hcam ? cam.x - hcam.x : 0, oy = hcam ? cam.y - hcam.y : 0, x = p.x - ox, y = p.y - oy;
    for (const H of [...S.halo.values()].sort((a, b) => b.depth - a.depth)) {
      if (H.g.classList.contains('outer') || H.svg.style.display === 'none' || !H.comps) continue;
      for (const c of H.comps) if (c.items.some(i => !i.fold) && c.rects.some(r => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1)) return { H, c };
    }
    return null;
  }

  // ---------- действия ----------
  function select(id) {
    S.selected = id;
    if (BK && BK.it.id !== id) dropBack();
    for (const it of S.items.values()) it.el.classList.toggle('sel', it.id === id);
    updateHot();
    rebuildEdges();
    if (id) studio.select(id);
    kick();
  }
  function expand(it, keepOthers) {
    if (!keepOthers) for (const o of S.items.values()) if (o !== it && o.exp) collapse(o);
    if (it.exp) return;
    it.exp = true;
    // раскрытая — читаемого размера (0.95 экрана), но не меньше, чем есть: приближен — уже читаемо, не растёт сверх
    it.expS = clamp(0.95 / cam.zT, Math.max(it.s, baseS(it)), 2.4);
    it.el.classList.add('exp');
    cardNavUpdate(it);
    storyDirty = true;
    revealExp();
    kick();
  }
  function collapse(it) {
    it.exp = false; it.el.classList.remove('exp');
    if (BK && BK.it === it) dropBack();
    storyDirty = true;
    if (G && G.host === it) closeGhosts();
    paintRows(it.el.querySelector('.lcm-code'));       // окно строк — снова у видимой части
    kick();
  }
  function collapseAll() { for (const it of S.items.values()) if (it.exp) collapse(it); }

  // Окно дифа: у ассета на карте (рядом с ним) или без блока (openDiff — закоммиченные, запушенные файлы).
  function openAsset(it, section) {
    if (popItem && popItem !== it) closePop();
    if (section !== undefined && section !== it.section) { it.section = section; it.popScroll = null; fill(it); measure(it); }
    const d = it.d, df = diffOf(d, it.section);
    popItem = it;
    it.el.classList.add('open');
    showDiff({ file: d.file, label: d.label, hunks: df.hunks, rev: df.rev, section: df.section, snippet: d.snippet, state: fileStateOf(d, df),
      baseRev: d.baseRev, binary: !!d.binary, code: !isAssetFile(d.file), scroll: it.popScroll, owner: it });
    reveal2(it, it.s);
  }
  // Строка пачки: подсветить (и прокрутить список к ней); клик по строке — окно дифа этого файла у пачки.
  function markRow(it, id, scroll) {
    it.row = id;
    for (const r of it.el.querySelectorAll('.lcm-pr.on')) r.classList.remove('on');
    const r = [...it.el.querySelectorAll('.lcm-pr')].find(x => x.dataset.f === String(id));
    if (!r) return;
    r.classList.add('on');
    if (scroll) { const L = r.parentElement; L.scrollTop = Math.max(0, r.offsetTop - (L.clientHeight - r.offsetHeight) / 2); }
  }
  // Файл пачки раскрывается прямо в пачке: под строкой — его диф (до PILE_DIFF_ROWS строк, дальше — прокрутка внутри).
  // Раскрыт один файл за раз; пачка растёт, когда диф уже прочитан (соседи раздвигаются одним ходом).
  function openPileDiff(it, id, section, scroll) {
    const m = S.nodes.get(id);
    if (!m) return;
    if (popItem === it) closePop();
    const df = diffOf(m, section), tok = it.pdTok = {}, same = it.pdiff && it.pdiff.id === id;
    it.pdId = id; it.pdSection = section;
    markRow(it, id, scroll);
    const put = (html, first) => {
      if (it.pdTok !== tok) return;
      it.pdiff = { id, html, scroll: same ? null : { t: first, l: 0 } };
      fill(it); measure(it);
      const L = it.el.querySelector('.lcm-pls'), r = it.el.querySelector('.lcm-pr.on');
      if (L && r && !same) L.scrollTop = Math.max(0, r.offsetTop - PILE_ROW);
      kick();
    };
    const pk = previewKind(m.file), o = { file: m.file, hunks: df.hunks, rev: df.rev, section: df.section, snippet: m.snippet, state: fileStateOf(m, df), baseRev: m.baseRev, binary: !!m.binary, code: false };
    const apKey = pk && [id, df.section, df.rev, m.baseRev, o.state].join('|');
    if (pk && same && it.pdiff.apKey === apKey) return;   // то же превью уже открыто
    dropPileAp(it);
    if (pk) {                                            // картинка / звук / FBX: старая и новая версия рядом, AP_H высотой
      const ap = mountPreview(o, pk);
      it.pdiff = { id, html: '', ap, apKey, scroll: null };
      fill(it); measure(it);
      const L = it.el.querySelector('.lcm-pls'), r = it.el.querySelector('.lcm-pr.on');
      if (L && r) L.scrollTop = Math.max(0, r.offsetTop - PILE_ROW);
      kick();
      return;
    }
    loadDiff({ file: m.file, hunks: df.hunks, rev: df.rev, snippet: m.snippet, state: fileStateOf(m, df), baseRev: m.baseRev, binary: !!m.binary, code: false }, {
      show: rr => put(`<div class="lcm-rows">${rr.html}</div>`, rr.blocks.length ? Math.max(0, (rr.blocks[0] - 2) * ROW_H) : 0),
      plaque: () => put(`<div class="lcm-bin">${esc(T('mv.binary'))}</div>`, 0),
    });
  }
  function dropPileAp(it) { if (it.pdiff && it.pdiff.ap) { it.pdiff.ap.dispose(); it.pdiff.ap = null; } }
  function closePileDiff(it) {
    dropPileAp(it);
    it.pdTok = null; it.pdId = null;
    if (!it.pdiff) { if (it.row != null) { it.row = null; fill(it); } return; }
    it.pdiff = null; it.row = null;
    fill(it); measure(it); kick();
  }
  function showDiff(o) {
    const file = o.file || '', [ty, color] = isAssetFile(file) ? assetType(file) : [T('mv.code'), NEUTRAL], [a, r] = counts(o.hunks);
    pop.style.setProperty('--t', color);
    pop.style.setProperty('--st', STATE_COLOR[o.state] || STATE_COLOR.mod);
    pop.querySelector('b').textContent = basename(file) || o.label || '';
    pop.querySelector('b').title = file;
    const setTy = (na, nr) => { pop.querySelector('.ty').textContent = `${T(ty)} · +${na} −${nr}${o.section ? ' · ' + T(SECTION_LABEL[o.section] || o.section) : ''}`; };
    setTy(a, r);
    pop.hidden = false;
    popDim.hidden = false;
    popCode.innerHTML = `<div class="lcm-load">${esc(T('mv.loading', { name: basename(file) || T('mv.code') }))}</div>`;
    popBlocks = []; popIdx = 0; navUpdate();
    placePop();
    const tok = popTok = {};
    dropPopAp();
    const pk = previewKind(file);
    if (pk) {                                            // картинка / звук / FBX: старая и новая версия рядом
      popAp = mountPreview(o, pk);
      popCode.textContent = '';
      popCode.appendChild(popAp.node);
      return;
    }
    loadDiff(o, {
      show: rr => {
        if (popTok !== tok) return;
        popCode.innerHTML = `<div class="lcm-rows">${rr.html}</div>`;
        popBlocks = rr.blocks;
        if (o.scroll) { popCode.scrollTop = o.scroll.t; popCode.scrollLeft = o.scroll.l; syncIdx(); }
        else goBlock(0);
      },
      plaque: () => { if (popTok === tok) { popCode.innerHTML = `<div class="lcm-bin">${esc(T('mv.binary'))}</div>`; popBlocks = []; navUpdate(); } },
      delRows: n => { if (popTok === tok) setTy(0, n); },
    });
  }
  // Чтение и разметка дифа файла (окно дифа и раскрытый файл пачки): cb.show(строки), cb.plaque() — двоичный / без
  // текста, cb.delRows(n) — число строк удалённого файла. Устаревшие ответы отсекает вызывающий.
  function loadDiff(o, cb) {
    const file = o.file || '', code = !!o.code;
    const noText = () => {
      if (o.snippet && o.snippet.length) cb.show(buildSnippetRows(o.snippet, code));
      else if (o.hunks && o.hunks.length && o.hunks.some(h => h.del && h.del.length)) cb.show(buildFileRows('', o.hunks, null, code));
      else cb.plaque();
    };
    const read = rev => Promise.resolve().then(() => studio.readFile(file, rev));
    if (o.binary) cb.plaque();
    else if (o.state === 'del') {                         // удалённый файл: всё — как удалённые строки
      const gone = (o.hunks || []).flatMap(h => h.del || []);
      if (gone.length) cb.show(buildDeletedRows(gone.join('\n'), code));
      else if (file && typeof studio.readFile === 'function') {
        read(o.baseRev || 'HEAD').then(t => {
          if (!isText(t)) return cb.plaque();
          const rr = buildDeletedRows(t, code);
          if (cb.delRows) cb.delRows(rr.rows);
          cb.show(rr);
        }).catch(noText);
      } else noText();
    } else if (file && typeof studio.readFile === 'function' && (o.hunks || []).length) {
      read(o.rev).then(t => (isText(t) ? cb.show(buildFileRows(t, o.hunks, null, code)) : cb.plaque())).catch(noText);
    } else noText();
  }
  // ---------- превью ассетов: старая и новая версия файла рядом (картинки, звук, FBX) ----------
  // Только у тыкнутого файла: раскрытая строка пачки и окно ассета. Байты — studio.readBytes(file, rev, fetch):
  // { data } | { missing } | { tooBig } | { lfs } (объект LFS ещё не скачан — второй вызов с fetch качает) | { error }.
  function sidesOf(o) {
    const st = o.state, rev = o.rev;
    let old;
    if (o.baseRev) old = o.baseRev;
    else if (o.baseRev === '' && rev) old = null;              // коммит без родителя: слева пусто
    else if (rev === ':') old = 'HEAD';
    else if (!rev) old = o.section === 'unstaged' ? ':' : 'HEAD';
    else old = rev + '^';
    return [st === 'new' || old === null ? null : { rev: old }, st === 'del' ? null : { rev: rev || undefined }];
  }
  function revLabel(rev) {
    if (rev === undefined) return T('mv.apWork');
    if (rev === ':') return T('mv.apIndex');
    return /^[0-9a-f]{12,}$/i.test(rev) ? rev.slice(0, 7) : rev;
  }
  const fmtSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B';
  async function readSide(file, side, status) {
    let r = await studio.readBytes(file, side.rev, false);
    if (r && r.lfs) { status(T('mv.apLfs', { size: fmtSize(r.lfs.size) })); r = await studio.readBytes(file, side.rev, true); }
    if (!r) throw new Error('no answer');
    if (r.error) throw new Error(r.error);
    if (r.missing) return null;
    if (r.tooBig != null) throw new Error(T('mv.apTooBig', { size: fmtSize(r.tooBig) }));
    return r.data instanceof Uint8Array ? r.data : new Uint8Array(r.data);
  }
  // TGA → ImageData: 8/16/24/32 бита, без сжатия и RLE (типы 2, 3, 10, 11); палитровые — ошибка.
  function decodeTga(b) {
    const idLen = b[0], cmType = b[1], type = b[2], w = b[12] | b[13] << 8, h = b[14] | b[15] << 8, bpp = b[16], desc = b[17];
    if (![2, 3, 10, 11].includes(type) || ![8, 16, 24, 32].includes(bpp) || !w || !h) throw new Error(`TGA type ${type}, ${bpp} bit`);
    let p = 18 + idLen + (cmType ? (b[5] | b[6] << 8) * Math.ceil(b[7] / 8) : 0);
    const n = w * h, px = bpp >> 3, raw = new Uint8Array(n * px);
    if (type >= 9) {
      for (let i = 0; i < n * px && p < b.length;) {
        const c = b[p++], k = (c & 127) + 1;
        if (c & 128) { for (let j = 0; j < k; j++) for (let q = 0; q < px; q++) raw[i++] = b[p + q]; p += px; }
        else { const len = k * px; raw.set(b.subarray(p, p + len), i); i += len; p += len; }
      }
    } else raw.set(b.subarray(p, p + n * px));
    const out = new ImageData(w, h), d = out.data, top = !!(desc & 0x20), useA = (desc & 15) > 0;
    for (let y = 0; y < h; y++) {
      const ry = top ? y : h - 1 - y;
      for (let x = 0; x < w; x++) {
        const s = (ry * w + x) * px, o = (y * w + x) * 4;
        if (px === 1) { d[o] = d[o + 1] = d[o + 2] = raw[s]; d[o + 3] = 255; }
        else if (px === 2) {
          const v = raw[s] | raw[s + 1] << 8;
          d[o] = (v >> 10 & 31) * 255 / 31; d[o + 1] = (v >> 5 & 31) * 255 / 31; d[o + 2] = (v & 31) * 255 / 31; d[o + 3] = useA && !(v & 0x8000) ? 0 : 255;
        } else { d[o] = raw[s + 2]; d[o + 1] = raw[s + 1]; d[o + 2] = raw[s]; d[o + 3] = px === 4 && useA ? raw[s + 3] : 255; }
      }
    }
    return out;
  }
  async function toCanvas(bytes, file) {
    const cv = document.createElement('canvas');
    if (/\.tga$/i.test(file)) {
      const id = decodeTga(bytes);
      cv.width = id.width; cv.height = id.height;
      cv.getContext('2d').putImageData(id, 0, 0);
    } else {
      const bm = await createImageBitmap(new Blob([bytes]));
      cv.width = bm.width; cv.height = bm.height;
      cv.getContext('2d').drawImage(bm, 0, 0);
      bm.close();
    }
    return cv;
  }
  let meshLib = null;                                    // загрузка mesh-pair.js — один раз, по первому FBX
  function loadMeshLib() {
    if (global.lcmMeshPair) return Promise.resolve(global.lcmMeshPair);
    if (!meshLib) {
      meshLib = new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = new URL('mesh-pair.js', (global.FocusChangeMap3D && global.FocusChangeMap3D.base) || document.baseURI).href;
        s.onload = () => (global.lcmMeshPair ? res(global.lcmMeshPair) : rej(new Error('mesh-pair.js: no lcmMeshPair')));
        s.onerror = () => rej(new Error('mesh-pair.js: not loaded'));
        document.head.appendChild(s);
      }).catch(e => { meshLib = null; throw e; });
    }
    return meshLib;
  }
  // Превью файла: { node, dispose }. node живёт сам по себе: пачка переставляет его в свою разметку после fill.
  function mountPreview(o, kind) {
    const file = o.file, sides = sidesOf(o), urls = [];
    let dead = false, meshInst = null;
    const node = document.createElement('div');
    node.className = 'lcm-ap ' + kind;
    node.innerHTML = '<div class="hd">' + sides.map(s => `<span>${esc(s ? revLabel(s.rev) : '')}</span>`).join('') + '</div>' +
      '<div class="bd">' + (kind === 'mesh' ? '<div class="ms"><div class="msg"></div></div>' :
        sides.map(() => '<div class="sd"><div class="bx"><div class="msg"></div></div><div class="sz"></div></div>').join('')) + '</div>';
    const msgs = [...node.querySelectorAll('.msg')], boxes = [...node.querySelectorAll('.bx')], szs = [...node.querySelectorAll('.sz')];
    const say = (i, t) => { if (!dead && msgs[i]) { msgs[i].hidden = !t; msgs[i].textContent = t || ''; } };
    node.addEventListener('wheel', e => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
    const reads = sides.map((s, i) => s ? readSide(file, s, t => say(kind === 'mesh' ? 0 : i, t)) : Promise.resolve(null));
    if (kind !== 'mesh') sides.forEach((s, i) => say(i, s ? T('mv.apReading') : T('mv.apNoFile')));
    else say(0, T('mv.apReading'));
    if (kind === 'image') {
      const v = { z: 1, x: 0, y: 0 }, cvs = [null, null];
      const fit = () => {
        const W = boxes[0].clientWidth || 1, H = boxes[0].clientHeight || 1, ws = cvs.filter(Boolean);
        if (!ws.length) return 1;
        return Math.min(W / Math.max(...ws.map(c => c.width)), H / Math.max(...ws.map(c => c.height)), 1) * 0.96;
      };
      const apply = () => {
        const f = fit(), s = f * v.z;
        cvs.forEach((c, i) => {
          if (!c) return;
          const W = boxes[i].clientWidth, H = boxes[i].clientHeight;
          c.style.transform = `translate(${W / 2 + v.x - c.width * s / 2}px,${H / 2 + v.y - c.height * s / 2}px) scale(${s})`;
          c.style.imageRendering = s > 2 ? 'pixelated' : 'auto';
        });
      };
      const local = (e, bx) => { const r = bx.getBoundingClientRect(), k = (r.width / bx.offsetWidth) || 1; return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k, k }; };
      boxes.forEach(bx => {
        bx.addEventListener('wheel', e => {
          const p = local(e, bx), W = bx.clientWidth, H = bx.clientHeight, dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
          const z = clamp(v.z * Math.exp(-dy * 0.0024), 0.2, 64), k = z / v.z;
          v.x = p.x + (W / 2 + v.x - p.x) * k - W / 2; v.y = p.y + (H / 2 + v.y - p.y) * k - H / 2; v.z = z;
          apply();
        }, { passive: true });
        bx.addEventListener('pointerdown', e => {
          if (e.button !== 0) return;
          e.preventDefault(); e.stopPropagation();
          const k = local(e, bx).k, sx = e.clientX, sy = e.clientY, ox = v.x, oy = v.y;
          bx.setPointerCapture(e.pointerId);
          const mv = ev => { v.x = ox + (ev.clientX - sx) / k; v.y = oy + (ev.clientY - sy) / k; apply(); };
          const up = () => { bx.removeEventListener('pointermove', mv); bx.removeEventListener('pointerup', up); bx.removeEventListener('pointercancel', up); };
          bx.addEventListener('pointermove', mv); bx.addEventListener('pointerup', up); bx.addEventListener('pointercancel', up);
        });
        bx.addEventListener('dblclick', e => { e.stopPropagation(); v.z = 1; v.x = v.y = 0; apply(); });
      });
      const ro = new ResizeObserver(() => apply());
      ro.observe(boxes[0]);
      reads.forEach((p, i) => p.then(b => {
        if (dead || !b) return;
        return toCanvas(b, file).then(c => {
          if (dead) return;
          cvs[i] = c; boxes[i].appendChild(c); say(i, '');
          szs[i].textContent = `${c.width}×${c.height} px · ${fmtSize(b.length)}`;
          apply();
        });
      }).catch(e => say(i, T('mv.apError', { err: e.message || String(e) }))));
      return { node, dispose() { dead = true; ro.disconnect(); } };
    }
    if (kind === 'audio') {
      const fmtT = t => isFinite(t) ? `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}` : '?';
      reads.forEach((p, i) => p.then(b => {
        if (dead || !b) return;
        const u = URL.createObjectURL(new Blob([b])), a = document.createElement('audio');
        urls.push(u);
        a.controls = true; a.preload = 'metadata'; a.src = u;
        a.addEventListener('loadedmetadata', () => { szs[i].textContent = `${fmtT(a.duration)} · ${fmtSize(b.length)}`; });
        a.addEventListener('error', () => say(i, T('mv.apError', { err: 'audio' })));
        boxes[i].appendChild(a); say(i, '');
      }).catch(e => say(i, T('mv.apError', { err: e.message || String(e) }))));
      return { node, dispose() { dead = true; for (const a of node.querySelectorAll('audio')) a.pause(); urls.forEach(u => URL.revokeObjectURL(u)); } };
    }
    const host = node.querySelector('.ms');                // mesh: обе стороны рисует mesh-pair.js
    Promise.all(reads.map(p => p.catch(e => ({ err: e })))).then(async bs => {
      if (dead) return;
      const bad = bs.find(b => b && b.err);
      if (bad) return say(0, T('mv.apError', { err: bad.err.message || String(bad.err) }));
      const lib = await loadMeshLib();
      if (dead) return;
      const buf = b => (b ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : null);
      say(0, '');
      const inst = await lib.mount(host, buf(bs[0]), buf(bs[1]), { texts: { empty: T('mv.apNoFile'), error: T('mv.apMeshErr'), tris: T('mv.apTris'), verts: T('mv.apVerts'), wire: T('mv.apWire') } });
      if (dead) { try { inst && inst.dispose(); } catch { /* ignore */ } } else meshInst = inst;
    }).catch(e => { if (!dead) { host.innerHTML = '<div class="msg"></div>'; msgs[0] = host.firstChild; say(0, T('mv.apError', { err: e.message || String(e) })); } });
    return { node, dispose() { dead = true; if (meshInst) { try { meshInst.dispose(); } catch { /* ignore */ } meshInst = null; } } };
  }
  function previewKind(file) {
    if (typeof studio.readBytes !== 'function' || !file) return null;
    return /\.(png|jpe?g|tga|bmp|gif)$/i.test(file) ? 'image' : /\.(wav|ogg|mp3)$/i.test(file) ? 'audio' : /\.fbx$/i.test(file) ? 'mesh' : null;
  }
  let popAp = null;                                      // превью в окне ассета
  function dropPopAp() { if (popAp) { popAp.dispose(); popAp = null; } }

  function closePop() {
    dropPopAp();
    if (pop.hidden) return;
    if (popItem) {
      popItem.popScroll = { t: popCode.scrollTop, l: popCode.scrollLeft };
      popItem.el.classList.remove('open');
      if (popItem.kind === 'pile') for (const r of popItem.el.querySelectorAll('.lcm-pr.on')) r.classList.remove('on');
    }
    popItem = null;
    popTok = null;
    pop.hidden = true;
    popDim.hidden = true;
  }
  function goBlock(i) {
    if (!popBlocks.length) return;
    popIdx = clamp(i, 0, popBlocks.length - 1);
    popCode.scrollTop = Math.max(0, (popBlocks[popIdx] - 3) * ROW_H);
    navUpdate();
  }
  // Стрелки ‹ ›: цель — ближайший кусок правок выше / ниже видимой части кода (и при одной правке: отскроллился —
  // вернуться к ней). Стрелка гаснет, только когда её цели за краем нет — всё уже на экране.
  function navTargets(box, blocks) {
    const top = (box.scrollTop - 4) / ROW_H, bot = (box.scrollTop + boxH(box) - 4) / ROW_H;
    let pv = -1, nx = -1;
    for (let i = 0; i < (blocks || []).length; i++) {
      if (blocks[i] < top - 0.5) pv = i;
      else if (blocks[i] + 1 > bot + 0.5 && nx < 0) nx = i;
    }
    return { pv, nx };
  }
  function cardNavUpdate(it) {
    const nav = it.el && it.el.querySelector('.lcm-cnav'), box = it.el && it.el.querySelector('.lcm-code');
    if (!nav || !box) return;
    const t = navTargets(box, it.focus && it.focus.blocks);
    nav.querySelector('.pv').disabled = t.pv < 0;
    nav.querySelector('.nx').disabled = t.nx < 0;
  }
  function cardNav(it, dir) {
    const box = it.el.querySelector('.lcm-code'), blocks = it.focus && it.focus.blocks;
    if (!box || !blocks || !blocks.length) return;
    const t = navTargets(box, blocks), i = dir < 0 ? t.pv : t.nx;
    if (i >= 0) { const top = Math.max(0, (blocks[i] - 3) * ROW_H); paintRows(box, top); box.scrollTop = top; }
    cardNavUpdate(it);
  }
  function syncIdx() {
    const top = popCode.scrollTop / ROW_H + 3;
    let k = 0;
    for (let i = 0; i < popBlocks.length; i++) if (popBlocks[i] <= top + 0.5) k = i;
    popIdx = k;
    navUpdate();
  }
  function navUpdate() {
    popCt.textContent = popBlocks.length ? T('mv.ofN', { i: popIdx + 1, n: popBlocks.length }) : '—';
    const t = navTargets(popCode, popBlocks);
    pop.querySelector('.pv').disabled = t.pv < 0;
    pop.querySelector('.nx').disabled = t.nx < 0;
  }
  pop.querySelector('.pv').addEventListener('click', () => { const t = navTargets(popCode, popBlocks); if (t.pv >= 0) goBlock(t.pv); });
  pop.querySelector('.nx').addEventListener('click', () => { const t = navTargets(popCode, popBlocks); if (t.nx >= 0) goBlock(t.nx); });
  popCode.addEventListener('scroll', () => { if (!popCode._jump) syncIdx(); }, { passive: true });

  // ---------- призраки (C#): код вызванного метода, вызов своего класса, вызывающие, реализации ----------
  // Клик по имени в коде раскрытой карточки .cs — вопрос серверу вкладки (studio.codeQuery: индекс Roslyn), что там.
  // Ответ — слой над картой (никого не толкает), в координатах мира и в масштабе карточки-хозяина; привязан к слову,
  // по которому кликнули (едет с прокруткой кода). Один набор за раз: новый клик заменяет прежний; Esc, клик мимо,
  // сворачивание хозяина — закрыть.
  //  - вызов метода другого класса → серая карточка с его кодом справа от карточки, тонкая линия от вызова;
  //  - вызов метода своего класса → пузырёк под вызовом (сигнатура и «→») и стрелка к определению: в этой же карточке —
  //    короткая дуга к строке, в карточке на карте — кривая к ней; переход — только по клику на пузырёк;
  //  - интерфейс / виртуальный: одна реализация — карточка; несколько — список «IName (N)»; кривая к реализации на карте
  //    выходит из выбранной строки;
  //  - имя самого метода (объявление) → вызывающие слева по CALLERS_PAGE, «⌄ ещё N» листает дальше.
  const ghostL = $('.lcm-ghosts'), gLines = $('.lcm-glines');
  const CALLERS_PAGE = 4;
  const isWordCh = c => !!c && /[\p{L}\p{N}_]/u.test(c);
  const sameFile = (a, b) => { const x = normPath(a), y = normPath(b); return !!x && !!y && (x === y || x.endsWith('/' + y) || y.endsWith('/' + x)); };
  const kindIcon = k => k === 'interface' ? ICON.braces : ICON.cube;
  const typeColor = name => { let h = 0; for (const c of String(name || '')) h = (h * 31 + c.charCodeAt(0)) | 0; return GROUP_COLORS[Math.abs(h) % GROUP_COLORS.length]; };

  // Строка кода с номером line в окне кода (null — нет такой), её прокрутка «по центру», вспышка.
  function rowOf(box, line) {
    const v = box && box._v;
    if (v && v.el.isConnected) { const i = v.r.nums.indexOf(+line); if (i < 0) return null; paintRows(box, null, i); return rowAt(box, i); }
    const rows = box && box.querySelector('.lcm-rows'), want = String(line);
    if (!rows) return null;
    for (const r of rows.children) { const n = r.firstChild; if (n && n.className === 'lcm-n' && n.textContent === want) return r; }
    return null;
  }
  const rowTop = (box, row) => Math.max(0, row.offsetTop + 4 - (box.clientHeight - ROW_H) / 2);
  function flashRow(row) { row.classList.remove('gflash'); void row.offsetWidth; row.classList.add('gflash'); setTimeout(() => row.classList.remove('gflash'), 1600); }
  // Карточка кода этого файла, видная на карте (не в схлопнутой группе).
  function cardOf(file) {
    for (const it of S.items.values()) if (it.kind === 'code' && !it.dying && it.vis && it.d.file && sameFile(it.d.file, file)) return it;
    return null;
  }
  // Позиция каретки под точкой экрана — смещение в тексте el; диапазон текста el по смещениям.
  function caretOff(el, x, y) {
    const c = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
    if (!c || !el.contains(c.startContainer)) return -1;
    const pre = document.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(c.startContainer, c.startOffset);
    return pre.toString().length;
  }
  function textRange(el, a, b) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), r = document.createRange();
    let pos = 0, n, started = false;
    while ((n = w.nextNode())) {
      const L = n.data.length;
      if (!started && a <= pos + L) { r.setStart(n, a - pos); started = true; }
      if (started && b <= pos + L) { r.setEnd(n, b - pos); return r; }
      pos += L;
    }
    return null;
  }
  // Точка содержимого окна кода (px строк, без прокрутки) карточки it → мир; прижата к видимой части окна.
  function codePt(it, box, cx, cy) {
    const s = it.s, top = box.scrollTop - 4;
    const vx = clamp(cx, box.scrollLeft, box.scrollLeft + box.clientWidth), vy = clamp(cy, top, top + box.clientHeight);
    const lx = it.el.clientLeft + box.offsetLeft + box.clientLeft + vx - box.scrollLeft;
    const ly = it.el.clientTop + box.offsetTop + box.clientTop + 4 + vy - box.scrollTop;
    return { x: it.x - it.w * s / 2 + lx * s, y: it.y - it.h * s / 2 + ly * s };
  }
  // Слово под кликом: прямоугольник в px строк (без прокрутки) — к нему привязан набор.
  function anchorOf(it, row, rg) {
    const box = row.closest('.lcm-code'), rows = row.parentElement, k = it.s * cam.z || 1;
    const rr = rg.getBoundingClientRect(), rw = rows.getBoundingClientRect();
    return { box, rows, x0: (rr.left - rw.left) / k, x1: (rr.right - rw.left) / k, y0: row.offsetTop, y1: row.offsetTop + ROW_H };
  }
  // x (px строк) имени метода в строке — туда упирается стрелка пузырька.
  function nameX(row, name) {
    const tEl = row.querySelector('.lcm-t'), s = tEl ? tEl.textContent : '';
    let i = -1;
    if (name) for (let j = s.indexOf(name); j >= 0; j = s.indexOf(name, j + 1)) if (!isWordCh(s[j - 1]) && !isWordCh(s[j + name.length])) { i = j; break; }
    const rg = i >= 0 ? textRange(tEl, i, i + name.length) : null;
    if (!rg) return 56;
    return (rg.getBoundingClientRect().left - row.parentElement.getBoundingClientRect().left) / (G.host.s * cam.z || 1);
  }

  function gEl(cls, html) {
    const e = document.createElement('div');
    e.className = cls;
    e.innerHTML = html;
    ghostL.appendChild(e);
    G.els.push(e);
    return e;
  }
  const gSize = e => { e._w = e.offsetWidth; e._h = e.offsetHeight; };
  const gPut = (e, x, y, s) => { e._x = x; e._y = y; e._s = s; e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${s.toFixed(4)})`; };
  function gDrop(e) { if (!e) return; e.remove(); if (G) G.els = G.els.filter(x => x !== e); }
  function closeGhosts() {
    if (!G) return;
    clearTimeout(G.timer);
    if (G.mark) G.mark.remove();
    if (G.rail) G.rail.remove();
    if (G.defRow) G.defRow.classList.remove('gdef');
    for (const e of G.els) e.remove();
    gLines.innerHTML = '';
    G = null;
  }
  async function ask(what, args) {
    try { const r = await studio.codeQuery(what, args); return r && typeof r === 'object' ? r : { kind: 'none' }; }
    catch (e) { return { kind: 'none', reason: String((e && e.message) || e) }; }
  }

  // Клик в коде раскрытой карточки: имя под курсором → вопрос серверу. Не по имени — закрыть набор.
  function ghostClick(it, row, e) {
    const tEl = row.querySelector('.lcm-t'), nEl = row.querySelector('.lcm-n'), line = parseInt(nEl ? nEl.textContent : '', 10);
    const off = tEl && line > 0 ? caretOff(tEl, e.clientX, e.clientY) : -1;
    if (off < 0) return false;
    const s = tEl.textContent;
    let a = off, b = off;
    while (a > 0 && isWordCh(s[a - 1])) a--;
    while (b < s.length && isWordCh(s[b])) b++;
    const word = s.slice(a, b);
    if (!word || /^\p{N}/u.test(word) || KW.has(word)) return false;
    const rg = textRange(tEl, a, b), rr = rg && rg.getBoundingClientRect();
    if (!rr || e.clientX < rr.left - 2 || e.clientX > rr.right + 2) return false;
    if (G && G.host === it && G.q.line === line && G.q.col === a) { closeGhosts(); return true; }   // второй клик по тому же слову
    openGhosts(it, row, rg, { file: it.d.file, line, col: a, text: s, word });
    return true;
  }
  async function openGhosts(it, row, rg, q) {
    closeGhosts();
    const tok = ++gSeq, a = anchorOf(it, row, rg);
    G = { tok, host: it, a, q, els: [], mark: null, rail: null, timer: 0, card: null, bubble: null, menu: null, callers: null, msg: null, defRow: null, port: null, revealed: true };
    const m = document.createElement('div');
    m.className = 'lcm-gmark';
    m.style.cssText = `left:${(a.x0 - 3).toFixed(1)}px;top:${a.y0 + 1}px;width:${(a.x1 - a.x0 + 6).toFixed(1)}px;height:${ROW_H - 2}px`;
    a.rows.appendChild(m);
    G.mark = m;
    const r = await ask('at', q);
    if (!G || G.tok !== tok) return;
    G.shift = r.line > 0 ? q.line - r.line : 0;          // карточка может показывать другую версию файла, чем индекс
    if (r.kind === 'decl') { showCallers(0); return; }
    if (r.kind !== 'call') { if (r.reason === 'loading') showMsg(T('mv.ghostLoading')); else closeGhosts(); return; }
    const defs = Array.isArray(r.defs) ? r.defs.filter(d => d && d.file) : [];
    if (!defs.length) showMsg(T('mv.ghostExternal'));
    else if (r.poly && defs.length > 1) showMenu(r, defs);
    else if (r.same && !r.poly) showBubble(defs[0]);
    else showCard(defs[0], -1);
  }
  function showMsg(text) {
    const e = gEl('lcm-gb msg', esc(text)), tok = G.tok;
    gSize(e);
    G.msg = e;
    G.timer = setTimeout(() => { if (G && G.tok === tok) closeGhosts(); }, 2600);
    placeGhosts();
  }
  // Серая карточка с кодом метода; from — строка списка реализаций, от которой она открыта (-1 — от слова).
  function showCard(def, from) {
    if (G.card) gDrop(G.card.el);
    const lines = String(def.code || '').split('\n'), hl = hlLines(lines.join('\n'), true);
    const rows = lines.map((_, i) => rowHTML(def.line + i === def.nameLine ? 'ok gdef' : 'ok', def.line + i, '', hl[i])).join('') +
      (def.cut ? rowHTML('ok', '', '', '<span class="tk-comment">…</span>') : '');
    const e = gEl('lcm-gh', `<div class="lcm-gh-h">${kindIcon(def.typeKind)}<span class="nm" title="${esc(T('mv.ghostGo'))}"><b>${esc(basename(def.file))}</b> · ${esc(def.member || '')}()</span>` +
      `<button class="x" title="${esc(T('mv.ghostClose'))}">×</button></div><div class="lcm-code"><div class="lcm-rows">${rows}</div></div>`);
    gSize(e);
    G.card = { el: e, def, from };
    G.revealed = false;
    placeGhosts();
  }
  // Текст строки с именем определения (по нему строка ищется в карточке, если её версия файла другая, чем у индекса).
  const nameText = def => String(def.code || '').split('\n')[def.nameLine - def.line] || '';
  // Вызов своего класса: пузырёк, если определение есть на виду — строка в этой же карточке или карточка на карте.
  // Нет ни того, ни другого — пузырёк вёл бы лишь к серой карточке: она открывается сразу.
  function showBubble(def) {
    const it = G.host;
    let row = null, T2 = null;
    if (sameFile(def.file, it.d.file)) {
      const v = G.a.box && G.a.box._v;
      row = rowOf(G.a.box, fitLine(v && v.r, def.nameLine + (G.shift || 0), nameText(def)));
    }
    if (!row) { T2 = cardOf(def.file); if (T2 === it) T2 = null; }
    if (!row && !T2) { showCard(def, -1); return; }
    const e = gEl('lcm-gb', `<span class="sg">${esc(def.sig || def.member || '')}</span><span class="ar">→</span>`);
    gSize(e);
    const B = { el: e, def, to: row ? 'self' : 'item', T: T2, nx: 0 };
    if (row) { G.defRow = row; row.classList.add('gdef'); B.nx = nameX(row, def.member); }
    e.title = T('mv.ghostGo');
    G.bubble = B;
    G.revealed = false;
    placeGhosts();
  }
  function bubbleGo() {
    const B = G && G.bubble;
    if (!B) return;
    if (B.to === 'self') {
      const row = G.defRow, box = G.a.box, from = { it: G.host, top: box.scrollTop, line: G.q.line };
      closeGhosts();
      box.scrollTo({ top: rowTop(box, row), behavior: 'smooth' });
      flashRow(row);
      showBack(from, box, row);
      return;
    }
    jumpTo(B.def.file, B.def.nameLine, nameText(B.def));   // 'item': карточка определения на карте
  }
  // «Назад» после перехода к определению в этой же карточке: стрелка левее объявления; клик — код обратно к вызову.
  // Гаснет по клику, при сворачивании карточки и когда выбрана другая (или никакая).
  function dropBack() { if (BK) { BK.el.remove(); BK = null; } }
  function showBack(from, box, row) {
    dropBack();
    const rows = row.parentElement, tEl = row.querySelector('.lcm-t'), k = from.it.s * cam.z || 1;
    const txt = tEl ? tEl.textContent : '', i = txt.search(/\S/);
    const rg = tEl && i >= 0 ? textRange(tEl, i, i + 1) : null;
    const x = rg ? (rg.getBoundingClientRect().left - rows.getBoundingClientRect().left) / k : (tEl ? tEl.offsetLeft : 0);
    const e = document.createElement('button'), W = 34;
    e.className = 'lcm-gback';
    e.title = T('mv.ghostBack');
    e.innerHTML = ICON.back;
    e.style.cssText = `left:${Math.max(0, x - W - 6).toFixed(1)}px;top:${row.offsetTop + 1}px;width:${W}px;height:${ROW_H - 2}px`;
    e.addEventListener('click', ev => {
      ev.stopPropagation();
      dropBack();
      box.scrollTo({ top: from.top, behavior: 'smooth' });
      const r = rowOf(box, from.line);
      if (r) flashRow(r);
    });
    rows.appendChild(e);
    BK = { el: e, it: from.it };
  }
  // Перейти к строке файла: карточка на карте — раскрыть, камера к ней, код к строке; нет карточки — открыть в редакторе.
  // line — по индексу кода; want — текст строки: карточка может показывать другую версию файла.
  function jumpTo(file, line, want) {
    const T2 = cardOf(file);
    closeGhosts();
    if (!T2) { studio.open(file, line); return; }
    select(T2.id);
    if (T2.exp) reveal2(T2, T2.expS); else expand(T2, false);
    const box = T2.el.querySelector('.lcm-code'), row = T2.focus && box ? rowOf(box, fitLine(T2.focus, line, want)) : null;
    if (row) { box.scrollTo({ top: rowTop(box, row), behavior: 'smooth' }); flashRow(row); }
    else if (!T2.focus) { T2.goLine = line; T2.goText = want; }
  }
  // Несколько реализаций: список «IName (N)», выбранная строка подсвечена; к реализации на карте — кривая из строки.
  function showMenu(r, defs) {
    const host = G.host;
    const e = gEl('lcm-gm', `<div class="hd">${kindIcon(r.ifaceKind)}<b>${esc(r.iface || r.name || '')}</b><span>(${defs.length})</span>${ICON.chev}</div>` +
      defs.map((d, i) => { const T2 = cardOf(d.file); return `<div class="ro${i ? '' : ' on'}" data-i="${i}" title="${esc(d.file + ':' + d.nameLine)}">${kindIcon(d.typeKind)}<span>${esc(d.type || '')}</span>${T2 && T2 !== host ? '<i></i>' : ''}</div>`; }).join(''));
    gSize(e);
    G.menu = { el: e, defs, sel: 0 };
    G.revealed = false;
    placeGhosts();
  }
  function menuSel(i) {
    const M = G && G.menu;
    if (!M || i === M.sel || !M.defs[i]) return;
    M.sel = i;
    for (const ro of M.el.querySelectorAll('.ro')) ro.classList.toggle('on', +ro.dataset.i === i);
    G.port = null;
    placeGhosts();
  }
  function menuPick(i) {
    const M = G && G.menu, d = M && M.defs[i];
    if (!d) return;
    menuSel(i);
    const T2 = cardOf(d.file);
    if (T2 && T2 !== G.host) jumpTo(d.file, d.nameLine, nameText(d));
    else showCard(d, i);
  }
  // Вызывающие: слева от карточки по CALLERS_PAGE, линии сходятся в одну точку на краю карточки; «⌄ ещё N» — дальше.
  async function showCallers(skip) {
    const tok = G.tok, r = await ask('callers', Object.assign({}, G.q, { skip, take: CALLERS_PAGE }));
    if (!G || G.tok !== tok) return;
    if (r.kind !== 'callers') { if (r.reason === 'loading') showMsg(T('mv.ghostLoading')); else closeGhosts(); return; }
    if (!r.total) { showMsg(T('mv.ghostNoCallers')); return; }
    const C = G.callers || { el: gEl('lcm-gcs', '') }, items = Array.isArray(r.items) ? r.items : [];
    Object.assign(C, { items, total: r.total, skip: r.skip || 0 });
    const left = C.total - C.skip - items.length;
    C.el.innerHTML = items.map(callerHTML).join('') +
      (left > 0 ? `<button class="lcm-gp">${ICON.chev}${esc(T('mv.ghostMore', { n: left }))}</button>`
        : C.skip > 0 ? `<button class="lcm-gp up">${ICON.chev}${esc(T('mv.ghostFirst'))}</button>` : '');
    gSize(C.el);
    if (!G.callers) G.revealed = false;
    G.callers = C;
    placeGhosts();
  }
  function callerHTML(c, i) {
    const hl = c.hl || {}, H = t => hlLines(t, true)[0] || '';
    const lines = (c.lines || []).map((l, j) => {
      const t = String(l.text || '');
      if (j !== hl.row) return H(t) || ' ';
      const a = clamp(hl.from | 0, 0, t.length), b = clamp(a + (hl.len | 0), a, t.length);
      return H(t.slice(0, a)) + `<span class="gcall">${H(t.slice(a, b))}</span>` + H(t.slice(b));
    });
    return `<div class="lcm-gc" data-i="${i}" style="--k:${typeColor(c.type)}" title="${esc((c.file || '') + ':' + (c.line || ''))}">` +
      `<div class="hd">${kindIcon(c.typeKind)}<b>${esc(c.type || '')}</b>${c.member && c.member !== c.type ? `<span>· ${esc(c.member)}</span>` : ''}</div>` +
      `<div class="cd">${lines.map(h => `<div class="lcm-t">${h}</div>`).join('')}</div></div>`;
  }
  // Вход кривой в карточку T2: край со стороны fromX, по высоте — строка метода, если карточка раскрыта и строка видна.
  function port(T2, line, fromX) {
    const s2 = T2.s, right = fromX > T2.x;
    let y = T2.y;
    const box = T2.exp ? T2.el.querySelector('.lcm-code') : null;
    if (box) {
      if (!G.port || G.port.T !== T2 || G.port.line !== line || (G.port.row && !G.port.row.isConnected)) G.port = { T: T2, line, row: rowOf(box, line) };
      if (G.port.row) y = codePt(T2, box, 0, G.port.row.offsetTop + ROW_H / 2).y;
    }
    return { x: right ? T2.x + T2.w * s2 / 2 : T2.x - T2.w * s2 / 2, y };
  }

  // Расстановка набора по хозяину и слову (каждый кадр, пока что-то движется, и при прокрутке кода) + линии.
  function placeGhosts() {
    if (!G) return;
    const it = G.host, a = G.a;
    if (!it || it.dying || !it.exp || it.o < 0.02 || !a.rows.isConnected) { closeGhosts(); return; }
    const s = it.s, f2 = v => v.toFixed(1), out = [];
    const ym = (a.y0 + a.y1) / 2, wA = codePt(it, a.box, a.x0, ym), wB = codePt(it, a.box, a.x1, ym), wBot = codePt(it, a.box, a.x0, a.y1), wTop = codePt(it, a.box, a.x0, a.y0);
    const cL = it.x - it.w * s / 2, cR = it.x + it.w * s / 2, cT = it.y - it.h * s / 2, cB = it.y + it.h * s / 2;
    const head = (cx, cy, x, y, cls) => {
      let dx = x - cx, dy = y - cy;
      const L = Math.hypot(dx, dy) || 1, len = 7 * s, wd = 3.6 * s;
      dx /= L; dy /= L;
      const bx = x - dx * len, by = y - dy * len;
      out.push(`<path class="ah ${cls}" d="M${f2(x)},${f2(y)} L${f2(bx - dy * wd)},${f2(by + dx * wd)} L${f2(bx + dy * wd)},${f2(by - dx * wd)} Z"/>`);
    };
    const dot = (x, y, cls = '') => out.push(`<circle class="${cls}" cx="${f2(x)}" cy="${f2(y)}" r="${(3.2 * s).toFixed(2)}"/>`);
    // кривая с горизонтальными концами (выходит и входит горизонтально)
    const curve = (x1, y1, x2, y2, cls, arrow) => {
      const d = Math.max(24 * s, Math.abs(x2 - x1) * 0.45), sd = x2 >= x1 ? 1 : -1, c1 = x1 + d * sd, c2 = x2 - d * sd;
      out.push(`<path class="${cls}" d="M${f2(x1)},${f2(y1)} C${f2(c1)},${f2(y1)} ${f2(c2)},${f2(y2)} ${f2(x2)},${f2(y2)}"/>`);
      if (arrow) head(c2, y2, x2, y2, cls);
    };
    // пузырёк / сообщение — под словом, хвостик вверх к нему
    for (const e of [G.bubble && G.bubble.el, G.msg]) if (e) gPut(e, wA.x - 12 * s, wBot.y + 7 * s, s);
    const B = G.bubble;
    if (B && B.to === 'self' && G.defRow && G.defRow.isConnected) {      // дуга к определению в этой же карточке
      const e = B.el, sx = e._x, sy = e._y + e._h * s / 2, end = codePt(it, a.box, B.nx - 4, G.defRow.offsetTop + ROW_H / 2);
      const c = Math.min(sx, end.x) - 30 * s;
      out.push(`<path class="cn" d="M${f2(sx)},${f2(sy)} C${f2(c)},${f2(sy)} ${f2(c)},${f2(end.y)} ${f2(end.x)},${f2(end.y)}"/>`);
      head(c, end.y, end.x, end.y, 'cn');
    } else if (B && B.to === 'item' && B.T && !B.T.dying) {                 // кривая к карточке на карте
      const e = B.el, mid = e._x + e._w * s / 2, p = port(B.T, B.def.nameLine, mid);
      curve(p.x > mid ? e._x + e._w * s : e._x, e._y + e._h * s / 2, p.x, p.y, 'bz', true);
    }
    // список реализаций — справа от слова, над кодом; кривая из выбранной строки к реализации на карте
    const M = G.menu;
    if (M) {
      const e = M.el;
      gPut(e, wB.x + 16 * s, wTop.y - 14 * s, s);
      const d = M.defs[M.sel], T2 = d && cardOf(d.file), ro = e.querySelector(`.ro[data-i="${M.sel}"]`);
      if (T2 && T2 !== it && ro && !e.classList.contains('shut') && !(G.card && G.card.from === M.sel)) {
        const mid = e._x + e._w * s / 2, p = port(T2, d.nameLine, mid);
        curve(p.x > mid ? e._x + e._w * s : e._x, e._y + (ro.offsetTop + ro.offsetHeight / 2) * s, p.x, p.y, 'bz', true);
      }
    }
    // серая карточка — справа от карточки (или от списка). От слова: полоса по его строке до края кода, линия — от рамки
    // карточки на высоте строки (поверх кода ничего не ложится); от списка — линия из его строки.
    if (G.card) {
      const e = G.card.el, h = e._h * s;
      let sx = cR, sy = wA.y, x = cR + 28 * s, cls = 'gl';
      const ro = G.card.from >= 0 && M ? M.el.querySelector(`.ro[data-i="${G.card.from}"]`) : null;
      if (ro) { sx = M.el._x + M.el._w * s; sy = M.el._y + (ro.offsetTop + ro.offsetHeight / 2) * s; x = Math.max(x, sx + 34 * s); cls = 'cn'; }
      showRail(!ro);
      const y = clamp(sy - 46 * s, cT, cB - h);
      gPut(e, x, y, s);
      const ey = clamp(sy, y + 18 * s, y + h - 18 * s);
      curve(sx, sy, x, ey, cls, false);
      dot(sx, sy, cls); dot(x, ey, cls);
    } else showRail(false);
    // вызывающие — слева, по центру на строке объявления; линии сходятся в точку на левом краю карточки
    if (G.callers) {
      const e = G.callers.el, w = e._w * s, h = e._h * s, x = cL - 56 * s - w, y = wA.y - h / 2;
      gPut(e, x, y, s);
      const jx = cL - 16 * s;
      for (const c of e.querySelectorAll('.lcm-gc')) curve(x + w, y + (c.offsetTop + c.offsetHeight / 2) * s, jx, wA.y, 'cn', false);
      out.push(`<path class="cn" d="M${f2(jx)},${f2(wA.y)} L${f2(cL)},${f2(wA.y)}"/>`);
      dot(cL, wA.y);
    }
    gLines.innerHTML = out.join('');
    if (!G.revealed) {                                    // новое — в окно (вместе со словом, от которого оно)
      G.revealed = true;
      let x0 = wA.x - 30 * s, y0 = wTop.y - 20 * s, x1 = wB.x + 30 * s, y1 = wBot.y + 20 * s;
      for (const e of G.els) if (e._s) { x0 = Math.min(x0, e._x); y0 = Math.min(y0, e._y); x1 = Math.max(x1, e._x + e._w * e._s); y1 = Math.max(y1, e._y + e._h * e._s); }
      revealBox(x0, y0, x1, y1);
    }
  }
  function revealBox(x0, y0, x1, y1) { revealRect(x0, y0, x1, y1); }
  // Полоса по строке слова — от его рамки до правого края кода: из этой строки выходит линия к серой карточке.
  function showRail(on) {
    if (!on) { if (G.rail) { G.rail.remove(); G.rail = null; } return; }
    const a = G.a, left = a.x1 + 2;
    if (!G.rail) {
      G.rail = document.createElement('div');
      G.rail.className = 'lcm-grail';
      a.rows.insertBefore(G.rail, G.mark && G.mark.parentElement === a.rows ? G.mark : null);   // рамка слова — поверх
    }
    const w = Math.max(0, Math.max(a.rows.scrollWidth, a.box.scrollLeft + a.box.clientWidth) - left);
    const css = `left:${left.toFixed(1)}px;top:${a.y0 + 1}px;width:${w.toFixed(1)}px;height:${ROW_H - 2}px`;
    if (G.rail._css !== css) { G.rail._css = css; G.rail.style.cssText = css; }
  }

  // ---------- ввод ----------
  const on = (t, ev, fn, o) => t.addEventListener(ev, fn, o);
  const inLiveCode = t => { const c = t && t.closest && t.closest('.lcm-code'); return !!c && (!!c.closest('.lcm-pop') || !!c.closest('.lcm-card.exp') || !!c.closest('.lcm-pile') || !!c.closest('.lcm-gh')); };
  const overUi = t => !!(t && t.closest && t.closest('.lcm-legend, .lcm-pop, .lcm-hint, .lcm-tip, .lcm-ghosts, button'));
  /** Курсор над сноской рассказа: запомнить её карточку (лупа — см. targets). */
  const seeNote = t => {
    const sn = t && t.closest && t.closest('.lcm-sn');
    overNote = !!sn;
    noteIt = sn && sn._note ? repOf(sn._note.card) || null : null;
  };
  on(fitBtn, 'click', () => fit(false));
  on(legend, 'click', e => {
    const open = !!e.target.closest('.lcm-lg-open');
    if (!open && !e.target.closest('.lcm-lg-close')) return;
    legendOpen = open;
    legend.classList.toggle('min', !legendOpen);
  });
  on(stage, 'contextmenu', e => { if (!inLiveCode(e.target)) e.preventDefault(); });
  // Затемнение под окном дифа: нажатие по нему закрывает окно и до карты не доходит; колесо карту не крутит.
  on(popDim, 'pointerdown', e => { e.stopPropagation(); e.preventDefault(); closePop(); });
  for (const ev of ['click', 'dblclick', 'contextmenu']) on(popDim, ev, e => { e.stopPropagation(); e.preventDefault(); });
  on(popDim, 'wheel', e => { e.stopPropagation(); e.preventDefault(); }, { passive: false });
  // Выделенный где-то в окне текст: нажатие на карте внутри него начинало родное перетаскивание браузера — за мышью
  // ехал снимок всей карты, а камера стояла. Перетаскивание с карты — только своё; текст тащится лишь из живого кода.
  on(stage, 'dragstart', e => { if (!inLiveCode(e.target)) e.preventDefault(); });
  const stagePt = e => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  on(stage, 'pointerdown', e => {
    if (e.target.closest('.lcm-legend, .lcm-pop, .lcm-ghosts') || inLiveCode(e.target)) return;
    if (e.target.classList && e.target.classList.contains('lcm-pls') && e.offsetX >= e.target.clientWidth) return;   // полоса прокрутки пачки
    const sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed) sel.removeAllRanges();     // нажатие на карте снимает выделение текста, как везде
    const host = e.button === 0 && !e.target.closest('.lcm-ask, .lcm-file') && e.target.closest('.lcm-items [data-id]');
    const it = host ? S.items.get(host.dataset.id) : null, p = stagePt(e);
    let grab = null;
    if (!it && e.button === 0 && !e.target.closest('[data-collapse], .lcm-sn')) {   // со сноски — двигается камера
      const tEl = e.target.closest('.lcm-lh');
      grab = tEl && tEl._comp ? { H: tEl._H, c: tEl._comp } : haloAt(p);
    }
    drag = { group: grab ? { items: grab.c.items.filter(i => !i.dying), cl: grab.H.cl } : null, gx: (p.x - cam.x) / cam.z, gy: (p.y - cam.y) / cam.z, gvx: 0, gvy: 0,
      x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, target: e.target, pid: e.pointerId, ctrl: e.ctrlKey || e.metaKey, btn: e.button,
      item: it || null, t: e.timeStamp, vx: 0, vy: 0, offX: it ? (p.x - cam.x) / cam.z - it.x : 0, offY: it ? (p.y - cam.y) / cam.z - it.y : 0 };
    cam.vx = cam.vy = 0;
    if (it) { it.fling = false; }
  });
  on(stage, 'pointermove', e => {
    const p = stagePt(e);
    mouse = overUi(e.target) ? null : p;
    seeNote(e.target);
    if (!drag) {                                         // облако, которое можно утащить (за шапку или пустое поле), — ярче
      const tEl = e.target.closest && e.target.closest('.lcm-lh');
      const H = tEl && tEl._H ? tEl._H : !overUi(e.target) && !hoverOf(e.target) ? (haloAt(p) || {}).H : null;
      setGrabHot(H || null);
    }
    if (drag) {
      if (!drag.moved) {
        if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
        drag.moved = true;
        try { stage.setPointerCapture(drag.pid); } catch (_) { /* ок */ }
        stage.classList.add('drag');
        tip.style.display = 'none';
        if (drag.item) { drag.item.held = true; drag.item.el.classList.add('held'); }
        else if (drag.group) for (const i of drag.group.items) { i.held = true; i.fling = false; i.el.classList.add('held'); }
        else { if (cam.tx != null) { cam.tx = cam.ty = null; } drag.rawX = cam.x; drag.rawY = cam.y; }
      }
      const dt = Math.max(1, e.timeStamp - drag.t), dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY; drag.t = e.timeStamp;
      if (drag.group) {                                  // облако тащим целиком; остальные стоят
        const nx = (p.x - cam.x) / cam.z, ny = (p.y - cam.y) / cam.z, dx = nx - drag.gx, dy = ny - drag.gy;
        drag.gx = nx; drag.gy = ny;
        drag.gvx = drag.gvx * 0.5 + dx * 16.7 / dt * 0.5; drag.gvy = drag.gvy * 0.5 + dy * 16.7 / dt * 0.5;
        for (const i of drag.group.items) { i.x += dx; i.y += dy; i.hx = i.x; i.hy = i.y; }
      } else if (drag.item) {                            // карточку тащим; остальные стоят
        const it = drag.item, nx = (p.x - cam.x) / cam.z - drag.offX, ny = (p.y - cam.y) / cam.z - drag.offY;
        it.vx = it.vx * 0.5 + (nx - it.x) * 16.7 / dt * 0.5; it.vy = it.vy * 0.5 + (ny - it.y) * 16.7 / dt * 0.5;
        it.x = it.hx = nx; it.y = it.hy = ny;
      } else {
        drag.vx = drag.vx * 0.4 + dx / dt * 0.6; drag.vy = drag.vy * 0.4 + dy / dt * 0.6;
        drag.rawX += dx; drag.rawY += dy;
        const B = camBounds();
        cam.x = B ? rubber(drag.rawX, B.lx, B.hx) : drag.rawX;
        cam.y = B ? rubber(drag.rawY, B.ly, B.hy) : drag.rawY;
        if (cam.zT !== cam.z) setAnchor(cam.ax, cam.ay);
      }
    }
    kick();
  });
  on(stage, 'pointerleave', () => { if (!drag) { mouse = null; overNote = false; setGrabHot(null); kick(); } });
  let grabHot = null;
  function setGrabHot(H) {
    if (H === grabHot) return;
    for (const G of [grabHot, H]) if (G) {
      const on = G === H;
      G.g.classList.toggle('grab', on);
      for (const t of G.titles) t.el.classList.toggle('grab', on);
    }
    grabHot = H;
  }
  // Окно дифа закрывается кликом мимо (и вне карты) и по Esc.
  const outsideDown = e => { if (!pop.hidden && !stage.contains(e.target)) closePop(); };
  const escKey = e => {
    if (e.key !== 'Escape' || (pop.hidden && !G)) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''))) return;
    if (G) closeGhosts(); else closePop();
  };
  document.addEventListener('pointerdown', outsideDown, true);
  document.addEventListener('keydown', escKey);
  // прокрутка кода раскрытой карточки — стрелки ‹ › гаснут / зажигаются по тому, что на экране
  on(itemsL, 'scroll', e => {
    const host = e.target.closest && e.target.closest('.lcm-items [data-id]'), it = host && S.items.get(host.dataset.id);
    if (e.target._v) paintRows(e.target);
    if (it && it.exp) cardNavUpdate(it);
    if (S.storyOn && it && it.kind === 'code') { storyDirty = true; kick(); }   // скобки рассказа едут с кодом в том же кадре
    if (G && G.host === it) placeGhosts();
  }, { capture: true, passive: true });
  const hoverOf =t => { const h = t && t.closest && t.closest('.lcm-items [data-id]'); return h ? h.dataset.id : null; };
  on(itemsL, 'pointerover', e => { const id = hoverOf(e.target); if (id !== S.hover) { S.hover = id; updateHot(); rebuildEdges(); kick(); } });
  on(itemsL, 'pointerout', e => { const id = hoverOf(e.relatedTarget); if (id !== S.hover) { S.hover = id; updateHot(); rebuildEdges(); kick(); } });
  // клик по имени в коде раскрытой карточки .cs — призраки (выделение текста мышью — не клик)
  on(itemsL, 'click', e => {
    if (e.button !== 0 || e.detail > 1 || !e.target.closest || typeof studio.codeQuery !== 'function') return;
    const row = e.target.closest('.lcm-r'), card = row && row.closest('.lcm-card.exp.cs'), it = card && S.items.get(card.dataset.id);
    if (!it) return;
    const sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed) return;
    if (!(e.target.closest('.lcm-t') && ghostClick(it, row, e)) && G) closeGhosts();
  });
  on(ghostL, 'click', e => {
    const t = e.target;
    if (!G || !t.closest) return;
    if (t.closest('.lcm-gh-h .x')) { closeGhosts(); return; }
    const gh = t.closest('.lcm-gh-h .nm');
    if (gh && G.card) { studio.open(G.card.def.file, G.card.def.nameLine || G.card.def.line); return; }
    if (t.closest('.lcm-gb:not(.msg)')) { bubbleGo(); return; }
    const ro = t.closest('.lcm-gm .ro');
    if (ro) { menuPick(+ro.dataset.i); return; }
    if (t.closest('.lcm-gm .hd') && G.menu) { G.menu.el.classList.toggle('shut'); gSize(G.menu.el); placeGhosts(); return; }
    const gp = t.closest('.lcm-gp');
    if (gp && G.callers) { showCallers(gp.classList.contains('up') ? 0 : G.callers.skip + G.callers.items.length); return; }
    const gc = t.closest('.lcm-gc'), c = gc && G.callers && G.callers.items[+gc.dataset.i];
    if (c) jumpTo(c.file, c.line, ((c.lines || [])[(c.hl || {}).row] || {}).text);
  });
  on(ghostL, 'pointerover', e => { const ro = e.target.closest && e.target.closest('.lcm-gm .ro'); if (ro) menuSel(+ro.dataset.i); });
  on(ghostL, 'scroll', () => { if (G) placeGhosts(); }, { capture: true, passive: true });
  const endDrag = e => {
    if (!drag) return;
    const d = drag;
    drag = null;
    stage.classList.remove('drag');
    const fresh = e.timeStamp - d.t < 90;               // отпустили на ходу — инерция камеры
    // у перетаскивания пузырей инерции нет: облако, карточка, свёрток встают ровно там, где их отпустили
    if (d.moved && d.group) {
      for (const i of d.group.items) {
        i.held = false; i.el.classList.remove('held');
        i.vx = i.vy = 0; pinAt(i);
      }
      S.dropCheck = { items: d.group.items, cl: d.group.cl };
    } else if (d.moved && d.item) {
      const it = d.item;
      it.held = false;
      it.el.classList.remove('held');
      it.vx = it.vy = 0; pinAt(it);
      if (it.fold || isFileItem(it)) S.dropCheck = { items: [it], cl: it.cl };
    } else if (d.moved) {
      const B = camBounds(), inside = !B || (cam.x >= B.lx && cam.x <= B.hx && cam.y >= B.ly && cam.y <= B.hy);
      if (fresh && inside) { cam.vx = d.vx; cam.vy = d.vy; }
    }
    if (!d.moved && e.type === 'pointerup' && d.btn === 0) onClick(d.target, d.ctrl, { x: d.gx, y: d.gy });
    kick();
  };
  on(stage, 'pointerup', endDrag);
  on(stage, 'pointercancel', endDrag);
  // Сноска: её карточка — как от клика по ней; описанные строки не в окне кода — прокрутка к ним.
  // Код грузится (первый раз или заново) — строки сноски ждут его (loadCode ставит окно к ним сам); иначе окно кода
  // едет к ним своей анимацией: каждый кадр — прямо scrollTop, так что прокрутку не сбивает ничто между кадрами.
  // Видны целиком и не у самого края — окно стоит.
  function noteGo(n, ctrl) {
    const it = repOf(n.card);
    if (!it || !it.el) return;
    onClick(it.el, ctrl, { x: it.x, y: it.y });
    if (it.kind !== 'code' || !n.lines) return;
    const box = it.el.querySelector('.lcm-code');
    if (!box) return;
    if (it.codeBusy || !it.focus || !box._v) { it.goLines = n.lines; return; }
    const sp = rowSpan(box._v.r, n.lines[0], n.lines[1]);
    if (!sp) return;
    const h = box.clientHeight || boxH(box), y0 = sp[0] * ROW_H + 4, y1 = (sp[1] + 1) * ROW_H + 4, st = box.scrollTop;
    if (y0 >= st + ROW_H && y1 <= st + h - ROW_H) return;
    glideCode(box, spanTop(box, sp));
  }
  // Верх окна кода, при котором строки окна sp — посередине (длиннее окна — с первой, строкой выше).
  function spanTop(box, sp) {
    const h = box.clientHeight || boxH(box), y0 = sp[0] * ROW_H + 4, y1 = (sp[1] + 1) * ROW_H + 4;
    return Math.max(0, Math.min(y1 - y0 > h - 2 * ROW_H ? y0 - ROW_H : (y0 + y1 - h) / 2, box.scrollHeight - h));
  }
  function glideCode(box, top) {
    const from = box.scrollTop, t0 = performance.now(), D = 280, id = box._glide = (box._glide || 0) + 1;
    const step = now => {
      if (destroyed || box._glide !== id || !box.isConnected) return;
      const k = Math.min(1, (now - t0) / D), y = from + (top - from) * (1 - Math.pow(1 - k, 3));
      paintRows(box, y); box.scrollTop = y;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function onClick(t, ctrl, at) {
    const sn = t.closest && t.closest('.lcm-sn');
    if (sn && sn._note) { noteGo(sn._note, ctrl); return; }
    const cb = t.closest && t.closest('[data-collapse]');
    if (cb) {                                            // «−» у заголовка куска — свернуть только этот кусок, плашка — под мышь
      const tEl = cb.closest('.lcm-lh'), cl = S.clusters.get(cb.dataset.collapse);
      if (tEl && tEl._comp && tEl._H) {
        // последний кусок с карточками — сворачивается вся группа в свою плашку (иначе облако вокруг одной её же
        // плашки: «облако в облаке»); свёрнутые раньше куски — обратно в группу, раскроется целиком
        const g = tEl._H.cl, piece = new Set(tEl._comp.items);
        const rest = [...S.items.values()].some(i => !i.dying && !piece.has(i) && i.chain && i.chain.includes('c:' + g.id) &&
          !(i.fold && S.folds[i.fold] && S.folds[i.fold].cl === g.id));
        if (rest) foldPiece(tEl._comp.items, g, at);
        else { for (const [fid, f] of Object.entries(S.folds)) if (f.cl === g.id) { delete S.folds[fid]; delete S.pins['f:' + fid]; } setOpen(g, false, at); }
      } else if (cl) setOpen(cl, false, at);
      return;
    }
    const host = t.closest('.lcm-items [data-id]');
    const it = host && S.items.get(host.dataset.id);
    if (it && t.closest('.lcm-ask')) { studio.ask(T('mv.ask', { label: it.d.label, where: it.d.file ? ` (${it.d.file}:${it.d.line || 1})` : '' })); return; }
    if (it && t.closest('.lcm-file') && it.d.file) { studio.open(it.d.file, it.d.line || 1); return; }
    if (it && it.kind === 'pile') {                     // пачка: строка — диф файла (его .meta — диф .meta), мимо строк — выбор
      const row = t.closest('.lcm-pr'), id = row && row.dataset.f, m = id && S.nodes.get(id);
      if (m && t.closest('.lcm-meta') && m._meta) {
        const mm = m._meta, df = diffOf(mm);
        closePop(); select(it.id); markRow(it, id);
        showDiff({ file: mm.file, label: mm.label, hunks: df.hunks, rev: df.rev, section: df.section, snippet: mm.snippet, state: fileStateOf(mm, df), baseRev: mm.baseRev, binary: !!mm.binary, code: false });
        return;
      }
      if (!pop.hidden && it !== popItem) closePop();
      select(it.id);
      if (m) { if (it.pdId === id) closePileDiff(it); else openPileDiff(it, id); }
      return;
    }
    const nb = it && t.closest('.lcm-cnav button');
    if (nb) { if (!nb.disabled) cardNav(it, nb.classList.contains('pv') ? -1 : 1); return; }
    if (it && t.closest('.lcm-meta') && it.d._meta) {   // прикреплённый .meta — его диф в окне дифа
      const m = it.d._meta, df = diffOf(m);
      closePop(); select(it.id);
      showDiff({ file: m.file, label: m.label, hunks: df.hunks, rev: df.rev, section: df.section, snippet: m.snippet, state: fileStateOf(m, df), baseRev: m.baseRev, binary: !!m.binary, code: false });
      return;
    }
    if (!pop.hidden && it !== popItem) closePop();     // клик в любое другое место — окно дифа схлопывается
    for (const p of S.items.values()) if (p.kind === 'pile' && p.pdId) closePileDiff(p);   // и раскрытый файл пачки
    if (!it) { collapseAll(); select(null); return; }
    if (it.kind === 'plate') { if (it.fold) unfold(it.fold, { x: it.hx, y: it.hy }, !!it.pin); else setOpen(it.cl, true); return; }   // клик по плашке — раскрыть
    select(it.id);
    if (it.kind === 'code') expand(it, ctrl);
    else if (it.kind === 'asset') { if (popItem === it) closePop(); else openAsset(it); }
  }
  on(stage, 'dblclick', e => {
    const host = e.target.closest('.lcm-items [data-id]');
    if (host) {                                          // двойной клик по заголовку — открепить, вернуть в раскладку
      const it = S.items.get(host.dataset.id);
      if (it && it.pin && !e.target.closest('.lcm-cnav') && (it.kind === 'code' ? e.target.closest('.lcm-ch, .lcm-ct') : it.kind !== 'pile' || e.target.closest('.lcm-ph, .lcm-pd'))) unpin(it);
      return;
    }
    if (!e.target.closest('.lcm-legend, .lcm-pop, .lcm-ghosts')) fit(false);
  });
  on(stage, 'wheel', e => {
    const p = stagePt(e), dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    // над списком пачки (читаемой, не мелкой: на экране не меньше 0.45 своего размера) и над раскрытым в ней дифом —
    // только прокрутка; в конце списка / дифа колесо ничего не делает. Мелкую пачку колесо масштабирует, как карту.
    const pl = e.target.closest && e.target.closest('.lcm-pls'), pit = pl && S.items.get(pl.closest('[data-id]').dataset.id);
    if (pl && pit && pit.s * cam.z >= 0.45) {
      const sc = e.target.closest('.lcm-pdf') || pl;
      if (!(dy < 0 ? sc.scrollTop > 0 : sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1)) e.preventDefault();
      return;
    }
    if (!pl && inLiveCode(e.target)) return;          // колесо над кодом раскрытой карточки или дифом — прокрутка
    e.preventDefault();
    if (cam.tx != null) cam.tx = cam.ty = null;
    cam.vx = cam.vy = 0;
    cam.zT = clamp(cam.zT * Math.exp(-dy * 0.0024), 0.08, 4);
    setAnchor(p.x, p.y);
    mouse = overUi(e.target) ? null : p;
    seeNote(e.target);
    kick();
  }, { passive: false });
  on(svg, 'pointerover', e => {
    const g = e.target.closest('.lcm-e');
    if (!g || !g._tip || (drag && drag.moved)) return;
    g.classList.add('hover');
    tip.innerHTML = g._tip.html;
    tip.style.setProperty('--ec', g._tip.color);
    tip.style.display = 'block';
  });
  on(svg, 'pointermove', e => {
    if (tip.style.display !== 'block') return;
    const r = stage.getBoundingClientRect();
    tip.style.left = (e.clientX - r.left + 14) + 'px';
    tip.style.top = (e.clientY - r.top + 14) + 'px';
  });
  on(svg, 'pointerout', e => { const g = e.target.closest('.lcm-e'); if (g) g.classList.remove('hover'); tip.style.display = 'none'; });
  // Размер окна меняется (тянут разделитель): камера та же — облака в мире на месте, слой облаков остаётся как есть;
  // точная перерисовка (с новой видимой частью) — один раз, когда размер перестал меняться. Перерисовка облаков на
  // каждом шаге разделителя — тяжёлый фильтр в каждом кадре: облака дёргаются.
  let resizeT = 0;
  const ro = new ResizeObserver(() => {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (w === vw && h === vh) return;
    vw = w || 1; vh = h || 1;
    linesDirty = true; storyDirty = true;
    // облака — не на каждый пиксель ресайза, а не чаще раза в 120 мс и раз после него
    if (!resizeT) resizeT = setTimeout(() => { resizeT = 0; if (!destroyed) { dirty(); kick(); } }, 120);
    kick();
  });
  ro.observe(stage);
  let shown = true;
  const still = () => el.classList.toggle('still', !shown || document.hidden);
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver(es => { shown = es[es.length - 1].isIntersecting; still(); }) : null;
  if (io) io.observe(stage);
  document.addEventListener('visibilitychange', still);

  // ---------- старт ----------
  S.g = graph || {};
  { const st = loadState(); S.pins = st.pins && typeof st.pins === 'object' ? Object.assign({}, st.pins) : {};
    if (st.folds && typeof st.folds === 'object') for (const [fid, f] of Object.entries(st.folds)) if (f && typeof f.cl === 'string' && Array.isArray(f.ids)) S.folds[fid] = { cl: f.cl, ids: f.ids.slice(), rel: f.rel && typeof f.rel === 'object' ? f.rel : {} };
    for (const k of ['shut', 'open', 'seen']) if (Array.isArray(st[k])) S[k] = new Set(st[k].filter(x => typeof x === 'string'));
    S.storySig = typeof st.story === 'string' ? st.story : '';   // места сохранены при других главах — раскладка заново
  }
  ingest(graph || {}, false);
  layoutHomes();
  if (S.fitAfter) { S.fitAfter = false; saveState(); }                  // камера и так встанет на всю карту ниже
  for (const it of S.items.values()) { it.x = it.hx; it.y = it.hy; it.s = it.sT = baseS(it); it.o = it.oT = it.vis ? 1 : 0; }
  targets(); physics();                                                  // первая картинка — уже устоявшаяся
  fit(true, false);
  applyWorld(); applyItems(); renderHalos(); drawLines(); drawStory();

  // Блок файла: на карте — сам пузырь; в схлопнутой группе — раскрыть группы на пути к нему.
  function findByFile(file) {
    const f = normPath(file);
    if (!f) return null;
    let best = null;
    for (const d of S.nodes.values()) {
      if (d.kind !== 'change' || !d.file) continue;
      const g = normPath(d.file);
      if (g === f) { best = d; break; }
      if (!best && (g.endsWith('/' + f) || f.endsWith('/' + g))) best = d;
    }
    if (!best) return null;
    const pid = S.pileOf.get(best.id), had = S.items.get(pid || best.id);
    if (had && !had.dying && (!pid || (had.ids || []).includes(best.id))) { if (pid) had.hit = best.id; return had; }
    const it = openTo(best.id);
    if (it && pid) it.hit = best.id;
    if (it) {
      for (let i = 0; i < 40; i++) { targets(); if (physics() < 0.05) break; }
      kick();
    }
    return it;
  }

  return {
    update(g) {
      ingest(g, true);
      const fresh = [...S.items.values()].filter(i => i.born);
      layoutHomes();
      if (S.fitAfter) { S.fitAfter = false; fit(false, true); saveState(); }
      // новое вылетает из своей плашки класса или из центра группы
      for (const it of fresh) {
        it.born = false;
        const p = S.items.get(it.d.parent);
        const src = p && p !== it && p.o > 0.02 ? p : null;
        it.x = src ? src.x : it.hx; it.y = src ? src.y : it.hy; it.px = it.x; it.py = it.y;
        it.s = 0.05; it.o = 0;
        if (it.kind === 'code') { it.el.classList.add('born'); setTimeout(() => it.el.classList.remove('born'), 2800); }   // новая карточка — новый элемент: перезапуск не нужен
      }
      kick();
    },
    // Левая панель файлов: показать блок файла, если он есть на карте (из схлопнутой группы — раскрыв её).
    // Нет блока — false (окно откроет openDiff).
    reveal(file, section) {
      const it = findByFile(file);
      if (!it) return false;
      if (it.kind === 'asset') { openAsset(it, section && it.d.diffs && it.d.diffs[section] ? section : it.section); select(it.id); return true; }
      if (it.kind === 'pile') { const m = S.nodes.get(it.hit); select(it.id); openPileDiff(it, it.hit, section && m && m.diffs && m.diffs[section] ? section : undefined, true); return true; }
      if (section && it.d.diffs && it.d.diffs[section] && it.section !== section) { it.section = section; fill(it); measure(it); loadCode(it); }
      expand(it, false);
      select(it.id);
      return true;
    },
    // Окно дифа без блока на карте: { file, section?, rev?, baseRev?, hunks?, state?, binary? }.
    // Файл есть на карте в схлопнутой группе — группа раскрывается.
    openDiff(o) {
      if (!o || !o.file) return false;
      closePop();
      const it = findByFile(o.file);
      if (it) select(it.id);
      if (it && it.kind === 'pile') markRow(it, it.hit, true);
      const state = o.state === 'deleted' || o.state === 'del' ? 'del' : o.state === 'added' || o.state === 'untracked' || o.state === 'new' ? 'new' : 'mod';
      showDiff({ file: o.file, hunks: Array.isArray(o.hunks) ? o.hunks : [], rev: o.rev, baseRev: o.baseRev, section: o.section || null, state,
        binary: !!o.binary, snippet: o.snippet, code: !isAssetFile(o.file) });
      return true;
    },
    closeDiff() { closePop(); },
    // Состояние вида для сохранения окном (закреплённые карточки): см. FORMAT.md.
    state() { return viewState(); },
    destroy() {
      destroyed = true;
      closeGhosts();
      dropPopAp();
      for (const it of S.items.values()) if (it.kind === 'pile') dropPileAp(it);
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', still);
      document.removeEventListener('pointerdown', outsideDown, true);
      document.removeEventListener('keydown', escKey);
      el.innerHTML = '';
      el.classList.remove('lcm-root');
    },
  };
}

global.FocusChangeMap3D = { render };
})(typeof globalThis !== 'undefined' ? globalThis : window);
