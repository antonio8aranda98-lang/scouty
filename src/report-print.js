// This route prints the current review, without jsPDF, Blob URLs or a new window.
let activeCleanup;
export function clearReportPrint(){activeCleanup?.();}
export function prepareReportPrint(sheet,{document=globalThis.document}={}) {
  if(!sheet)throw new Error('No hay un informe para imprimir.');
  const copy=sheet.cloneNode(true);
  const originals=[...sheet.querySelectorAll('textarea')];
  copy.querySelectorAll('textarea').forEach((field,index)=>{
    const value=originals[index].value;
    if(!value.trim()){field.closest('.report-section').remove();return;}
    const text=document.createElement('p');
    text.className='print-report-text';text.textContent=value;
    field.replaceWith(text);
  });
  copy.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
  copy.querySelectorAll('label[for]').forEach(node=>node.removeAttribute('for'));
  const root=document.createElement('div');root.id='print-report';root.append(copy);
  document.querySelector('#print-report')?.remove();
  document.body.append(root);
  return root;
}

export function printReport(sheet,name,{document=globalThis.document,window=globalThis.window}={}) {
  if(typeof window.print!=='function')throw new Error('Este navegador no permite imprimir.');
  clearReportPrint();
  const root=prepareReportPrint(sheet,{document}),title=document.title;
  const cleanup=()=>{root.remove();document.title=title;document.body.classList.remove('printing-report');window.removeEventListener('afterprint',cleanup);activeCleanup=null;};
  activeCleanup=cleanup;
  document.title=name;document.body.classList.add('printing-report');
  window.addEventListener('afterprint',cleanup);
  try {window.print();}catch(error){cleanup();throw error;}
}
