// Calendar dates are evaluated at noon UTC to avoid DST shifting the day.
export const shiftDate=(date,days)=>new Date(Date.parse(`${date}T12:00:00Z`)+days*86400000).toISOString().slice(0,10);
export const mondayOf=date=>shiftDate(date,-((new Date(`${date}T12:00:00Z`).getUTCDay()+6)%7));
export function upcomingWeekends(today){const monday=mondayOf(today);return[0,7].map(offset=>({start:shiftDate(monday,offset),end:shiftDate(monday,offset+6),saturday:shiftDate(monday,offset+5),sunday:shiftDate(monday,offset+6)}));}
