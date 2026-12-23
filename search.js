// search.js
// Only the search logic. Nothing in this file touches the page.
// Order to read it: 1 clean words, 2 count spelling mistakes,
// 3 understand what was typed, 4 match companies, 5 the "how is it different" line.


// ---------- 1. Clean words ----------

// Many names have these words, so they don't help to find a company.
// Short forms point to the full word: "Pvt" and "(P)" both mean "private".
const EXTRA_WORDS = {
  private: 'private', pvt: 'private', p: 'private',
  limited: 'limited', ltd: 'limited',
  india: 'india',
};

// "Manthan Logistics (India) Pvt. Ltd." -> ["manthan", "logistics", "india", "pvt", "ltd"]
// "M/s Manthan Logistics": people write M/s before a company name. It is not part of the name.
function getWords(text) {
  const name = text.toLowerCase().replace(/^\s*(m\/s|m\.s|ms|messrs)\b/, '');
  return name.replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
}

// The words that really name the company -> ["manthan", "logistics"]
function getMainWords(text) {
  return getWords(text).filter((word) => !(word in EXTRA_WORDS));
}

// Runs once after the CSV loads. Prepares everything the search needs.
function prepareCompanies(companies) {
  const knownWords = new Set(); // every main word in the CSV
  const firstWords = new Set(); // "manthan", "quillon"... the word a name starts with
  const families = {};          // "manthan logistics" -> all companies with that main name
  const stateNames = { newdelhi: 'Delhi', bengal: 'West Bengal' }; // plus every state in the CSV
  const stateCodes = {};        // "rj" -> "Rajasthan", taken from the company number

  for (const company of companies) {
    company.mainWords = getMainWords(company.name);
    company.oldMainWords = getMainWords(company.old_name);
    company.family = company.mainWords.join(' ');
    firstWords.add(company.mainWords[0]);

    for (const word of [...company.mainWords, ...company.oldMainWords]) knownWords.add(word);
    if (!families[company.family]) families[company.family] = [];
    families[company.family].push(company);

    stateNames[getWords(company.state).join('')] = company.state;
    stateCodes[company.company_number.slice(6, 8).toLowerCase()] = company.state;
  }

  for (const company of companies) {
    company.difference = describeDifference(company, families[company.family]);
  }

  return { companies, knownWords: [...knownWords], firstWords, stateNames, stateCodes };
}


// ---------- 2. Count spelling mistakes ----------

// Counts the changes needed to turn the typed word into the real word.
// One change = add a letter, remove a letter, replace a letter,
// or swap two neighbouring letters (argo -> agro).
// This method is called Damerau-Levenshtein distance.
function countChanges(typed, word) {
  const table = [];

  for (let i = 0; i <= typed.length; i++) {
    table[i] = [i];
    for (let j = 1; j <= word.length; j++) {
      if (i === 0) {
        table[i][j] = j;
        continue;
      }
      const sameLetter = typed[i - 1] === word[j - 1];
      table[i][j] = Math.min(
        table[i - 1][j] + 1,                       // extra letter typed
        table[i][j - 1] + 1,                       // letter missed
        table[i - 1][j - 1] + (sameLetter ? 0 : 1) // wrong letter
      );
      const swapped = i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1];
      if (swapped) table[i][j] = Math.min(table[i][j], table[i - 2][j - 2] + 1);
    }
  }

  const lastRow = table[typed.length];
  // For 7+ letters, also accept a match with only the start of the word,
  // so "parvathi" finds "parvatiya". The last row already has those counts.
  // Shorter words must match the whole word, or "tata" would find "tarangini".
  return typed.length >= 7 ? Math.min(...lastRow) : lastRow[word.length];
}

// Short words allow fewer mistakes, or they would match everything.
function allowedChanges(typed) {
  if (typed.length <= 2) return 0;
  if (typed.length <= 5) return 1;
  return 2;
}


// ---------- 3. Understand what was typed ----------

// Finds the real words a typed word could mean. Lower cost = better match.
// Exact = 0, start of the word = 1, one mistake = 2, two mistakes = 3.
function findKnownWords(typed, knownWords) {
  if (knownWords.includes(typed)) return [{ word: typed, cost: 0 }];

  const starts = knownWords.filter((word) => word.startsWith(typed));
  if (starts.length > 0) return starts.map((word) => ({ word, cost: 1 }));

  const close = knownWords
    .map((word) => ({ word, cost: 1 + countChanges(typed, word) }))
    .filter((match) => match.cost <= 1 + allowedChanges(typed));
  const best = Math.min(...close.map((match) => match.cost));
  return close.filter((match) => match.cost === best);
}

// "blue peak" -> "bluepeak". Joins two words when together they make a real word.
function joinSplitWords(words, knownWords) {
  const result = [];
  for (let i = 0; i < words.length; i++) {
    const first = words[i];
    const second = words[i + 1];
    if (second && canJoin(first, second, knownWords)) {
      result.push(first + second);
      i++; // the second word is used up
    } else {
      result.push(first);
    }
  }
  return result;
}

function canJoin(first, second, knownWords) {
  const isRealWord = (word) => knownWords.includes(word) || word in EXTRA_WORDS;
  if (isRealWord(first) || isRealWord(second)) return false;

  const joined = findKnownWords(first + second, knownWords);
  if (joined.length === 0) return false;
  if (joined[0].cost <= 1) return true; // no spelling mistake after joining

  // With a mistake, join only if one of the two means nothing alone.
  return [first, second].some((word) => findKnownWords(word, knownWords).length === 0);
}

// "manthanlogistics" -> "manthan", "logistics". Only for a word that means nothing as it is.
function splitJoinedWords(words, knownWords) {
  return words.flatMap((word) => {
    if (word.length > 45) return [word]; // too long: the longest full name has 40 letters
    const hasMeaning = findKnownWords(word, knownWords).length > 0 || findExtraWord(word, true, knownWords);
    if (hasMeaning) return [word];
    const best = findBestCut(word, knownWords);
    return best ? best.words : [word];
  });
}

// Tries every place to cut the word in two. Both parts must mean something.
// The best cut is the one with the fewest spelling mistakes.
function findBestCut(word, knownWords) {
  let best = null;
  for (let cut = 4; cut <= word.length - 2; cut++) { // the shortest real word has 4 letters
    const first = word.slice(0, cut);
    const rest = word.slice(cut);

    const firstPart = readPart(first, knownWords);
    if (!firstPart) continue;
    const restPart = readPart(rest, knownWords) || findBestCut(rest, knownWords); // "logisticsindia" needs one more cut
    if (!restPart) continue;

    const cost = firstPart.cost + restPart.cost;
    if (!best || cost < best.cost) best = { words: [first, ...restPart.words], cost };
  }
  return best;
}

// Does this part mean something? It can be a name word or an extra word like "private".
function readPart(part, knownWords) {
  if (part in EXTRA_WORDS) return { words: [part], cost: 0 };
  const matches = findKnownWords(part, knownWords);
  if (matches.length > 0) return { words: [part], cost: matches[0].cost };
  return findExtraWord(part, true, knownWords) ? { words: [part], cost: 1 } : null;
}

// Is the typed word one of the extra words, even half typed or misspelt?
// Returns "india", "private", "limited" or null.
function findExtraWord(typed, isLastWord, knownWords) {
  if (typed in EXTRA_WORDS) return EXTRA_WORDS[typed];

  // "indra" is the start of a real word (indrayani), so it is not "india".
  // The last word may still be half typed ("manthan ind"), so that one can be both.
  const startsRealWord = knownWords.some((word) => word.startsWith(typed));
  if (startsRealWord && !isLastWord) return null;

  for (const extra of Object.keys(EXTRA_WORDS)) {
    if (extra.startsWith(typed)) return EXTRA_WORDS[extra];
    const misspelt = typed.length >= 4 && countChanges(typed, extra) <= allowedChanges(typed);
    if (misspelt && !startsRealWord) return EXTRA_WORDS[extra];
  }
  return null;
}

// Splits the typed text into words a company MUST have and words that only help ranking.
function readQuery(text, knownWords) {
  const words = splitJoinedWords(joinSplitWords(getWords(text), knownWords), knownWords);
  const must = [];
  const helpful = [];

  words.forEach((typed, position) => {
    const isLastWord = position === words.length - 1;
    const item = {
      matches: typed in EXTRA_WORDS ? [] : findKnownWords(typed, knownWords),
      extra: findExtraWord(typed, isLastWord, knownWords),
    };
    if (item.extra) helpful.push(item);
    else must.push(item);
  });

  // Only "in" was typed: treat it as the start of infra or indrayani.
  if (must.length === 0) {
    return { must: helpful.filter((item) => item.matches.length > 0), helpful: [] };
  }
  return { must, helpful };
}


// ---------- 4. Match companies ----------

// Checks one name. Every "must" word has to be somewhere in the name,
// so the order of the words does not matter.
// Returns null (no match) or a score where lower is better.
function scoreName(name, mainWords, query) {
  let cost = 0;
  for (const item of query.must) {
    const found = item.matches.filter((match) => mainWords.includes(match.word));
    if (found.length === 0) return null;
    cost += Math.min(...found.map((match) => match.cost));
  }

  const nameExtras = getWords(name).map((word) => EXTRA_WORDS[word]);
  const missing = query.helpful.filter((item) => {
    const hasExtra = nameExtras.includes(item.extra);
    const hasMainWord = item.matches.some((match) => mainWords.includes(match.word));
    return !hasExtra && !hasMainWord;
  }).length;

  return { cost, missing };
}

function searchByName(text, data) {
  const result = searchNames(text, data);
  return isEmpty(result) ? searchWithStateOrYear(text, data) : result;
}

const isEmpty = (result) => result.current.length + result.old.length === 0;

// "manthan logistics rajasthan 2006": finds "manthan logistics", then keeps only
// Rajasthan and 2006. Runs only when the full text found nothing.
function searchWithStateOrYear(text, data) {
  const nothing = { current: [], old: [] };
  const words = getWords(text);
  if (words.length > 12) return nothing; // too long to be a name

  // A year, or the start of one while it is being typed.
  const year = words.find((word) => /^\d{1,4}$/.test(word)) || '';
  const otherWords = words.filter((word) => word !== year);

  const narrow = (nameWords, states) => {
    const fits = (company) => getYear(company).startsWith(year) && (!states || states.includes(company.state));
    const found = searchNames(nameWords.join(' '), data);
    return { current: found.current.filter(fits), old: found.old.filter(fits) };
  };

  if (year) {
    const result = narrow(otherWords, null);
    if (!isEmpty(result)) return result;
  }

  // Try each word as the state, last word first. Two words first, for "tamil nadu".
  for (let end = otherWords.length; end > 0; end--) {
    for (const size of [2, 1]) {
      if (size > end) continue;
      const states = findStates(otherWords.slice(end - size, end), data);
      if (states.length === 0) continue;
      const nameWords = [...otherWords.slice(0, end - size), ...otherWords.slice(end)];
      const result = narrow(nameWords, states);
      if (!isEmpty(result)) return result;
    }
  }
  return nothing;
}

// ["rajsthan"] -> ["Rajasthan"], ["tamil", "nadu"] -> ["Tamil Nadu"], ["up"] -> ["Uttar Pradesh"]
function findStates(words, data) {
  if (words.some((word) => data.knownWords.includes(word) || word in EXTRA_WORDS)) return [];
  const typed = words.join('');
  if (words.length === 1 && typed in data.stateCodes) return [data.stateCodes[typed]];
  return findKnownWords(typed, Object.keys(data.stateNames)).map((match) => data.stateNames[match.word]);
}

function searchNames(text, data) {
  const query = readQuery(text, data.knownWords);
  if (query.must.length === 0) return { current: [], old: [] };

  const current = [];
  const old = [];
  for (const company of data.companies) {
    const score = scoreName(company.name, company.mainWords, query);
    if (score) {
      current.push({ company, ...score });
      continue; // already shown by its current name
    }
    const oldScore = company.old_name && scoreName(company.old_name, company.oldMainWords, query);
    if (oldScore) old.push({ company, ...oldScore });
  }

  return { current: sortCurrent(current), old: sortOld(old) };
}

// Keeps the same names together. The best group comes first.
// The page then shows each group from old to new.
function sortCurrent(results) {
  const groups = {};
  for (const result of results) {
    const key = result.company.family;
    if (!groups[key]) groups[key] = [];
    groups[key].push(result);
  }

  const lowest = (group, field) => Math.min(...group.map((result) => result[field]));
  const hasActive = (group) => group.some((result) => result.company.status === 'Active');

  const sortedGroups = Object.values(groups).sort((a, b) =>
    lowest(a, 'cost') - lowest(b, 'cost') ||
    lowest(a, 'missing') - lowest(b, 'missing') ||
    hasActive(b) - hasActive(a) ||
    a[0].company.family.localeCompare(b[0].company.family)
  );

  return sortedGroups.flat().map((result) => result.company);
}

function sortOld(results) {
  return results
    .sort((a, b) =>
      a.cost - b.cost ||
      a.missing - b.missing ||
      a.company.old_name.localeCompare(b.company.old_name) ||
      a.company.name.localeCompare(b.company.name)
    )
    .map((result) => result.company);
}

// No company name in the CSV has a digit, so a digit means a company number,
// unless a normal word was typed with it.
function looksLikeNumber(text) {
  const hasDigit = /\d/.test(text);
  const hasNormalWord = getWords(text).some((word) => /^[a-z]{4,}$/.test(word));
  return hasDigit && !hasNormalWord;
}

function searchByNumber(text, data) {
  const typed = getWords(text).join('').replace(/^cin/, '').toUpperCase();
  if (typed.length < 3) return { current: [], old: [] };

  // The full number, or any part of it.
  const exact = data.companies.filter((company) => company.company_number.includes(typed));
  if (exact.length > 0) return { current: exact, old: [] };

  // A long number with up to 2 mistakes. Keep only the closest.
  if (typed.length < 12) return { current: [], old: [] };
  const close = data.companies
    .map((company) => ({ company, changes: countChanges(typed, company.company_number) }))
    .filter((result) => result.changes <= 2);
  const best = Math.min(...close.map((result) => result.changes));
  return {
    current: close.filter((result) => result.changes === best).map((result) => result.company),
    old: [],
  };
}

// The one function the page calls.
function searchCompanies(text, data) {
  if (getWords(text).join('').length < 2) return { current: [], old: [] };
  return looksLikeNumber(text) ? searchByNumber(text, data) : searchByName(text, data);
}

// "manthan logistics mumbai": nothing matches all three words, so leave out as little
// as possible until something matches. Used only when searchCompanies finds nothing.
// Returns the results, the words that were used and the words that were left out.
function searchWithoutSomeWords(text, data) {
  const nothing = { current: [], old: [], used: [], leftOut: [] };
  const words = getWords(text);
  if (words.length < 2 || words.length > 8 || looksLikeNumber(text)) return nothing;

  const isNameWord = (word) => word in EXTRA_WORDS || findKnownWords(word, data.knownWords).length > 0;
  const tryWithout = (isLeftOut) => {
    const used = words.filter((word, i) => !isLeftOut(word, i));
    const result = searchCompanies(used.join(' '), data);
    if (isEmpty(result) || !hasFirstWord(used, data)) return null;
    return { ...result, used, leftOut: words.filter(isLeftOut) };
  };

  // 1. Leave out words that are not in any name: one word, then two together ("navi mumbai").
  for (const size of [1, 2]) {
    for (let start = words.length - size; start >= 0; start--) {
      const isInPiece = (word, i) => i >= start && i < start + size;
      if (words.filter(isInPiece).some(isNameWord)) continue;
      const result = tryWithout(isInPiece);
      if (result) return result;
    }
  }

  // 2. Leave out all of them.
  const result = tryWithout((word) => !isNameWord(word));
  if (result) return result;

  // 3. Real words, but no company has them together ("aarohan textiles"). Leave out one more, last first.
  for (let skip = words.length - 1; skip >= 0; skip--) {
    const shorter = tryWithout((word, i) => i === skip || !isNameWord(word));
    if (shorter) return shorter;
  }
  return nothing;
}

// "reliance steels" must not list every steels company,
// so one of the words has to be the start of a real name.
function hasFirstWord(words, data) {
  const query = readQuery(words.join(' '), data.knownWords);
  return query.must.some((item) => item.matches.some((match) => data.firstWords.has(match.word)));
}


// ---------- 5. How is it different? ----------

const getYear = (company) => company.incorporated.slice(0, 4);
const getNumberEnd = (company) => company.company_number.slice(-6);

// "2016-06-15" -> "15 Jun 2016"
function formatDate(date) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [year, month, day] = date.split('-').map(Number);
  return `${day} ${months[month - 1]} ${year}`;
}

// The line that tells a company apart from others with the same main name.
// "Manthan Logistics" and "Manthan Logistics India" are compared with each other too.
// The state and start date are always in this line, so a card shows them only once.
//   main:      the bold part
//   detail:    the rest of the line
//   hasTwins:  true if another company has the same main name
//   sameState: true if one of those is also in the same state (gets the purple box)
//   place:     only the state and start date
function describeDifference(company, family) {
  const { state } = company;
  const started = `started ${formatDate(company.incorporated)}`;
  const place = `${state}, ${started}`;
  if (family.length === 1) return { main: place, detail: '', hasTwins: false, place };

  const sameState = family.filter((other) => other !== company && other.state === state);
  if (sameState.length === 0) {
    const detail = `Started ${formatDate(company.incorporated)}`;
    return { main: `Only one in ${state}`, detail, hasTwins: true, place };
  }

  // Same state and same year: the company number tells them apart.
  const year = getYear(company);
  const sameYear = sameState.some((other) => getYear(other) === year);
  const main = place + (sameYear ? `, number ends ${getNumberEnd(company)}` : '');

  // "3 more in Rajasthan, started 1993, 2004 and 2014"
  const starts = sameState
    .map((other) => getYear(other) + (getYear(other) === year ? ` (number ends ${getNumberEnd(other)})` : ''))
    .sort();
  const last = starts.pop();
  const list = starts.length > 0 ? `${starts.join(', ')} and ${last}` : last;
  return { main, detail: `${sameState.length} more in ${state}, started ${list}`, hasTwins: true, sameState: true, place };
}
