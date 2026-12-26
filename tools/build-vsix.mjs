import fs from 'node:fs'
import { strToU8, zipSync, unzipSync } from 'fflate'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'
import { Script } from 'node:vm'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)
const req = createRequire(import.meta.url)
const ext = req('../integrations/vscode/package.json')
assert.equal(ext.version, req('../package.json').version)
const manifest = strToU8(`<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
<Metadata>
<Identity Language="zh-CN" Id="${ext.name}" Version="${ext.version}" Publisher="${ext.publisher}"/>
<DisplayName>在墨栖中打开</DisplayName><Description xml:space="preserve">使用墨栖打开本地 Markdown 文档并定位光标。</Description>
<Categories>Other</Categories><Tags>markdown,inkfold</Tags><GalleryFlags>Public</GalleryFlags>
<Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="${ext.engines.vscode}"/><Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui"/><Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value=""/><Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value=""/></Properties>
<License>extension/LICENSE.txt</License></Metadata>
<Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
<Dependencies/><Assets>
<Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
<Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
<Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true"/>
</Assets></PackageManifest>`)
const files = {
  'extension.vsixmanifest': manifest,
  '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="vsixmanifest" ContentType="text/xml"/>
<Default Extension="js" ContentType="application/javascript"/>
<Default Extension="json" ContentType="application/json"/>
<Default Extension="txt" ContentType="text/plain"/>
<Default Extension="md" ContentType="text/markdown"/>
</Types>`),
  'extension/LICENSE.txt': fs.readFileSync('LICENSE'),
}
for (const file of ['package.json', 'extension.js', 'lookup.js', 'README.md'])
  files['extension/' + file] = fs.readFileSync('integrations/vscode/' + file)
for (const file of ['extension.js', 'lookup.js']) new Script(files['extension/' + file].toString())
const archive = zipSync(files)
const unpacked = unzipSync(archive)
for (const [name, data] of Object.entries(files))
  assert.deepEqual(Buffer.from(unpacked[name]), Buffer.from(data))
const dest = 'output/integrations/InkFold-' + ext.version + '.vsix'
fs.mkdirSync(path.dirname(dest), { recursive: true })
fs.writeFileSync(dest, archive)
console.log('VSIX verified', dest)
