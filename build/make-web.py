#!/usr/bin/env python3
"""把桌面版的 index.html + style.css + app.js 内联成单文件网页版"""
import pathlib, re, sys

root = pathlib.Path(__file__).resolve().parent.parent
html = (root / 'renderer/index.html').read_text(encoding='utf-8')
css = (root / 'renderer/style.css').read_text(encoding='utf-8')
js = (root / 'renderer/app.js').read_text(encoding='utf-8')

html = html.replace('<link rel="stylesheet" href="style.css" />', f'<style>\n{css}\n</style>')
html = html.replace('<script src="app.js"></script>', f'<script>\n{js}\n</script>')
# 网页版隐藏窗口按钮
html = html.replace('</head>', '<style>.win-ctrls{display:none!important}</style>\n</head>')

out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else root.parent / 'PCL-Glass-Web/index.html'
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(html, encoding='utf-8')
print(f'写入 {out} · {len(html)/1024:.1f} KB')
