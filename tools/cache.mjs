import {readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
const paths=['/',...readdirSync('dist',{recursive:true,withFileTypes:true}).filter(f=>f.isFile() && f.name!=='sw.js').map(f=>f.parentPath.replaceAll('\\','/').replace(/^dist/,'')+'/'+f.name)]
const worker=readFileSync('tools/sw.js','utf8').replace('/*ASSETS*/',JSON.stringify(paths)).replace('VERSION',randomUUID())
writeFileSync('dist/sw.js',worker)
