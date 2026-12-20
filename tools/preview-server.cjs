// Local QA only. Vercel uses the real /api functions, never this server.
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.webmanifest':'application/manifest+json'};
http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  res.setHeader('Cache-Control','no-store');
  // Exercise production browser policies during local QA as well.
  const config=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8'));
  for(const rule of config.headers||[]) {
    if(new RegExp('^'+rule.source+'$').test(url.pathname)) {
      for(const {key,value} of rule.headers) res.setHeader(key,value);
    }
  }
  if(url.pathname==='/api/auth-config'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({enabled:false,previewOnly:true}));}
  let file;try{const decoded=decodeURIComponent(url.pathname);if(decoded.split('/').some(p=>p.startsWith('.'))||decoded.startsWith('/api/'))throw new Error();file=path.resolve(root,'.'+(decoded==='/'?'/index.html':decoded));if(!file.startsWith(root+path.sep))throw new Error();}catch{res.writeHead(403);return res.end('Forbidden');}
  fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);return res.end('Not found');}res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(data);});
}).listen(Number(process.env.PORT||(process.argv.includes('--port')?process.argv[process.argv.indexOf('--port')+1]:3000)),'0.0.0.0',()=>console.log('BIL local evaluation preview ready'));
