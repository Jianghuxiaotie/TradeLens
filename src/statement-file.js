(() => {
  'use strict';

  const MiB = 1024 * 1024;
  const decoder = label=>new TextDecoder(label,{fatal:true});
  function check(condition) {
    if (!condition) throw new Error('Unsupported statement');
  }

  function decodeText(bytes) {
    if (bytes[0]===0xff && bytes[1]===0xfe) return decoder('utf-16le').decode(bytes);
    if (bytes[0]===0xfe && bytes[1]===0xff) return decoder('utf-16be').decode(bytes);
    try { return decoder('utf-8').decode(bytes); }
    catch (error) {
      // An explicit UTF-8 BOM means a decoding error is a corrupt file.
      if (bytes[0]===0xef && bytes[1]===0xbb && bytes[2]===0xbf) throw error;
      return decoder('gb18030').decode(bytes);
    }
  }

  // Read the central directory to locate only the three XML parts needed.
  // No archive entries are written to disk. Reject ZIP64 and encryption.
  function directory(bytes) {
    const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
    const u16=i=>data.getUint16(i,true);
    const u32=i=>data.getUint32(i,true);
    let end=bytes.length-22;
    const min=Math.max(0,end-65535);
    while (end>=min && (u32(end)!==0x06054b50 || end+22+u16(end+20)!==bytes.length)) end--;
    check(end>=min && !u32(end+4));
    const count=u16(end+10);
    let offset=u32(end+16);
    check(count<=512 && count===u16(end+8) && offset+u32(end+12)===end);
    const parts=new Map();
    let size=0;
    for (let n=0;n<count;n++) {
      check(u32(offset)===0x02014b50 && !(u16(offset+8)&1));
      const length=u16(offset+28);
      const name=decoder('utf-8').decode(bytes.subarray(offset+46,offset+46+length));
      const method=u16(offset+10), packed=u32(offset+20), expanded=u32(offset+24);
      const header=u32(offset+42);
      check(!parts.has(name) && u32(header)===0x04034b50 && u16(header+8)===method);
      const start=header+30+u16(header+26)+u16(header+28);
      check(start+packed<=u32(end+16));
      parts.set(name,{method,expanded,crc:u32(offset+16),bytes:bytes.subarray(start,start+packed)});
      offset+=46+length+u16(offset+30)+u16(offset+32);
      size+=expanded;
      check(size<=24*MiB);
    }
    check(offset===end);
    return parts;
  }

  async function unpack({method,expanded,bytes}) {
    if (method===0) {
      check(bytes.length===expanded);
      return bytes;
    }
    check(method===8);
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader=stream.getReader();
    const result=new Uint8Array(expanded);
    let offset=0;
    while (true) {
      const {value,done}=await reader.read();
      if (done) break;
      if (offset+value.length>expanded) {
        await reader.cancel();
        throw new Error('Invalid expanded size');
      }
      result.set(value,offset);
      offset+=value.length;
    }
    check(offset===expanded);
    return result;
  }

  // Raw DEFLATE does not check the ZIP checksum. A damaged digit can change P&L.
  const crcTable=Uint32Array.from({length:256},(_,i)=>{
    for (let b=0;b<8;b++) i=(i>>>1)^((i&1)?0xedb88320:0);
    return i;
  });
  const tags=(element,name)=>element.getElementsByTagNameNS('*',name);
  async function xml(part,root) {
    const data=await unpack(part);
    let crc=0xffffffff;
    for (const byte of data) crc=crcTable[(crc^byte)&255]^(crc>>>8);
    check((~crc>>>0)===part.crc);
    const text=decoder('utf-8').decode(data);
    check(!/<!DOCTYPE|<!ENTITY/i.test(text));
    const doc=new DOMParser().parseFromString(text,'application/xml');
    check(doc.documentElement.localName===root && !tags(doc,'parsererror').length);
    return doc;
  }

  // Read plain or rich strings without duplicating phonetic annotations.
  function stringValue(element) {
    return Array.from(tags(element,'t')).filter(t=>t.parentElement.localName!=='rPh')
      .map(t=>t.textContent).join('');
  }

  function value(cell,strings) {
    const type=cell.getAttribute('t') || 'n';
    if (type==='inlineStr') return stringValue(cell);
    const raw=tags(cell,'v')[0]?.textContent ?? '';
    if (type==='s') {
      check(/^\d+$/.test(raw) && +raw<strings.length);
      return strings[+raw];
    }
    check(['n','d','str','b'].includes(type));
    return raw;
  }

  function quoted(text) {
    return /[,\t\r\n"]/.test(text) ? '"'+text.replaceAll('"','""')+'"' : text;
  }

  async function spreadsheet(bytes) {
    const parts=directory(bytes);
    const book=await xml(parts.get('xl/workbook.xml'),'workbook');
    const epoch=tags(book,'workbookPr')[0]?.getAttribute('date1904');
    check(tags(book,'sheet').length===1 && (!epoch || epoch==='0' || epoch==='false'));
    const sheets=[...parts.keys()].filter(path=>/^xl\/worksheets\/[^/]+\.xml$/.test(path));
    check(sheets.length===1);
    const shared=parts.get('xl/sharedStrings.xml');
    const strings=shared ? Array.from(tags(await xml(shared,'sst'),'si'),stringValue) : [];
    const sheet=await xml(parts.get(sheets[0]),'worksheet');
    check(!tags(sheet,'f').length && !tags(sheet,'mergeCell').length);
    const rows=[];
    let width=0, chars=0;
    for (const row of tags(sheet,'row')) {
      const number=Number(row.getAttribute('r'));
      check(Number.isInteger(number) && number>rows.length && number<=100000);
      const fields=[];
      for (const cell of tags(row,'c')) {
        const ref=/^([A-Z]{1,3})(\d+)$/.exec(cell.getAttribute('r'));
        check(ref && +ref[2]===number);
        let column=0;
        for (const letter of ref[1]) column=26*column+letter.charCodeAt(0)-64;
        check(column>fields.length && column<=256);
        const text=quoted(value(cell,strings));
        chars+=text.length;
        check(chars<=10*MiB);
        fields[column-1]=text;
      }
      width=Math.max(width,fields.length);
      rows[number-1]=fields;
    }
    // Pad sparse rows to the same width for the strict statement reader.
    check(width && width*rows.length<=2000000);
    return Array.from(rows,fields=>{
      if (!fields) return '';
      fields.length=width;
      return fields.join('\t');
    }).join('\n');
  }

  async function read(file,lang='zh') {
    const zh=lang==='zh';
    if (file.size>10*MiB) throw new Error(zh?'单个交割单文件不能超过 10 MiB。':'The statement file cannot exceed 10 MiB.');
    try {
      const bytes=new Uint8Array(await file.arrayBuffer());
      check(bytes.length && bytes.length<=10*MiB);
      if (bytes[0]===0x50 && bytes[1]===0x4b && bytes[2]===3 && bytes[3]===4) return await spreadsheet(bytes);
      check(!(bytes[0]===0xd0 && bytes[1]===0xcf));
      const text=decodeText(bytes);
      check(text.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text) && !/^\s*</.test(text));
      return text;
    } catch {
      throw new Error(zh ?
        '无法读取，请在 Excel 复制含表头的成交明细粘贴，或另存为 UTF-8 CSV。仅支持纯文本或无公式、无合并单元格的单表 XLSX。' :
        'Cannot read this file. Paste the details with headers from Excel or save as UTF-8 CSV. Use plain text or a single-sheet XLSX without formulas or merged cells.');
    }
  }
  function looksLikeStatement(buffer) {
    // Matching only the header keeps equity fills out of the USD futures importer.
    const prefix=new Uint8Array(buffer,0,Math.min(4096,buffer.byteLength));
    return ['utf-8','gb18030','utf-16le','utf-16be'].some(label=>{
      const header=new TextDecoder(label).decode(prefix).trimStart().split(/\r?\n/,1)[0];
      return /证券代码|股票代码|证券代号/.test(header);
    });
  }
  globalThis.StatementFile={read,looksLikeStatement};
})();
