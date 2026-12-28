import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {COMPANY,COMPANY_LINE,companyFooterMarkup} from '../dist/legal.mjs';
import {COMPANY_LINE_PAGES,legalPages,withCompanyLine} from '../scripts/legal-pages.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('toda página HTML pública traz a linha da empresa no HTML servido, uma única vez',()=>{
 const served=readdirSync(new URL('../dist/',import.meta.url)).filter(name=>name.endsWith('.html')).map(name=>'dist/'+name).sort();
 assert.deepEqual(served,[...COMPANY_LINE_PAGES,...Object.keys(legalPages())].sort(),'página nova: inclua em COMPANY_LINE_PAGES');
 for(const path of served){
  const visible=read(path).replace(/<!--[\s\S]*?-->/g,'').replace(/<script[\s\S]*?<\/script>/g,'');
  assert.equal(visible.split(COMPANY_LINE).length-1,1,path);
  assert.ok(visible.indexOf(COMPANY_LINE)>visible.indexOf('<body'),path);
 }
});

test('a linha usa o mesmo CNPJ e a mesma razão social dos documentos legais',()=>{
 assert.ok(COMPANY_LINE.includes('CNPJ '+COMPANY.cnpj));
 assert.ok(COMPANY_LINE.includes(COMPANY.legalName.toLocaleUpperCase('pt-BR')));
});

test('o rodapé das páginas escritas à mão vem de dist/legal.mjs',()=>{
 for(const path of COMPANY_LINE_PAGES)assert.equal(withCompanyLine(read(path),path),read(path),path+': rode node scripts/legal-pages.mjs');
 assert.throws(()=>withCompanyLine('<body></body>'),/exatamente um/);
 assert.equal(withCompanyLine('<footer class="company-line">velho</footer>'),companyFooterMarkup());
});

test('dentro da conta a linha some: ela é das telas sem login',()=>{
 assert.match(read('dist/bootstrap.mjs'),/if\(platform\)\{[^}]*?querySelector\('\.company-line'\)\?\.remove\(\)/);
 assert.match(read('dist/admin.css'),/\.am\[data-state="ready"\]~\.company-line\{display:none\}/);
});
