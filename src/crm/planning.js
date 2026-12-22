export const parseTime=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value)?Number(value.slice(0,2))*60+Number(value.slice(3)):null;
export function sixHourEnd(start){const minutes=parseTime(start);return minutes!==null&&minutes+360<1440?`${String(Math.floor((minutes+360)/60)).padStart(2,'0')}:${String((minutes+360)%60).padStart(2,'0')}`:null;}
export function selectedMunicipalities(filters){return [...new Set([...(Array.isArray(filters.municipalities)?filters.municipalities:[]),...(filters.municipality?[filters.municipality]:[])].filter(x=>typeof x==='string'&&x))];}
export function selectedYears(value){return [...new Set(String(value??'').split(/[\s,;]+/).filter(v=>/^(19|20)\d{2}$/.test(v)))].sort();}
export function teamYearCount(rosters,match,side,years){
  const row=rosters.find(r=>r.season===match.season&&r.teamId===String(match[`${side}_id`]));
  if(!row)return null;
  return{...row,count:years.reduce((n,y)=>n+(row.counts[y]||0),0)};
}
const polygons=g=>g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
export function mapProjection(geo){
  const coordinate=p=>[p[0]*Math.cos(40.4*Math.PI/180),-p[1]],points=geo.features.flatMap(f=>polygons(f.geometry).flat(2)).map(coordinate);
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),minX=Math.min(...xs),minY=Math.min(...ys),scale=Math.min(580/(Math.max(...xs)-minX),500/(Math.max(...ys)-minY));
  return p=>{const [x,y]=coordinate(p);return[(x-minX)*scale+20,(y-minY)*scale+20];};
}
const inRing=(p,ring)=>{let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;};
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const intersects=(a,b,c,d)=>Math.max(a[0],b[0])>=Math.min(c[0],d[0])&&Math.max(c[0],d[0])>=Math.min(a[0],b[0])&&Math.max(a[1],b[1])>=Math.min(c[1],d[1])&&Math.max(c[1],d[1])>=Math.min(a[1],b[1])&&cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0;
export function municipalitiesInRect(geo,first,last){
  const project=mapProjection(geo),x1=Math.min(first[0],last[0]),x2=Math.max(first[0],last[0]),y1=Math.min(first[1],last[1]),y2=Math.max(first[1],last[1]),corners=[[x1,y1],[x2,y1],[x2,y2],[x1,y2]],inside=p=>p[0]>=x1&&p[0]<=x2&&p[1]>=y1&&p[1]<=y2;
  return geo.features.filter(f=>f.properties.selectable!==false&&polygons(f.geometry).some(poly=>{
    const rings=poly.map(r=>r.map(project));
    return rings[0].some(inside)||corners.some(p=>inRing(p,rings[0])&&!rings.slice(1).some(h=>inRing(p,h)))||rings.some(r=>r.some((a,i)=>corners.some((c,j)=>intersects(a,r[(i+1)%r.length],c,corners[(j+1)%4]))));
  })).map(f=>f.properties.NAMEUNIT);
}
export function matchesYearFilter(match,filters,rosters){
  const years=selectedYears(filters.birthYears),minimum=Number(filters.minYearPlayers);
  if(!years.length||!Number.isInteger(minimum)||minimum<1)return true;
  if(match.brand!=='united')return false;
  const sides=['home','away'].filter(side=>!match.target_teams||match.target_teams.includes(match[side]));
  const rows=sides.map(side=>teamYearCount(rosters,match,side,years));
  return rows.some(r=>r&&r.count>=minimum)||(filters.includeUnchecked!==false&&rows.some(r=>!r||r.unknown>0));
}
