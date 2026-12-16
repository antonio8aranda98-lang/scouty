import test from 'node:test';
import assert from 'node:assert/strict';
import {preparePDFDownload,startPDFDownload} from '../src/pdf-download.js';
const bytes=new TextEncoder().encode('%PDF-1.7\nEjemplo de prueba\n%%EOF').buffer;
test('Descarga PDF: conserva un PDF válido para abrirlo si el navegador bloquea la descarga automática',async()=>{
  const revoked=[],blobs=[];
  const url={createObjectURL(blob){blobs.push(blob);return'blob:scouty-test';},revokeObjectURL(href){revoked.push(href);}};
  const file=preparePDFDownload({output:kind=>{assert.equal(kind,'arraybuffer');return bytes;}},'Informe-prueba.pdf',{url});
  assert.equal(blobs[0].type,'application/pdf');assert.ok((await blobs[0].text()).startsWith('%PDF-'));
  let removed=0;
  const document={createElement(){return{click(){throw new Error('Descarga bloqueada');},remove(){removed++;}};},body:{append(){}}};
  assert.equal(startPDFDownload(file,{document,schedule:fn=>fn()}),false);
  assert.equal(file.href,'blob:scouty-test');assert.equal(file.name,'Informe-prueba.pdf');assert.equal(removed,1);assert.deepEqual(revoked,[]);
  file.release();file.release();assert.deepEqual(revoked,['blob:scouty-test']);
});
test('Descarga PDF: el enlace usa el archivo preparado y elimina el elemento temporal',()=>{
  const link={click(){this.clicked=true;},remove(){this.removed=true;}};
  const document={createElement:()=>link,body:{append(el){assert.equal(el,link);}}};
  assert.equal(startPDFDownload({href:'blob:prepared',name:'Informe-prueba.pdf'},{document,schedule:fn=>fn()}),true);
  assert.equal(link.href,'blob:prepared');assert.equal(link.download,'Informe-prueba.pdf');assert.equal(link.rel,'noopener');assert.ok(link.clicked&&link.removed);
});
test('Descarga PDF: un fallo de generación no crea un enlace a contenido vacío o inválido',()=>{
  let created=0;const url={createObjectURL(){created++;}};
  for(const value of [undefined,new ArrayBuffer(0),new TextEncoder().encode('No es PDF').buffer]){
    assert.throws(()=>preparePDFDownload({output:()=>value},'Informe.pdf',{url}),/PDF válido/);
  }
  assert.equal(created,0);
});

test('Descarga PDF: conserva el enlace durante la entrega al descargador móvil',()=>{
  let removed=false,pending,delay;
  const link={click(){assert.equal(removed,false);},remove(){removed=true;}};
  assert.equal(startPDFDownload({href:'blob:test',name:'Informe.pdf'},{document:{createElement:()=>link,body:{append(){}}},schedule(fn,ms){pending=fn;delay=ms;}}),true);
  assert.equal(removed,false);assert.equal(delay,1000);pending();assert.equal(removed,true);
});
