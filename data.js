// data.js
// Step 1: load companies.csv and turn it into a list of company objects.

const COLUMNS = ['company_number', 'name', 'old_name', 'state', 'incorporated', 'status', 'paid_up_capital_inr'];

async function loadCompanies() {
  const response = await fetch('companies.csv');
  if (!response.ok) throw new Error(`companies.csv could not be loaded (error ${response.status})`);
  return readCsv(await response.text());
}

// Each line becomes { company_number: "...", name: "...", old_name: "...", ... }
// This CSV has no quotes and no commas inside values, so splitting on commas is safe.
function readCsv(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  if (header !== COLUMNS.join(',')) throw new Error('companies.csv does not have the expected columns');

  const companies = [];
  for (const line of lines) {
    const values = line.split(',');
    if (values.length !== COLUMNS.length) {
      console.warn('Skipped a broken row:', line);
      continue;
    }
    const company = {};
    COLUMNS.forEach((column, i) => { company[column] = values[i].trim(); });
    companies.push(company);
  }
  return companies;
}
