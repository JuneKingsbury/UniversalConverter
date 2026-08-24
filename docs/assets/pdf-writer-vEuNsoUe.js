const I=Math.floor(82.54666666666667);function $(c){const r=u(c,I),n=Math.floor((841.89-100)/14),e=[];for(let o=0;o<r.length;o+=n)e.push(r.slice(o,o+n));e.length===0&&e.push([]);const i=[];let s=1;const t=()=>s++,a=t(),f=t(),l=t(),p=e.map(()=>t()),d=e.map(()=>t());i.push({id:a,content:`<< /Type /Catalog /Pages ${f} 0 R >>`}),i.push({id:f,content:`<< /Type /Pages /Kids [${p.map(o=>`${o} 0 R`).join(" ")}] /Count ${e.length} >>`}),i.push({id:l,content:"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"});for(let o=0;o<e.length;o++){const T=E(e[o]),g=new TextEncoder().encode(T);i.push({id:p[o],content:`<< /Type /Page /Parent ${f} 0 R /MediaBox [0 0 ${595.28} ${841.89}] /Contents ${d[o]} 0 R /Resources << /Font << /F1 ${l} 0 R >> >> >>`}),i.push({id:d[o],content:`<< /Length ${g.length} >>
stream
${T}
endstream`})}return H(i,a)}function E(c){let r=`BT
/F1 12 Tf
50 ${791.89} Td
14 TL
`;for(const n of c)r+=`(${h(n)}) Tj T*
`;return r+="ET",r}function h(c){return c.replace(/\\/g,"\\\\").replace(/\(/g,"\\(").replace(/\)/g,"\\)")}function u(c,r){const n=[];for(const e of c.split(`
`)){if(e.length===0){n.push("");continue}const i=e.split(" ");let s="";for(const t of i)s.length+t.length+1>r?(n.push(s),s=t):s=s?s+" "+t:t;s&&n.push(s)}return n}function H(c,r){let n=`%PDF-1.4
%âãÏÓ
`;const e=[];for(const t of c)e.push({id:t.id,offset:n.length}),n+=`${t.id} 0 obj
${t.content}
endobj
`;const i=n.length;n+=`xref
`,n+=`0 ${c.length+1}
`,n+=`0000000000 65535 f 
`;const s=[...e].sort((t,a)=>t.id-a.id);for(const t of s)n+=`${String(t.offset).padStart(10,"0")} 00000 n 
`;return n+=`trailer
`,n+=`<< /Size ${c.length+1} /Root ${r} 0 R >>
`,n+=`startxref
`,n+=`${i}
`,n+=`%%EOF
`,new Blob([n],{type:"application/pdf"})}export{$ as generatePdf};
