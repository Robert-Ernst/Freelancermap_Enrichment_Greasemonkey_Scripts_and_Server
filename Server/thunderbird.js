async function findLatestHistoryDb() {
  const home = Deno.env.get("HOME") || Deno.env.get("USERPROFILE");
  const appData = Deno.env.get("APPDATA");

  const searchPaths = [];
  if (Deno.build.os === "linux") {
    searchPaths.push(`${home}/.thunderbird`);
  } else if (Deno.build.os === "darwin") {
    searchPaths.push(`${home}/Library/Thunderbird/Profiles`);
    searchPaths.push(`${home}/Library/Application Support/Thunderbird/Profiles`);
  } else if (Deno.build.os === "windows") {
    if (appData) searchPaths.push(`${appData}\\Thunderbird\\Profiles`);
  }

  let latestFile = null;
  let latestMtime = 0;

  for (const basePath of searchPaths) {
    try {
      for await (const entry of Deno.readDir(basePath)) {
        if (entry.isDirectory) {
          const potentialDb = `${basePath}/${entry.name}/history.sqlite`.replace(/\\/g, "/");
          try {
            const stat = await Deno.stat(potentialDb);
            const mtime = stat.mtime?.getTime() || 0;
            if (stat.isFile && mtime > latestMtime) {
              latestMtime = mtime;
              latestFile = potentialDb;
            }
          } catch (_) { /* ignore missing files */ }
        }
      }
    } catch (_) { /* ignore missing base paths */ }
  }

  return latestFile;
}

const sourceDbPath = await findLatestHistoryDb();
if (!sourceDbPath) {
  throw new Error("Could not locate any Thunderbird history.sqlite database.");
}
console.log(`Using latest database: ${sourceDbPath}`);

// Copy the database to a temporary folder to avoid locking issues with the live Thunderbird process
const tempDir = await Deno.makeTempDir();
const dbPath = `${tempDir}/history.sqlite`;
await Deno.copyFile(sourceDbPath, dbPath);

export async function lookupContact(inputName) {

  const normalizedInput = inputName.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = normalizedInput.split(" ");
  const swappedInput = parts.length > 1 ? `${parts[1]} ${parts[0]}` : normalizedInput;

  // Search for the card by DisplayName OR PrimaryEmail
  const sqlQuery = `
    SELECT json_group_array(json_object('card', card, 'name', name, 'value', value))
    FROM properties
    WHERE card IN (
      SELECT card FROM properties 
      WHERE (name = 'DisplayName' OR name = 'PrimaryEmail')
      AND (
        REPLACE(REPLACE(value, ',', ' '), '  ', ' ') LIKE '%${normalizedInput}%'
        OR 
        REPLACE(REPLACE(value, ',', ' '), '  ', ' ') LIKE '%${swappedInput}%'
        OR
        REPLACE(REPLACE(REPLACE(value, '.', ' '), ',', ' '), '  ', ' ') LIKE '%${normalizedInput}%'
        OR
        REPLACE(REPLACE(REPLACE(value, '.', ' '), ',', ' '), '  ', ' ') LIKE '%${swappedInput}%'
      )
    );
  `;

  const command = new Deno.Command("sqlite3", {
    args: [dbPath, sqlQuery],
    stdout: "piped",
    stderr: "piped",
  });

  const { code, stdout, stderr } = await command.output();

 if (code === 0) {
    const rawOutput = new TextDecoder().decode(stdout).trim();
    if (!rawOutput || rawOutput === "[]") {
      console.log("");
      return null;
    }

    const eavArray = JSON.parse(rawOutput);
    if (eavArray.length === 0) return null;

    // Group by card and pick the first one
    const cards = {};
    for (const item of eavArray) {
      if (!cards[item.card]) cards[item.card] = {};
      cards[item.card][item.name] = item.value;
    }

    // Return the first card's properties
    const firstCardId = Object.keys(cards)[0];
    return cards[firstCardId];
  } else {
    const error = new TextDecoder().decode(stderr);
    console.error(`Error: ${error}`);
    return null;
  }
}

export async function lookupEmailsByDomain(domainName) {
  const sqlQuery = `
    SELECT json_group_array(value)
    FROM properties
    WHERE name = 'PrimaryEmail' AND value LIKE '%@${domainName}';
  `;

  const command = new Deno.Command("sqlite3", {
    args: [dbPath, sqlQuery],
    stdout: "piped",
    stderr: "piped",
  });

  const { code, stdout, stderr } = await command.output();

  if (code === 0) {
    const rawOutput = new TextDecoder().decode(stdout).trim();
    const emails = JSON.parse(rawOutput || "[]");
    console.log(`--- Emails for domain: ${domainName} ---`);
    console.log(JSON.stringify(emails, null, 2));
    return emails;
  } else {
    const error = new TextDecoder().decode(stderr);
    console.error(`Error: ${error}`);
    return [];
  }
}


export async function findCompanyDomain(companyName) {

  // Trim and remove typical German company suffixes to isolate the core name
  let cleanedName = companyName.trim();
  const suffixRegex = /[\s,]+(gmbh|ag|kg|ug|se|e\.v\.|e\.g\.|ohg|& co\.|haftungsbeschränkt).*/gi;
  cleanedName = cleanedName.replace(suffixRegex, "").trim();

  if (!cleanedName) return [];

  const sqlQuery = `
    WITH email_domains AS (
      SELECT SUBSTR(value, INSTR(value, '@') + 1) AS domain
      FROM properties
      WHERE name = 'PrimaryEmail'
    )
    SELECT json_group_array(DISTINCT domain)
    FROM email_domains
    WHERE domain LIKE '%${cleanedName}%';
  `;

  const command = new Deno.Command("sqlite3", {
    args: [dbPath, sqlQuery],
    stdout: "piped",
    stderr: "piped",
  });

  const { code, stdout, stderr } = await command.output();

  if (code === 0) {
    const rawOutput = new TextDecoder().decode(stdout).trim();
    const domains = JSON.parse(rawOutput || "[]");
    console.log(`--- Potential domains for company: ${companyName} (cleaned: ${cleanedName}) ---`);
    console.log(JSON.stringify(domains, null, 2));
    return domains;
  } else {
    const error = new TextDecoder().decode(stderr);
    console.error(`Error: ${error}`);
    return [];
  }
}


export async function findEmailsByDomain(domainName) {
  const sqlQuery = `
    SELECT 
        json_group_array(
            json_object(
                'name', DisplayName,
                'email', PrimaryEmail
            )
        )
    FROM (
        SELECT 
            MAX(CASE WHEN name = 'PrimaryEmail' THEN value ELSE '' END) AS PrimaryEmail,
            MAX(CASE WHEN name = 'DisplayName' THEN value ELSE '' END) AS DisplayName
        FROM properties 
        GROUP BY card
    )
    WHERE PrimaryEmail LIKE '%@${domainName}';
  `;

  const command = new Deno.Command("sqlite3", {
    args: [dbPath, sqlQuery],
    stdout: "piped",
    stderr: "piped",
  });

  const { code, stdout, stderr } = await command.output();

  if (code === 0) {
    const rawOutput = new TextDecoder().decode(stdout).trim();
    const results = JSON.parse(rawOutput || "[]");
    console.log(`--- Contacts found for domain: ${domainName} ---`);
    console.log(JSON.stringify(results, null, 2));
    return results;
  } else {
    const error = new TextDecoder().decode(stderr);
    console.error(`Error: ${error}`);
    return [];
  }
}
