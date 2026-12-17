const { chromium } = require(process.env.PW);
const fs=require('fs'),path=require('path');
const dir=path.resolve(process.argv[2]); const files=fs.readdirSync(dir).filter(f=>f.endsWith('.jpg')).sort();
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1800,height:1020}});
for(let i=0;i<files.length;i+=9){const imgs=files.slice(i,i+9).map(f=>`<div style="position:relative"><img src="data:image/jpeg;base64,${fs.readFileSync(path.join(dir,f)).toString('base64')}" style="width:600px;height:338px"><b style="position:absolute;top:0;left:0;background:#ff0;font:20px sans-serif">${f}</b></div>`).join('');
await p.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(3,600px)">${imgs}</body>`);await p.waitForTimeout(500);
await p.screenshot({path:path.join(dir,'..',`sheet${String(i/9+1).padStart(2,'0')}.png`)});}
await b.close();})();
