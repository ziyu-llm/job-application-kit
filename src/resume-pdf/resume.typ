// 简历的固定版式，中英文共用一份。内容从 doc.json 来，全部当文字印，不会当成排版代码执行。
#let d = json("doc.json")
#let zh = d.lang == "zh"
// 字号、行距、页边距照常见的一页纸简历（2026-12-16 调紧，原来是 10.5pt / 17pt / 18mm，一页少放约三成）
// 英文 2026-12-17 产品负责人定：字号小半号、行距和原简历一样 14pt、上下留白 8mm，一行多放几个词，少出只有一个词的一行
#let size = if zh { 10pt } else { 9.5pt }
#let base = if zh { 15pt } else { 14pt }   // 行距（基线到基线）
#let gap = base - size
#set document(title: d.name, author: d.name)
#set page(paper: "a4", margin: (x: 13mm, y: if zh { 12mm } else { 8mm }))
// 上下边固定成 1em，这样 行间空隙 = 行距 − 字号
#set text(font: if zh { ("Noto Serif SC", "New Computer Modern") } else { ("New Computer Modern", "Noto Serif SC") }, size: size, hyphenate: false,
  lang: d.lang, region: if zh { "cn" } else { "us" }, top-edge: 0.8em, bottom-edge: -0.2em,
  // 中文和西文之间不自动加空格：原简历写「基于Python」就印「基于Python」，一行放的字和原文一样（2026-12-17）；纸面的 text-autospace 跟着关
  cjk-latin-spacing: none)
#set smartquote(enabled: false)
// 折行和改简历页的纸面一样：一行放满了才换下一行，空格不压窄（不然差零点几 pt 的一句，PDF 一行、纸面两行）
// 中文不两端对齐，和纸面一样：一行里西文词少的时候，会把「（入门）」这种字之间拉开一大块
#set par(justify: not zh, leading: gap, spacing: gap, linebreaks: "simple", justification-limits: (spacing: (min: 100%, max: 150%), tracking: (min: 0em, max: 0em)))
#set list(indent: 5pt, body-indent: 5pt,
  marker: box(width: 5pt, align(center, text(font: "New Computer Modern")[•])))

// 一段文字是几小块，块和块之间可以换行（超长网址不能伸出纸外）
#let put(pieces) = pieces.map(p => if pieces.len() > 1 and p.clusters().len() == 1 { box(baseline: 0.2em, p) } else { p }).join()
#let linked(it) = if it.url != none { link(it.url, put(it.text)) } else { put(it.text) }
// 一行里加粗的几段照原简历（没读到的只加粗行首小标题），规则见 contracts 的 boldSpans，改简历的纸面也用它
#let run(segs) = segs.map(s => if s.bold { strong(put(s.text)) } else { put(s.text) }).join()
// 原件上靠右的那一截（tail）推到这一行最右边
#let row(it) = { let body = run(it.segs); if it.url != none { link(it.url, body) } else if it.tail.len() > 0 { body + h(1fr) + run(it.tail) } else { body } }

#align(center, {
  if d.name != "" { block(below: 9pt, text(size: 16pt, weight: "bold", par(leading: 8pt, put(d.heading)))) }
  // 联系方式一行放不下时，在两项之间换行，不从网址中间断开
  if d.contact.len() > 0 { block(width: 100%, layout(size => {
    let bar = h(0.9em) + "|" + h(0.9em)
    let rows = ((),)
    for item in d.contact.map(linked) {
      let row = rows.last() + (item,)
      if rows.last().len() > 0 and measure(row.join(bar)).width > size.width { rows.push((item,)) } else { rows.last() = row }
    }
    rows.map(row => row.join(bar)).join(linebreak())
  })) }
})
// 经历标题行：第二格同一行时中间放原简历的分隔符（「|」「—」）；另起一行时英文斜体。
// 哪几格加粗照原简历（没读到的照模板），右边每行放时间、地点，靠右。哪格在前、放第几行照原简历（contracts 的 entryRows、entryBold）
#let entry(e) = block(above: gap + 1pt, below: gap, sticky: true, width: 100%, {
  // 标题行放不下折行时不两端对齐（不然一行字被拉开），和纸面、原简历一样
  set par(justify: false)
  let b(on, body) = if on { strong(body) } else { body }
  let first = {
    b(e.bold.a, put(e.a))
    if not e.split and e.b.len() > 0 {
      if e.sep != none { b(e.bold.sep, e.sep); b(e.bold.b, put(e.b)) }
      else { if e.a.len() > 0 and not e.b.first().starts-with("（") { h(0.9em) }; b(e.bold.b, put(e.b)) }
    }
  }
  let side(r) = r.map(cell => cell.map(s => b(s.bold, s.text)).join()).join(h(1em))
  let cells = (first, side(e.r1))
  if e.split and (e.b.len() > 0 or e.r2.len() > 0) {
    cells += (if e.b.len() > 0 { let t = b(e.bold.b, put(e.b)); if zh { t } else { emph(t) } }, side(e.r2))
  }
  grid(columns: (1fr, auto), column-gutter: 1.2em, row-gutter: gap, align: (left, right), ..cells)
})
// 段标题下面的横线贴着标题，和下一行字隔开（2026-12-16：原来横线离下一行的字只有不到 1pt）
#let rule = 1pt
#for s in d.sections {
  // 原文写在第一个段标题前面的内容（ADR 0012）不印标题
  if s.title != "" { block(above: base + 4pt - 11.7pt, below: rule + if zh { 6pt } else { 4.6pt }, sticky: true, width: 100%, {
    text(size: 12pt, weight: "bold", s.title)
    place(bottom, dy: rule, line(length: 100%, stroke: 0.5pt))
  }) }
  for it in s.items {
    if it.kind == "entry" { entry(it) }
    else if it.kind == "bullet" { list(row(it)) }
    else { par(row(it)) }
  }
}
