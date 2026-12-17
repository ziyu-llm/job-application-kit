// 简历的固定版式，中英文共用一份。内容从 doc.json 来，全部当文字印，不会当成排版代码执行。
#let d = json("doc.json")
#let zh = d.lang == "zh"
#let base = if zh { 17pt } else { 14pt }   // 行距（基线到基线）
#let gap = base - 10.5pt
#set document(title: d.name, author: d.name)
#set page(paper: "a4", margin: (x: 18mm, y: 17mm))
// 上下边固定成 1em，这样 行间空隙 = 行距 − 字号
#set text(font: if zh { ("Noto Serif SC", "New Computer Modern") } else { ("New Computer Modern", "Noto Serif SC") }, size: 10.5pt, hyphenate: false,
  lang: d.lang, region: if zh { "cn" } else { "us" }, top-edge: 0.8em, bottom-edge: -0.2em)
#set smartquote(enabled: false)
#set par(justify: true, leading: gap, spacing: gap)
#set list(indent: 5pt, body-indent: 5pt,
  marker: box(width: 5pt, align(center, text(font: "New Computer Modern")[•])))

// 一段文字是几小块，块和块之间可以换行（超长网址不能伸出纸外）
#let put(pieces) = pieces.map(p => if pieces.len() > 1 and p.clusters().len() == 1 { box(baseline: 0.2em, p) } else { p }).join()
#let linked(it) = if it.url != none { link(it.url, put(it.text)) } else { put(it.text) }

#align(center, {
  if d.name != "" { block(below: 11.6pt, text(size: 20pt, weight: "bold", par(leading: 8pt, put(d.heading)))) }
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
#let entry(e) = block(above: gap + 3pt, below: gap, sticky: true, width: 100%, grid(
  columns: (1fr, auto), column-gutter: 1.2em,
  {
    strong(put(e.org))
    if zh and e.role.len() > 0 { if e.org.len() > 0 and not e.role.first().starts-with("（") { h(0.9em) }; put(e.role) }
    if not zh and e.role.len() > 0 { if e.org.len() > 0 { linebreak() }; emph(put(e.role)) }
  },
  e.date,
))
#for s in d.sections {
  block(above: base + 8pt - 11.7pt, below: base + 4pt - 10.8pt, sticky: true, width: 100%, {
    text(size: 12pt, weight: "bold", s.title)
    place(bottom, dy: 2.35pt, line(length: 100%, stroke: 0.5pt))
  })
  for it in s.items {
    if it.kind == "entry" { entry(it) }
    else if it.kind == "bullet" { list(linked(it)) }
    else { par(linked(it)) }
  }
}
