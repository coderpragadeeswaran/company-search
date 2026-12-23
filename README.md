# Company search

A search page for a list of 600 made-up companies. It finds the right company even when the name is misspelt, old or only half remembered.

Live page: https://coderpragadeeswaran.github.io/company-search/

Built with plain HTML, CSS and JavaScript. There is no library and no build step.

## What it does

- Finds a company by name, old name or company number
- Handles spelling mistakes (`quillon argo`), any word order (`logistics manthan`) and missing spaces (`manthanlogistics`)
- Takes a state or year with the name (`manthan logistics rajasthan`)
- Tells companies with the same name apart by state, start date or company number
- Shows a timeline when 3 or more companies share a name. Dots use the status colour, and a click goes to that company
- Filters by state and status, with a count for each option
- Says what to try next when nothing is found

## Searches to try

| Search | What it shows |
|---|---|
| `mantan logistiks` | All 7 Manthan Logistics companies |
| `harbourly electricals` | 4 companies with this name now, 3 that used it before |
| `everline agro` | 2 companies from the same state and year |
| `manthan logistics mumbai` | Results without "mumbai", and a note saying so |
| `tata steels` | Nothing found, with tips |

## Run it on your computer

The page loads a CSV file, so it needs a local server. Opening `index.html` directly will not work.

```
python -m http.server 8000
```

Then open http://localhost:8000. The checks are at http://localhost:8000/test.html.

## Files

| File | What it does |
|---|---|
| `data.js` | Loads `companies.csv` |
| `search.js` | All the search logic, in 5 numbered parts |
| `app.js` | Filters, cards, timeline and messages |
| `style.css` | The design |
| `test.html` | 26 checks for the search |

## How the search works

1. Clean the text. Capitals, symbols, "Pvt Ltd", "India" and "M/s" don't affect which companies match.
2. Compare each typed word with the words in the CSV: exact match first, then the start of a word, then spelling mistakes.
3. Count spelling mistakes with Damerau-Levenshtein distance. Adding, removing, replacing or swapping a letter is one mistake. Words of 3 to 5 letters allow 1 mistake, longer words allow 2.
4. Show companies that have the name now first, then companies that used it before.

## Limits

- Two mistakes in the same word can be missed.
- It checks every company on each key press. That is fine for 600, but a real list of lakhs of companies would need a search server.

The font is Hanken Grotesk, under the SIL Open Font License (`font-license.txt`).
