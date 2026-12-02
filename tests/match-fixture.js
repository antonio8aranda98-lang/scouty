import { emptyMatchDraft, validateMatchReport } from '../src/match-model.js';
import { notesToReport } from '../src/model.js';
export function legacyMatchFixture(count=8) {
  const draft=emptyMatchDraft();
  draft.data={match:'Club Local vs. Club Visitante',result:'2-1',league:'Liga de prueba',category:'Juvenil',date:'02/12/2026'};
  draft.players=Array.from({length:count},(_,i)=>({id:`p${i+1}`,data:{name:`Talento ${i+1}`,number:String(7+i%4),team:i<4?'Club Local':'Club Visitante',...(i===0?{minutes:'90',goals:'0',rating:'7.5'}:{})},heatmap:Array.from({length:12},(_,z)=>i===0&&z===5?3:0)}));
  draft.notes={general:draft.players.map((p,i)=>`${p.data.team}, dorsal ${p.data.number}: ${i%2?'en el 42 protege de espaldas y descarga atrás, sin girarse.':'en el 18 elige bien el pase al apoyo, pero lo ejecuta corto.'}`).join('\n')};
  draft.report={general:'He observado comportamientos distintos en los dos equipos. La selección reúne perfiles de ambos conjuntos; las acciones se detallan por separado.',players:draft.players.map((p,i)=>({id:p.id,...notesToReport({general:i%2?'He valorado su protección de balón y continuidad de cara.':'He valorado la elección del pase, aunque su ejecución necesita precisión.',tactics:i%2?'Ha dado continuidad al juego con su descarga al apoyo.':'Ha identificado al compañero que ofrecía apoyo.',technique:i%2?'En el 42 protegió de espaldas y descargó atrás sin girarse.':'En el 18 dejó corto el pase tras una buena elección.',strengths:i%2?'Destacaría la protección del balón ante la oposición.':'Destacaría la elección del apoyo.',improvements:i%2?'':'Considero que debe ajustar la precisión del pase observado.',conclusion:i%2?'Destacaría su capacidad para dar continuidad de cara en la acción observada.':'Mi prioridad de seguimiento sería comprobar la ejecución de ese pase.'})})),conclusion:'La observación me permite distinguir las acciones de cada seleccionado. Mantendría el seguimiento de las dificultades de ejecución descritas, sin proyectar cualidades que no he observado.'};
  draft.stale=false;draft.source='ai';return draft;
}

export function matchFixture(count=8) {
  const draft=legacyMatchFixture(count);
  draft.report=validateMatchReport(draft.report,draft.players);
  return draft;
}
