const fs=require('fs');
module.exports=function patch(file, pairs){
  let raw=fs.readFileSync(file,'utf8'); const crlf=raw.includes('\r\n'); let s=raw.replace(/\r\n/g,'\n');
  for(const [a,b] of pairs){ if(!s.includes(a)){console.error('MISSING in '+file+': '+a.slice(0,70).replace(/\n/g,'\\n'));process.exit(1);} s=s.split(a).join(b); }
  fs.writeFileSync(file, crlf? s.replace(/\n/g,'\r\n'):s);
};
