import type { MoyueTheme } from './types'

/**
 * 导出专用的主题样式。
 *
 * 应用内主题 CSS 依赖 `.app-shell.theme-*` + `.region-block` 这套包装结构，
 * 而导出的 HTML 是纯标签 DOM（body.app-shell > main.reader-content > h1/p/...），
 * 直接拼接应用内 CSS 选择器匹配不上。这里按主题提供一份针对纯标签 DOM 的
 * 精简样式，让导出结果的视觉语言与应用内保持一致。
 */
const sketchNotebookExportCss = `
body.theme-sketch-notebook{
  --_paper:#fffefa;--_dot:rgb(47 125 116 / 10%);
  --_yellow:#ffecad;--_yellow-soft:#fff7dc;--_ray:#c79a4b;
  --_mint:#d9ede6;--_blue:#dcebe8;--_violet:#eae4f3;--_tint:#f2f9f6;
  --_line:color-mix(in srgb,var(--accent) 42%,var(--_paper));
  --_shadow:color-mix(in srgb,var(--accent) 11%,transparent);
  --_pen:"Microsoft YaHei","PingFang SC","Hiragino Sans GB",var(--reader-font);
  background-image:radial-gradient(circle at 1px 1px,var(--_dot) 1.1px,transparent 1.2px),radial-gradient(ellipse at 0% 0%,rgb(196 226 216 / 32%),transparent 62%);
  background-size:22px 22px,auto;background-color:var(--_paper);
}
body.theme-sketch-notebook main{max-width:var(--reader-width)}
body.theme-sketch-notebook :is(h1,h2,h3,h4,h5,h6){
  width:fit-content;max-width:100%;position:relative;isolation:isolate;
  font-family:var(--_pen);font-weight:600;letter-spacing:.02em;line-height:1.45;
  padding:.18em .46em .14em;margin:1.4em 0 .7em;color:var(--ink)
}
body.theme-sketch-notebook :is(h1,h2,h3,h4,h5,h6)::after{
  content:"";position:absolute;z-index:-1;inset:.08em 0;
  border-radius:.5em .3em .45em .28em / .32em .42em .26em .38em;
  background:linear-gradient(174deg,transparent 10%,var(--_yellow) 14% 85%,transparent 92%)
}
body.theme-sketch-notebook h1{padding-inline-end:1em}
body.theme-sketch-notebook h1::before{
  content:"";position:absolute;z-index:1;inset:-.1em auto auto .14em;width:1.3em;height:.32em;
  border:1px solid color-mix(in srgb,var(--_ray) 30%,transparent);border-radius:2px 3px;
  background:color-mix(in srgb,var(--_yellow) 90%,transparent);transform:rotate(-7deg)
}
body.theme-sketch-notebook h1::after{background:linear-gradient(174deg,transparent 9%,var(--_yellow-soft) 12% 87%,transparent 93%)}
body.theme-sketch-notebook h2::after,body.theme-sketch-notebook h3::after{
  border:1px solid var(--_line);
  background:linear-gradient(173deg,var(--_tint) 4%,var(--_mint) 15% 76%,var(--_tint) 96%);
  box-shadow:2px 2px var(--_shadow)
}
body.theme-sketch-notebook h3::after{background:linear-gradient(173deg,#f4f0fa 4%,var(--_violet) 17% 78%,#f4f0fa 96%)}
body.theme-sketch-notebook h4::after,body.theme-sketch-notebook h5::after,body.theme-sketch-notebook h6::after{
  inset-block:50% .07em;background:linear-gradient(179deg,var(--_blue) 20%,var(--_blue) 88%,transparent)
}
body.theme-sketch-notebook ul,body.theme-sketch-notebook ol{
  padding:.6em .95em .62em 2.15em;border:1px dashed var(--_line);
  border-radius:12px 17px 13px 15px / 16px 11px 15px 10px;background:var(--_tint)
}
body.theme-sketch-notebook li.task-item{list-style:none}
body.theme-sketch-notebook .task-checkbox{
  border:1px solid color-mix(in srgb,var(--_ray) 58%,var(--_paper));border-radius:3px 4px 3px 4px;
  background:color-mix(in srgb,var(--_yellow) 22%,var(--_paper))
}
body.theme-sketch-notebook blockquote{
  width:fit-content;max-width:100%;position:relative;margin-left:0;padding:.6em .98em !important;
  border:1px solid var(--_line) !important;border-radius:15px 20px 14px 12px / 14px 15px 11px 16px !important;
  background:color-mix(in srgb,var(--_mint) 52%,var(--_paper)) !important;color:var(--ink);
  box-shadow:2px 2px var(--_shadow)
}
body.theme-sketch-notebook blockquote p{margin:0}
body.theme-sketch-notebook pre{
  border:1px solid var(--_line);border-radius:12px 8px 13px 9px / 9px 11px 8px 12px;
  background:var(--code-bg);box-shadow:3px 3px var(--_shadow);padding:14px 16px
}
body.theme-sketch-notebook :not(pre) > code{
  border-radius:.2em .35em;background:var(--_yellow-soft);padding:.08em .25em
}
body.theme-sketch-notebook .table-scroll{
  border:1px solid var(--_line);border-radius:11px 8px 12px 9px / 8px 10px 7px 11px;
  background:var(--_tint);box-shadow:3px 3px var(--_shadow);overflow:hidden
}
body.theme-sketch-notebook table{border-collapse:collapse;width:100%;margin:0}
body.theme-sketch-notebook th,body.theme-sketch-notebook td{border-color:var(--_line);text-align:left}
body.theme-sketch-notebook th{background:color-mix(in srgb,var(--_violet) 34%,var(--_paper))}
body.theme-sketch-notebook mark{
  background:linear-gradient(177deg,transparent 23%,var(--_yellow) 26% 89%,transparent 94%);color:var(--ink)
}
body.theme-sketch-notebook a{color:var(--accent);text-decoration-color:color-mix(in srgb,var(--accent) 55%,transparent)}
body.theme-sketch-notebook hr{
  border:0;border-top:2px dashed color-mix(in srgb,var(--accent) 42%,var(--_paper));margin:2em 0
}
@media print{body.theme-sketch-notebook{background-image:none;background-color:#fff}}
`

const exportStyles: Record<string, string> = {
  'sketch-notebook': sketchNotebookExportCss,
}

export function themeExportCss(theme: MoyueTheme): string {
  return exportStyles[theme.manifest.id] ?? ''
}
