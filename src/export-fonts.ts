// This module is loaded only for documents containing a formula. Force the
// WOFF2 files into data URIs so moving the exported HTML never breaks math.
import stylesheet from 'katex/dist/katex.min.css?raw'
import license from 'katex/LICENSE?raw'

const fonts = import.meta.glob<string>('../node_modules/katex/dist/fonts/*.woff2', {
  query: '?inline',
  import: 'default',
  eager: true,
  exhaustive: true,
})

export const embeddedMath =
  '/* KaTeX\n' +
  license +
  '\n*/\n' +
  stylesheet.replace(
    /src:url\(["']?(?:\.\/)?fonts\/([^)"']+\.woff2)["']?\)[^}]+/g,
    (_match, filename: string) => {
      const data = fonts['../node_modules/katex/dist/fonts/' + filename]
      if (!data?.startsWith('data:')) throw new Error('无法嵌入公式字体 ' + filename)
      return 'src:url("' + data + '") format("woff2")'
    },
  )
