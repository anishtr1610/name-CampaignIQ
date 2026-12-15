const fs = require('node:fs')
function read(file) {
  const rows = []
  let row = [], field = '', quoted = false
  const data = fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'').replace(/\r\n/g,'\n')
  for (let i=0; i<=data.length; i++) {
    const c = data[i] ?? '\n'
    if (c === '"') {
      if (quoted && data[i+1] === '"') { field += '"'; i++ }
      else quoted = !quoted
    } else if (!quoted && (c === ',' || c === '\n')) {
      row.push(field)
      field = ''
      if (c === '\n') {
        if (row.length>1 || row[0]) rows.push(row)
        row = []
      }
    } else field += c
  }
  if (quoted) throw Error('Incomplete CSV')
  const header = rows.shift()
  return rows.map(r=>{
    if(r.length!==header.length) throw Error('Bad CSV row '+r[0])
    return Object.fromEntries(header.map((k,i)=>[k,r[i]]))
  })
}
const escape = v => /[",\r\n]/.test(v) ? '"'+String(v).replaceAll('"','""')+'"' : String(v)
function csv(rows, keys=Object.keys(rows[0])) {
  return [keys.join(','),...rows.map(r=>keys.map(k=>escape(r[k])).join(','))].join('\n')+'\n'
}
module.exports={read,csv}
