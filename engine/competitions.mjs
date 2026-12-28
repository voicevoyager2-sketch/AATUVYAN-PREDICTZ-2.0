// The 36 competitions from PART 2 of the master prompt, in the same order.
// They are matched by country + name against the live league list, so nothing
// depends on hard-coded IDs. women:true/false stops men's and women's mix-ups.
const c = (n, group, name, country, match, extra = {}) => ({ n, group, name, country, match, women: false, cup: false, ...extra });

export const COMPETITIONS = [
  c(1, 'European', 'UEFA Champions League', 'World', /^uefa champions league$/i, { cup: true }),
  c(2, 'European', 'UEFA Europa League', 'World', /^uefa europa league$/i, { cup: true, rounds: 'main' }),
  c(3, 'European', 'UEFA Conference League', 'World', /^uefa (europa )?conference league$/i, { cup: true }),
  c(4, 'European', 'UEFA Europa League Qualifying', 'World', /^uefa europa league( - qualif.*)?$/i, { cup: true, rounds: 'qualifying' }),
  c(5, 'European', "UEFA Women's Champions League", 'World', /^uefa.*champions league.*women|^uefa women'?s? champions league/i, { cup: true, women: true }),
  c(6, 'English', 'English Premier League', 'England', /^premier league$/i),
  c(7, 'English', 'English FA Cup', 'England', /^fa cup$/i, { cup: true }),
  c(8, 'English', 'English Carabao Cup', 'England', /^(league cup|efl cup|carabao cup)$/i, { cup: true }),
  c(9, 'English', 'English League Championship', 'England', /^championship$/i),
  c(10, 'English', 'English League One', 'England', /^league one$/i),
  c(11, 'English', 'English EFL Trophy', 'England', /^efl trophy$/i, { cup: true }),
  c(12, 'English', "English Women's FA Cup", 'England', /fa.*(women.*cup|cup.*women)|women'?s fa cup/i, { cup: true, women: true }),
  c(13, 'Spanish', 'Spanish LALIGA', 'Spain', /^la ?liga$/i),
  c(14, 'Spanish', 'Spanish Copa del Rey', 'Spain', /^copa del rey$/i, { cup: true }),
  c(15, 'Spanish', 'Spanish Copa de la Reina', 'Spain', /copa de la reina/i, { cup: true, women: true }),
  c(16, 'German', 'German Bundesliga', 'Germany', /^bundesliga$/i),
  c(17, 'German', 'German 2. Bundesliga', 'Germany', /^2\. bundesliga$/i),
  c(18, 'German', 'German Cup', 'Germany', /^dfb[ -]pokal$/i, { cup: true }),
  c(19, 'Italian', 'Italian Serie A', 'Italy', /^serie a$/i),
  c(20, 'Italian', 'Coppa Italia', 'Italy', /^coppa italia$/i, { cup: true }),
  c(21, 'French', 'French Ligue 1', 'France', /^ligue 1$/i),
  c(22, 'French', 'French Ligue 2', 'France', /^ligue 2$/i),
  c(23, 'French', 'Coupe de France', 'France', /^coupe de france$/i, { cup: true }),
  c(24, 'Portuguese', 'Portuguese Primeira Liga', 'Portugal', /^primeira liga$|^liga portugal$/i),
  c(25, 'Portuguese', 'Taça de Portugal', 'Portugal', /^ta[cç]a de portugal$/i, { cup: true }),
  c(26, 'Dutch', 'Dutch Eredivisie', 'Netherlands', /^eredivisie$/i),
  c(27, 'Dutch', 'Dutch KNVB Beker', 'Netherlands', /^knvb beker$/i, { cup: true }),
  c(28, 'Dutch', 'Dutch Vrouwen Eredivisie', 'Netherlands', /eredivisie.*(women|vrouwen)|vrouwen.*eredivisie/i, { women: true }),
  c(29, 'Other', 'Belgian Pro League', 'Belgium', /^(jupiler )?pro league$/i),
  c(30, 'Other', 'Scottish Cup', 'Scotland', /^(fa|scottish) cup$/i, { cup: true }),
  c(31, 'Other', 'Scottish League Challenge Cup', 'Scotland', /challenge cup/i, { cup: true }),
  c(32, 'Other', 'Turkish Super Lig', /^turk|^türk/i, /^s[uü]per lig$/i),
  c(33, 'Other', 'Austrian Bundesliga', 'Austria', /^bundesliga$/i),
  c(34, 'Other', 'Norwegian Eliteserien', 'Norway', /^eliteserien$/i),
  c(35, 'Other', 'Cypriot First Division', 'Cyprus', /^1\. division$|^first division$|cyta championship/i),
  c(36, 'Other', 'Irish Premier Division', 'Ireland', /^premier division$/i),
];

const WOMEN = /women|vrouwen|femin|feminin|frauen|reina|\bwsl\b/i;

/** Match our 36 competitions to the provider's league list. */
export function resolveCompetitions(leagues) {
  return COMPETITIONS.map(comp => {
    const hits = leagues.filter(l => {
      const country = l.country?.name || '';
      const okCountry = comp.country instanceof RegExp ? comp.country.test(country) : country.replace(/^republic of ireland$/i, 'Ireland') === comp.country;
      return okCountry && comp.match.test(l.league.name) && WOMEN.test(l.league.name) === comp.women;
    });
    return { ...comp, leagueIds: hits.map(h => h.league.id), providerNames: hits.map(h => h.league.name) };
  });
}

export const isQualifyingRound = r => /qualif|preliminary/i.test(r || '') || /^play-?offs?$/i.test((r || '').trim());

export function fixturesFor(comp, fixtures) {
  return fixtures.filter(f => comp.leagueIds.includes(f.league.id)
    && (!comp.rounds || (comp.rounds === 'qualifying') === isQualifyingRound(f.league.round)));
}
