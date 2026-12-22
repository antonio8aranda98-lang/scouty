export function payPlan(employmentType='per_match') {
  const contracted=employmentType==='contracted';
  return {employmentType:contracted?'contracted':'per_match',label:contracted?'Contratado':'Por partido',maximum:contracted?null:12,matchCents:contracted?0:2500,bonusRates:contracted?{scouting:5000,united:10000}:{scouting:10000,united:15000}};
}
