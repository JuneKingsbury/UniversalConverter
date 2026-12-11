const u=Math.floor(82.54666666666667),T={8364:128,8218:130,402:131,8222:132,8230:133,8224:134,8225:135,710:136,8240:137,352:138,8249:139,338:140,381:142,8216:145,8217:146,8220:147,8221:148,8226:149,8211:150,8212:151,732:152,8482:153,353:154,8250:155,339:156,382:158,376:159};function I(o){let t="";for(const n of o){const c=n.codePointAt(0);if(c===9)t+="    ";else{if(c<32)continue;c<127||c>=160&&c<=255?t+=n:T[c]?t+=String.fromCharCode(T[c]):t+="?"}}return t}function h(o){const t=new Uint8Array(o.length);for(let n=0;n<o.length;n++)t[n]=o.charCodeAt(n)&255;return t}function _(o){const t=String(o).replace(/\r\n?/g,`
`),n=A(t,u).map(I),c=Math.floor((841.89-100)/14),x=[];for(let r=0;r<n.length;r+=c)x.push(n.slice(r,r+c));x.length===0&&x.push([]);const e=[];let s=1;const i=()=>s++,f=i(),l=i(),a=i(),p=x.map(()=>i()),d=x.map(()=>i());e.push({id:f,content:`<< /Type /Catalog /Pages ${l} 0 R >>`}),e.push({id:l,content:`<< /Type /Pages /Kids [${p.map(r=>`${r} 0 R`).join(" ")}] /Count ${x.length} >>`}),e.push({id:a,content:"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"});for(let r=0;r<x.length;r++){const g=E(x[r]);e.push({id:p[r],content:`<< /Type /Page /Parent ${l} 0 R /MediaBox [0 0 ${595.28} ${841.89}] /Contents ${d[r]} 0 R /Resources << /Font << /F1 ${a} 0 R >> >> >>`}),e.push({id:d[r],content:`<< /Length ${g.length} >>
stream
${g}
endstream`})}return $(e,f)}function E(o){let t=`BT
/F1 12 Tf
50 ${791.89} Td
14 TL
`;for(const n of o)t+=`(${H(n)}) Tj T*
`;return t+="ET",t}function H(o){return o.replace(/\\/g,"\\\\").replace(/\(/g,"\\(").replace(/\)/g,"\\)")}function A(o,t){const n=[];for(const c of o.split(`
`)){if(c.length===0){n.push("");continue}const x=c.split(" ").flatMap(s=>{const i=[];for(let f=0;f<s.length;f+=t)i.push(s.slice(f,f+t));return i.length?i:[""]});let e="";for(const s of x)e&&e.length+s.length+1>t?(n.push(e),e=s):e=e?e+" "+s:s;e&&n.push(e)}return n}function $(o,t){let n=`%PDF-1.4
%âãÏÓ
`;const c=[];for(const s of o)c.push({id:s.id,offset:n.length}),n+=`${s.id} 0 obj
${s.content}
endobj
`;const x=n.length;n+=`xref
`,n+=`0 ${o.length+1}
`,n+=`0000000000 65535 f 
`;const e=[...c].sort((s,i)=>s.id-i.id);for(const s of e)n+=`${String(s.offset).padStart(10,"0")} 00000 n 
`;return n+=`trailer
`,n+=`<< /Size ${o.length+1} /Root ${t} 0 R >>
`,n+=`startxref
`,n+=`${x}
`,n+=`%%EOF
`,new Blob([h(n)],{type:"application/pdf"})}export{_ as generatePdf,I as toWinAnsi};
