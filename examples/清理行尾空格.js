// 选中一段文本时只处理选区，否则处理整篇文档。可用 Ctrl+Z 撤销。
return (selection || text).replace(/[ \t]+$/gm, '')
