import {build} from 'vite'
import {mkdir,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
const here=fileURLToPath(new URL('.',import.meta.url))
const result=await build({
  root: here, configFile:false, publicDir:false,
  build:{
    target:'es2022',write:false,minify:true,cssCodeSplit:false,
    rolldownOptions:{input:here+'main.tsx',output:{format:'es'}}
  }
})
const files=[result].flat().flatMap(r=>r.output)
const js=files.filter(f=>f.type==='chunk')
const css=files.filter(f=>f.fileName.endsWith('.css'))
if(js.length!==1||css.length!==1) throw Error('Expected one script and one stylesheet')
for (const [ext,content] of [['js',js[0].code],['css',css[0].source]]) {
  await mkdir(here+'../'+ext,{recursive:true})
  await writeFile(here+'../'+ext+'/command-centre.'+ext,content)
}
