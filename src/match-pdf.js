import { jsPDF } from 'jspdf';
import { SECTIONS } from './model.js';
import { playerFields, validateMatchReport } from './match-model.js';
import { reportTheme, drawBrandLogo } from './brands.js';
import { DISPLAY_FONT } from './report-font.js';
import { hasHeatmap, normalizeHeatmap, HEATMAP_ZONES, heatmapColors } from './heatmap.js';
const clean=v=>String(v??'').replace(/[\u2010-\u2015]/g,'-').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/…/g,'...').replace(/[^\u0020-\u00ff\n]/g,'');

export function buildMatchPDF(type,draft) {
  const report=validateMatchReport(draft.report,draft.players),t=reportTheme(type),doc=new jsPDF({unit:'mm',format:'a4',compress:true});
  doc.addFileToVFS('BebasNeue-Regular.ttf',DISPLAY_FONT);doc.addFont('BebasNeue-Regular.ttf','Display','normal');
  doc.setProperties({title:`Captación - ${clean(draft.data.match)}`,subject:'Informe global del partido y seleccionados',creator:'Scouty'});
  const left=13,width=184,bottom=274,top=36,cursor={page:1,y:top},links=[],profilePages=new Map();
  function text(value,x,y,size=9,color=t.text,font='helvetica',weight='normal',options={}) {doc.setFont(font,weight);doc.setFontSize(size);doc.setTextColor(...color);doc.text(clean(value),x,y,{renderingMode:'fill',...options});}
  function lines(value,w,size=9,font='helvetica',weight='normal'){doc.setFont(font,weight);doc.setFontSize(size);return doc.splitTextToSize(clean(value),w);}
  function box(x,y,w,h,accent=false){doc.setFillColor(...t.card);doc.setDrawColor(...(accent?t.accent:t.border));doc.setLineWidth(.25);doc.roundedRect(x,y,w,h,2,2,'FD');}
  function background(){doc.setFillColor(...t.bg);doc.rect(0,0,210,297,'F');doc.setFillColor(...t.card);doc.triangle(140,0,210,0,210,95,'F');}
  function select(c){doc.setPage(c.page);}
  function next(c){c.page++;if(c.page>doc.getNumberOfPages()){doc.addPage();background();}else select(c);c.y=top;}
  function ensure(c,h){select(c);if(c.y+h>bottom)next(c);}
  function heading(c,label,x=left,w=width){ensure(c,18);text(label.toUpperCase(),x,c.y+5,16,t.accent,'Display');doc.setDrawColor(...t.border);doc.setLineWidth(.25);doc.setFont('Display','normal');doc.setFontSize(16);const at=Math.min(doc.getTextWidth(clean(label.toUpperCase()))+4,w-6);doc.line(x+at,c.y+3,x+w,c.y+3);c.y+=9;}
  function paragraph(c,label,value,x=left,w=width,emphasis=false){
    if(!value?.trim())return;
    const size=emphasis?10:9,lh=emphasis?4.7:4.25,body=lines(value,w-8,size),whole=9+body.length*lh+8;
    if(whole<bottom-top&&whole>bottom-c.y)next(c);
    let at=0;
    while(at<body.length){ensure(c,25);heading(c,label+(at?' · CONT.':''),x,w);const count=Math.max(1,Math.floor((bottom-c.y-7)/lh)),part=body.slice(at,at+count),h=part.length*lh+6;box(x,c.y,w,h,emphasis);part.forEach((v,i)=>text(v,x+4,c.y+4.5+i*lh,size));c.y+=h+4;at+=part.length;if(at<body.length)next(c);}
  }
  function cells(c,items){
    const cw=(width-6)/3;
    for(let i=0;i<items.length;i+=3){const row=items.slice(i,i+3),wrapped=row.map(v=>lines(v.value,cw-7,8.4)),h=9+Math.max(...wrapped.map(v=>v.length))*4.1;ensure(c,h+4);row.forEach((v,j)=>{const x=left+j*(cw+3);box(x,c.y,cw,h);text(v.label.toUpperCase(),x+3.5,c.y+4.5,6.2,t.accent);wrapped[j].forEach((line,k)=>text(line,x+3.5,c.y+9+k*4.1,8.4));});c.y+=h+3;}
  }
  function map(c,value,x,w){
    const pitchW=w-8,pitchH=pitchW*2/3,map=normalizeHeatmap(value),colors=heatmapColors(type),scale=pitchW/420;
    ensure(c,26+pitchH);heading(c,'Mapa de presencia',x,w);text('ATAQUE HACIA LA DERECHA >',x,c.y+3,6,t.accent);const y=c.y+6,px=v=>x+4+v*scale,py=v=>y+v*scale;
    HEATMAP_ZONES.forEach(z=>{doc.setFillColor(...colors[map[z.index]]);doc.roundedRect(px(12+z.column*100),py(12+z.row*260/3),96*scale,(260/3-4)*scale,1,1,'F');});doc.setDrawColor(...t.muted);doc.setLineWidth(.2);doc.rect(px(10),py(10),400*scale,260*scale);doc.line(px(210),py(10),px(210),py(270));doc.circle(px(210),py(140),34*scale,'S');
    for(const [a,d] of [[10,1],[410,-1]]){doc.rect(px(a),py(63),66*scale*d,154*scale);doc.rect(px(a),py(105),26*scale*d,70*scale);}
    HEATMAP_ZONES.forEach(z=>text(map[z.index]||'-',px(60+z.column*100),py(55+z.row*260/3),8,map[z.index]===3?t.bg:t.text,'helvetica','bold',{align:'center'}));
    text('- Sin datos / 1 Baja / 2 Media / 3 Alta',x,y+pitchH+5,6,t.muted);text('Estimación visual individual, sin medición GPS.',x,y+pitchH+9,5.8,t.muted);c.y=y+pitchH+14;
  }
  background();
  text('OBSERVACION Y SELECCION DE TALENTO',left,cursor.y,7,t.accent,'helvetica','normal',{charSpace:1});cursor.y+=6;
  text('EL PARTIDO.',left,cursor.y+12,38,t.text,'Display');cursor.y+=15;doc.setDrawColor(...t.accent);doc.setLineWidth(.22);text('TALENTO EN FOCO.',left,cursor.y+12,38,t.accent,'Display','normal',{renderingMode:'stroke'});cursor.y+=19;
  const match=lines(draft.data.match,width-10,15,'helvetica','bold'),h=14+match.length*6.2;box(left,cursor.y,width,h,true);text('PARTIDO OBSERVADO',left+5,cursor.y+5,6.6,t.accent);match.forEach((v,i)=>text(v,left+5,cursor.y+12+i*6.2,15,t.text,'helvetica','bold'));cursor.y+=h+5;
  cells(cursor,[{label:'Resultado',value:draft.data.result},{label:type==='united'?'Seleccionadas':'Seleccionados',value:draft.players.length},...['league','category','date','venue'].filter(k=>draft.data[k]).map(k=>({label:{league:'Liga',category:'Categoría',date:'Fecha',venue:'Campo / localidad'}[k],value:draft.data[k]}))]);cursor.y+=3;
  paragraph(cursor,draft.source==='notes'?'Notas del partido · Borrador literal':'Lectura global del partido',report.general,left,width,true);
  heading(cursor,type==='united'?'Seleccionadas del partido':'Seleccionados del partido');
  function tableHeader(){text('N.º',left+3,cursor.y+4,6.3,t.accent);text('NOMBRE / IDENTIFICACION',left+15,cursor.y+4,6.3,t.accent);text('EQUIPO',left+94,cursor.y+4,6.3,t.accent);text('DORSAL',left+151,cursor.y+4,6.3,t.accent);text('PAG.',left+177,cursor.y+4,6.3,t.accent);cursor.y+=8;}
  ensure(cursor,24);tableHeader();
  draft.players.forEach((p,i)=>{const name=lines(p.data.name || `Dorsal ${p.data.number}`,72,8.5,'helvetica','bold'),team=lines(p.data.team,52,8.2),h=5+Math.max(name.length,team.length)*4.1;if(cursor.y+h>bottom){next(cursor);heading(cursor,type==='united'?'Seleccionadas · Continuación':'Seleccionados · Continuación');tableHeader();}box(left,cursor.y,width,h);text(String(i+1).padStart(2,'0'),left+3,cursor.y+5,11,t.accent,'Display');name.forEach((v,k)=>text(v,left+15,cursor.y+5+k*4.1,8.5,t.text,'helvetica','bold'));team.forEach((v,k)=>text(v,left+94,cursor.y+5+k*4.1,8.2));text(p.data.number || '-',left+155,cursor.y+5,8,t.muted,'helvetica','normal',{align:'center'});links.push({id:p.id,page:cursor.page,y:cursor.y,h});cursor.y+=h+2;});
  if(draft.players.length && cursor.y+8<bottom)text('Perfiles en las páginas siguientes. Los datos no indicados no equivalen a cero.',left,cursor.y+5,7,t.muted);
  draft.players.forEach((p,index)=>{
    next(cursor);profilePages.set(p.id,cursor.page);const profile=report.players.find(r=>r.id===p.id);
    text(`${type==='united'?'SELECCIONADA':'SELECCIONADO'} ${String(index+1).padStart(2,'0')} / ${String(draft.players.length).padStart(2,'0')}`,left,cursor.y,7,t.accent,'helvetica','normal',{charSpace:.8});cursor.y+=7;
    const name=lines((p.data.name || `Dorsal ${p.data.number}`).toUpperCase(),width,31,'Display');name.forEach(v=>{ensure(cursor,14);text(v,left,cursor.y+10,31,t.text,'Display');cursor.y+=13;});cursor.y+=4;
    const items=[{label:'Equipo',value:p.data.team},...(p.data.number?[{label:'Dorsal',value:p.data.number}]:[]),...playerFields(type).filter(f=>!['name','number','team'].includes(f.key)&&p.data[f.key]!==''&&p.data[f.key]!==undefined).map(f=>({label:f.label,value:p.data[f.key]}))];
    cells(cursor,items);cursor.y+=3;
    paragraph(cursor,'Lectura individual',profile.general,left,width,true);
    const sections=SECTIONS.filter(s=>!['general','conclusion'].includes(s.key)&&profile[s.key].trim()),cw=(width-8)/2,includeMap=hasHeatmap(p.heatmap);
    if(sections.length||includeMap){const heights=sections.map(s=>17+lines(profile[s.key],cw-8,9).length*4.25);let split=Math.ceil(sections.length/2),best=Infinity;
      for(let i=0;i<=sections.length;i++){const height=Math.max(heights.slice(0,i).reduce((a,b)=>a+b,0),heights.slice(i).reduce((a,b)=>a+b,0)+(includeMap?26+(cw-8)*2/3:0));if(height<best){best=height;split=i;}}
      const end={...cursor};[sections.slice(0,split),sections.slice(split)].forEach((group,col)=>{const c={...cursor},x=left+col*(cw+8);if(includeMap&&col===1)map(c,p.heatmap,x,cw);group.forEach(s=>paragraph(c,s.label,profile[s.key],x,cw));if(c.page>end.page||(c.page===end.page&&c.y>end.y))Object.assign(end,c);});Object.assign(cursor,end);select(cursor);
    }
    paragraph(cursor,'Conclusión individual',profile.conclusion,left,width,true);
    if(!SECTIONS.some(s=>profile[s.key].trim()))paragraph(cursor,'Observación pendiente','No hay observaciones individuales atribuibles en este borrador. Esta ausencia no constituye una valoración negativa.',left,width);
  });
  if(report.conclusion.trim()){cursor.y+=8;paragraph(cursor,'Conclusión global del ojeador',report.conclusion,left,width,true);}
  links.forEach(link=>{doc.setPage(link.page);text(profilePages.get(link.id),left+179,link.y+5,8,t.accent,'helvetica','bold',{align:'center'});doc.link(left,link.y,width,link.h,{pageNumber:profilePages.get(link.id)});});
  const count=doc.getNumberOfPages();
  for(let page=1;page<=count;page++){doc.setPage(page);doc.setFillColor(255,255,255);doc.roundedRect(left,9,13,15,2,2,'F');drawBrandLogo(doc,type,left+2,11,9,11);text(type==='united'?'UNITED':'HUNDRA',31,16,13,t.text,'helvetica','bold');text(type==='united'?'SPORTS AGENCY':'SPORTS',31,22,7.3,t.muted);box(130,11,67,9,true);text('CAPTACION · INFORME GLOBAL',163.5,17,6.5,t.accent,'helvetica','normal',{align:'center',charSpace:.2});if(page>1){const label=lines(draft.data.match,180,7)[0];text(label,left,31,7,t.muted);}doc.setDrawColor(...t.border);doc.setLineWidth(.25);doc.line(left,282,197,282);text(type==='united'?'UNITED SPORTS AGENCY':'HUNDRA SPORTS',left,287,8,t.text,'helvetica','bold');text('OBSERVACION DE UN PARTIDO · USO AUTORIZADO',left,291,5.8,t.muted);text(`${page} / ${count}`,197,288,8,t.accent,'helvetica','normal',{align:'right'});}
  return doc;
}
