'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../src/statement-file.js');
const {read}=globalThis.StatementFile;

test('plain text keeps line endings, delimiters, quotes and leading zeroes regardless of suffix',async()=>{
  const tsv='证券代码\t成交金额\r\n000001\t"1,000.00"\r\n';
  assert.equal(await read(new Blob([tsv])),tsv);
  assert.equal(await read(new Blob(['\uFEFF',tsv])),tsv);
  assert.equal(await read(Object.assign(new Blob([tsv]),{name:'example.xls'})),tsv);
  const csv='证券代码,成交金额\n000001,"1,000.00"';
  assert.equal(await read(new Blob([csv])),csv);
});

test('UTF-16 with either BOM, GBK and GB18030 exports decode correctly',async()=>{
  const text='证券代码\t买卖\n000001\t买入';
  const utf16=Buffer.from('\uFEFF'+text,'utf16le');
  assert.equal(await read(new Blob([utf16])),text);
  assert.equal(await read(new Blob([utf16.swap16()])),text);
  const gbk=Buffer.from('d6a4c8afb4fac2eb09c2f2c2f40a30303030303109c2f2c8eb','hex');
  assert.equal(await read(new Blob([gbk])),text);
  const gb18030=Buffer.from('9439fc36','hex');
  assert.equal(await read(new Blob([gbk,gb18030])),text+'😀');
});

test('empty, binary, malformed and unsupported inputs return a local fallback without file content',async()=>{
  for (const data of ['', '    ', 'SECRET\x00record', '<html>SECRET</html>',
    Buffer.from('d0cf11e0a1b11ae1','hex'), Buffer.from('efbbbf81','hex'),
    Buffer.from('504b0304','hex'), Buffer.from('504b0304000000000000000000000000000000000000','hex')]){
    await assert.rejects(read(new Blob([data])),err=>/粘贴/.test(err.message)&&!err.message.includes('SECRET'));
    await assert.rejects(read(new Blob([data]),'en'),/Paste.*CSV/);
  }
});

test('reject a file larger than 10 MiB before reading it',async()=>{
  let accessed=false;
  const file={size:10*1024*1024+1,arrayBuffer(){accessed=true;}};
  await assert.rejects(read(file),/10 MiB/);
  assert.equal(accessed,false);
});
