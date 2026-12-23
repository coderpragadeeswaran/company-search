// app.js
// Connects the search box to the search and shows the results as cards.

const searchBox = document.querySelector('#search-box');
const stateFilter = document.querySelector('#state-filter');
const statusFilter = document.querySelector('#status-filter');
const clearButton = document.querySelector('#clear-filters');
const notice = document.querySelector('#notice');
const help = document.querySelector('#help');
const message = document.querySelector('#message');
const currentResults = document.querySelector('#current-results');
const oldResults = document.querySelector('#old-results');
const oldHeading = document.querySelector('#old-heading');

const MAX_LENGTH = 100; // the longest name in the CSV has under 50 characters

async function start() {
  try {
    const data = prepareCompanies(await loadCompanies());
    addOptions(stateFilter, 'All states', data.companies.map((company) => company.state));
    addOptions(statusFilter, 'All statuses', data.companies.map((company) => company.status));

    for (const control of [searchBox, stateFilter, statusFilter]) {
      control.disabled = false;
      control.addEventListener('input', () => showResults(data));
    }
    clearButton.addEventListener('click', () => {
      stateFilter.value = '';
      statusFilter.value = '';
      showResults(data);
      stateFilter.focus(); // the button is hidden now, so don't lose the keyboard position
    });

    searchBox.focus();
    showResults(data);
  } catch (error) {
    console.error(error);
    message.textContent = location.protocol === 'file:'
      ? 'Open this page through a local server, not by double-clicking the file.'
      : 'The company list could not be loaded. Please refresh the page.';
  }
}

// Fills a dropdown once: "All states" first, then every state in the CSV, A to Z.
function addOptions(select, allLabel, values) {
  select.add(new Option(allLabel, ''));
  for (const value of [...new Set(values)].sort()) select.add(new Option(value, value));
  for (const option of select.options) option.dataset.label = option.text; // the text without a count
}

// Runs after every change: search first, then filter, then show.
function showResults(data) {
  const text = searchBox.value.trim();
  const state = stateFilter.value;
  const status = statusFilter.value;
  const isFiltered = state !== '' || status !== '';

  // Nothing typed: the filters work on all companies.
  const found = text === '' ? { current: listAll(data), old: [], leftOut: [] } : findCompanies(text, data);
  const fitsState = (company) => state === '' || company.state === state;
  const fitsStatus = (company) => status === '' || company.status === status;

  // Each dropdown counts what the search and the OTHER dropdown allow,
  // so the number is exactly what you get by picking that option.
  const allFound = [...found.current, ...found.old];
  showCounts(stateFilter, allFound.filter(fitsStatus).map((company) => company.state));
  showCounts(statusFilter, allFound.filter(fitsState).map((company) => company.status));

  const fits = (company) => fitsState(company) && fitsStatus(company);
  const showNothing = text === '' && !isFiltered; // don't list all 600 on an empty page
  const current = showNothing ? [] : found.current.filter(fits);
  const old = showNothing ? [] : found.old.filter(fits);
  const total = current.length + old.length;

  notice.hidden = found.leftOut.length === 0;
  notice.textContent = notice.hidden ? '' : describeLeftOut(found);
  help.replaceChildren();

  if (showNothing) {
    message.textContent = `Search ${data.companies.length} companies. Small spelling mistakes are fine.`;
    help.append(makeExamples(data));
  }
  else if (total > 0) message.textContent = describeCount(current.length, old.length);
  else if (allFound.length > 0) message.textContent = describeHidden(allFound.length, found.used ? found.used.join(' ') : text);
  else {
    const { title, tips } = explainNothing(text, data);
    message.textContent = title;
    help.append(makeTips(tips));
  }
  help.hidden = help.children.length === 0;
  clearButton.hidden = !isFiltered;

  currentResults.replaceChildren(...makeGroups(current, data));
  oldResults.replaceChildren(...old.map((company) => makeCard(company, true)));
  oldResults.hidden = old.length === 0;
  oldHeading.hidden = old.length === 0;
}

// The normal search. If it finds nothing, search again without the words that don't fit.
function findCompanies(text, data) {
  if (text.length > MAX_LENGTH) return { current: [], old: [], leftOut: [] };
  const found = searchCompanies(text, data);
  if (found.current.length + found.old.length > 0) return { ...found, leftOut: [] };
  return searchWithoutSomeWords(text, data);
}

// "mumbai" was not matched. Showing results for "manthan logistics".
function describeLeftOut({ leftOut, used }) {
  const words = leftOut.map((word) => `"${word}"`).join(', ');
  return `${words} ${leftOut.length === 1 ? 'was' : 'were'} not matched. Showing results for "${used.join(' ')}".`;
}

// Nothing was found at all: say why, and what to try next.
function explainNothing(text, data) {
  const words = getWords(text);
  const joined = words.join('');
  const quoted = `"${text}"`;

  if (text.length > MAX_LENGTH) {
    return { title: `That is too long to search (${text.length} characters).`, tips: ['Type only the company name or the company number.'] };
  }
  if (words.length === 0 && /[a-z]/i.test(text)) { // only "M/s" was typed
    return { title: `Type the company name after ${quoted}.`, tips: [] };
  }
  if (words.length === 0) {
    return { title: `${quoted} has no English letters or numbers to search.`, tips: ['Type the company name in English letters, like manthan logistics.'] };
  }
  if (joined.length < 2) {
    return { title: 'Type at least 2 letters.', tips: [] };
  }
  if (words.every((word) => word in EXTRA_WORDS)) {
    return { title: `${quoted} is in too many company names.`, tips: ['Add the main name, like manthan or quillon.'] };
  }
  const state = data.stateNames[joined] || data.stateCodes[joined];
  if (state) {
    return { title: `${quoted} is a state, not a company name.`, tips: [`Choose ${state} in the State filter to see its companies.`, 'Or type a company name with it.'] };
  }
  if (looksLikeNumber(text)) {
    return {
      title: `No company number matches ${quoted}.`,
      tips: [`A full number has 21 letters and digits. You typed ${joined.length}.`, 'Try only the last 6 digits.', 'Or search by the company name.'],
    };
  }
  return {
    title: `Nothing found for ${quoted}.`,
    tips: [
      'Type only the first word of the name.',
      'Try another spelling, the way it sounds.',
      'Try the old name, if the company changed it.',
      'Use the company number, or its last 6 digits.',
    ],
  };
}

function makeTips(tips) {
  const box = make('div', 'tips');
  if (tips.length === 0) return box;
  const list = make('ul', '');
  list.append(...tips.map((tip) => make('li', '', tip)));
  box.append(make('p', 'tips-title', 'What to try next'), list);
  return box;
}

// Shown while the search box is empty. Clicking an example searches for it.
function makeExamples(data) {
  const examples = [
    ['By name', 'manthan logistics'],
    ['With a spelling mistake', 'quillon argo'],
    ['By old name', 'everline foods'],
    ['By company number', 'U16488TG1997PTC100685'],
  ];
  const list = make('ul', 'examples');
  for (const [label, text] of examples) {
    const button = make('button', 'example', text);
    button.type = 'button';
    button.addEventListener('click', () => {
      searchBox.value = text;
      showResults(data);
      searchBox.focus();
    });
    const item = make('li', '');
    item.append(make('span', '', label), button);
    list.append(item);
  }
  return list;
}

// Every company, in the same order the search uses.
function listAll(data) {
  return sortCurrent(data.companies.map((company) => ({ company, cost: 0, missing: 0 })));
}

// "Active" -> "Active (4)"
function showCounts(select, values) {
  for (const option of select.options) {
    const count = option.value === '' ? values.length : values.filter((value) => value === option.value).length;
    option.text = `${option.dataset.label} (${count})`;
  }
}

// The search found companies, but the filters hide all of them.
function describeHidden(count, text) {
  const companies = count === 1 ? '1 company matches' : `${count} companies match`;
  return `${companies} "${text}", but your filters are hiding ${count === 1 ? 'it' : 'them'}.`;
}

// Says how many are further down under "Used this name before".
function describeCount(current, old) {
  const total = current + old;
  if (old === 0) return total === 1 ? '1 company found' : `${total} companies found`;
  if (current === 0) return `${total} found, used this name before`;
  return `${total} found, ${current} ${current === 1 ? 'has' : 'have'} this name now, ${old} used it before`;
}

// Creates one HTML element. textContent is used for all text,
// so text from the CSV can never run as HTML.
function make(tag, className, text = '') {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

// Puts companies with the same main name together in one box.
function makeGroups(companies, data) {
  const groups = new Map();
  for (const company of companies) {
    if (!groups.has(company.family)) groups.set(company.family, []);
    groups.get(company.family).push(company);
  }
  return [...groups.values()].map((group) => makeGroup(group, data));
}

function makeGroup(group, data) {
  group.sort((a, b) => a.incorporated.localeCompare(b.incorporated)); // old to new, same as the timeline
  const box = make('section', 'panel');
  const sameNameTotal = data.companies.filter((company) => company.family === group[0].family).length;

  if (sameNameTotal > 1) {
    const count = group.length === sameNameTotal ? sameNameTotal : `${group.length} of the ${sameNameTotal}`;
    const title = make('div', 'group-title');
    title.append(make('p', '', `${count} companies with the same or almost the same name`));
    if (group.length > 1) title.append(make('p', 'group-summary', describeGroup(group)));
    box.append(title);
  }

  const cards = group.map((company) => makeCard(company, false));
  if (group.length >= 3) box.append(makeTimeline(group, cards));

  const list = make('ul', 'cards');
  list.append(...cards);
  box.append(list);
  return box;
}

// "4 active, 5 states, 1994 to 2018". The group is already sorted old to new.
function describeGroup(group) {
  const active = group.filter((company) => company.status === 'Active').length;
  const states = new Set(group.map((company) => company.state)).size;
  const first = getYear(group[0]);
  const last = getYear(group[group.length - 1]);

  let activeText = `${active} active`;
  if (active === 0) activeText = 'None active';
  if (active === group.length) activeText = 'All active';
  const stateText = states === 1 ? `all in ${group[0].state}` : `${states} states`;
  return `${activeText}, ${stateText}, ${first === last ? first : `${first} to ${last}`}`;
}

// "Strike Off" -> "strike-off", the class name that gives the status its colour
function getStatusClass(company) {
  return company.status.toLowerCase().replaceAll(' ', '-');
}

// One dot for each company, in the same order as the cards. Clicking a dot goes to that company's card.
function makeTimeline(group, cards) {
  const dots = group.map((company, i) => ({ company, card: cards[i], year: Number(getYear(company)) }));

  const timeline = make('div', 'timeline');
  const list = make('ol', '');
  dots.forEach((dot, i) => {
    const item = make('li', '');
    // The space after a dot grows with the years until the next company.
    const next = dots[i + 1];
    item.style.flexGrow = next ? next.year - dot.year : 0;
    const button = makeDot(dot, dots);
    if (button.firstChild.textContent.length > 4) item.className = 'with-month';
    item.append(button);
    lightTogether(button, dot.card);
    list.append(item);
  });
  timeline.append(make('p', '', 'Pick a year to see that company.'), list);
  return timeline;
}

// Mouse or keyboard on the dot lights up its card, and the other way round.
function lightTogether(dot, card) {
  const update = () => {
    const isOn = [dot, card].some((element) => element.matches(':hover, :focus-within'));
    dot.classList.toggle('lit', isOn);
    card.classList.toggle('lit', isOn);
  };
  for (const element of [dot, card]) {
    for (const event of ['mouseenter', 'mouseleave', 'focusin', 'focusout']) element.addEventListener(event, update);
  }
}

function makeDot({ company, card, year }, dots) {
  // Two dots with the same year and state need the month too: "May 1987".
  const sameLabel = dots.filter((dot) => dot.year === year && dot.company.state === company.state);
  const date = formatDate(company.incorporated); // "27 May 1987"
  const label = sameLabel.length > 1 ? date.slice(date.indexOf(' ') + 1) : String(year);

  const button = make('button', `dot dot-${getStatusClass(company)}`);
  button.title = company.status;
  button.type = 'button';
  button.setAttribute('aria-label', `${label}, ${company.state}, ${company.status}: go to ${company.name}`);
  button.append(
    make('strong', '', label),
    make('span', 'state-name', company.state),
    make('span', 'state-code', company.company_number.slice(6, 8)), // "RJ", for small screens
  );
  button.addEventListener('click', () => {
    const noMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    card.focus({ preventScroll: true }); // the card stays highlighted while it has focus
    card.scrollIntoView({ behavior: noMotion ? 'auto' : 'smooth', block: 'center' });
  });
  return button;
}

function makeCard(company, foundByOldName) {
  const card = make('li', 'card');
  card.tabIndex = -1; // lets a timeline dot move the focus here

  const about = make('div', 'about');
  about.append(make('h3', 'name', company.name));
  if (company.old_name) about.append(make('p', 'old-name', `Formerly ${company.old_name}`));

  // Found by an old name: "Only one in Kerala" would be about its name now,
  // not the name that was typed. So show just the state and date.
  const { difference } = company;
  about.append(foundByOldName ? make('p', 'place', difference.place) : makeDifference(difference));

  const facts = make('div', 'facts');
  facts.append(
    make('span', `status ${getStatusClass(company)}`, company.status),
    make('p', 'capital', `Paid-up capital ${formatRupees(company.paid_up_capital_inr)}`),
    makeNumber(company.company_number),
  );

  card.append(about, facts);
  return card;
}

// The main thing on the card. Purple box only when a company with the same name
// is in the same state. "Only one in Karnataka" is just bold.
function makeDifference({ main, detail, hasTwins, sameState }) {
  let style = 'place';
  if (hasTwins) style = 'only-one';
  if (sameState) style = 'difference';
  const line = make('p', style);
  line.append(make('strong', '', main));
  if (detail) line.append(' ', make('span', '', detail));
  return line;
}

function makeNumber(number) {
  const row = make('p', 'number');
  const button = make('button', 'copy', 'Copy');
  button.type = 'button';
  button.setAttribute('aria-label', `Copy company number ${number}`);
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(number);
      button.textContent = 'Copied';
    } catch {
      button.textContent = 'Not copied';
    }
    setTimeout(() => { button.textContent = 'Copy'; }, 2000);
  });
  row.append(make('span', '', number), button);
  return row;
}

// 42900000 -> "₹4.29 crore", 600000 -> "₹6 lakh"
function formatRupees(amount) {
  const rupees = Number(amount);
  const crore = 10000000;
  const lakh = 100000;
  return rupees >= crore ? `₹${+(rupees / crore).toFixed(2)} crore` : `₹${+(rupees / lakh).toFixed(2)} lakh`;
}

start();
