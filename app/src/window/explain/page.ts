// A page of formatted text for the board (board_page): Markdown and HTML tags, in the look of the explanations.
import { markdown } from "./markdown.js";

export const PAGE_CSS = `
.page{line-height:1.45}
.page>:first-child,.page td>:first-child,.page th>:first-child,.page li>:first-child,.page blockquote>:first-child{margin-top:0}
.page>:last-child,.page td>:last-child,.page th>:last-child,.page li>:last-child,.page blockquote>:last-child{margin-bottom:0}
.page h1{font-size:25px;margin:0 0 16px}
.page.narrow h1{font-size:21px}
.page h2{font-size:20px;line-height:1.3;font-weight:650;margin:22px 0 9px}
.page h3{font-size:17px;line-height:1.3;font-weight:650;margin:18px 0 7px}
.page h4{font-size:15px;font-weight:650;color:var(--dim);margin:14px 0 5px}
.page p{margin:0 0 10px}
.page b,.page strong{font-weight:650}
.page i,.page em{font-style:italic}
.page small{font-size:.87em;color:var(--dim)}
.page a{color:color-mix(in srgb,#5b9dff 80%,var(--tx))}
.page u{color:inherit;text-decoration:underline}
.page ul,.page ol{margin:0 0 10px;padding-left:21px}
.page li{margin:4px 0}
.page li:first-child{margin-top:0}
.page li>ul,.page li>ol{margin:4px 0}
.page li::marker{color:var(--mute)}
.page table{border-collapse:collapse;width:100%;margin:4px 0 16px}
.page caption{text-align:left;color:var(--dim);padding-bottom:6px}
.page th,.page td{border:1px solid var(--ln);padding:9px 12px 10px;text-align:left;vertical-align:top;overflow-wrap:break-word}
.page th{background:var(--pn);font-weight:650}
.page td ul,.page td ol{padding-left:17px}
.page code{padding:1px 5px 2px;border-radius:5px;background:color-mix(in srgb,var(--mix) 8%,transparent)}
.page kbd{padding:1px 6px 2px;border-radius:5px;border:1px solid var(--ln);background:var(--pn);font:inherit;font-size:.88em}
.page pre{
  margin:4px 0 14px; padding:11px 14px 12px; border-radius:9px; background:var(--pn); border:1px solid var(--ln); white-space:pre-wrap; overflow-wrap:anywhere;
  font:13px/1.5 "Cascadia Mono",Consolas,monospace
}
.page blockquote{margin:4px 0 12px;padding:2px 0 2px 14px;border-left:3px solid var(--ln);color:var(--dim)}
.page hr{border:0;border-top:1px solid var(--ln);margin:18px 0}
.page mark{color:inherit;background:color-mix(in srgb,var(--wa) 32%,transparent);border-radius:4px;padding:0 3px}
.page .good{--k:var(--ok)}
.page .bad{--k:var(--no)}
.page .warn{--k:var(--wa)}
.page :is(.good,.bad,.warn){color:color-mix(in srgb,var(--k) 75%,var(--tx))}
.page :is(td,th,p,div,section,blockquote):is(.good,.bad,.warn){color:inherit;background:color-mix(in srgb,var(--k) 14%,var(--bg))}
.page :is(p,div,section):is(.good,.bad,.warn){padding:9px 13px 10px;border-radius:9px;border:1px solid color-mix(in srgb,var(--k) 45%,var(--bg))}
.page .dim{color:var(--dim)}
`;

/** Fills the page and gives its name: the first heading, else how the text begins. */
export function fillPage(text: string, root: HTMLElement): string {
  root.append(...markdown(text));
  const name = (root.querySelector("h1, h2, h3, h4") ?? root).textContent!.trim().replace(/\s+/g, " ");
  return name.length > 80 ? `${name.slice(0, 77)}...` : name;
}
