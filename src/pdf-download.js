export function preparePDFDownload(doc, name, {url=globalThis.URL, BlobClass=globalThis.Blob}={}) {
  const bytes=doc.output('arraybuffer');
  const header=bytes instanceof ArrayBuffer?new Uint8Array(bytes,0,Math.min(5,bytes.byteLength)):[];
  if(String.fromCharCode(...header)!=='%PDF-')throw new Error('No se ha podido preparar un PDF válido.');
  const blob=new BlobClass([bytes],{type:'application/pdf'}),href=url.createObjectURL(blob);
  let released=false;
  return {href,name,release(){if(!released){released=true;url.revokeObjectURL(href);}}};
}

export function startPDFDownload(file, {document=globalThis.document,schedule=globalThis.setTimeout}={}) {
  let link;
  try {
    link=document.createElement('a');
    link.href=file.href;link.download=file.name;link.target='_blank';link.rel='noopener';
    document.body.append(link);link.click();return true;
  } catch {
    // The prepared PDF remains available through the visible open/download links.
    return false;
  } finally {
    // Keep the anchor alive while mobile browsers hand the file to their downloader.
    if(link)schedule(()=>link.remove(),1000);
  }
}
