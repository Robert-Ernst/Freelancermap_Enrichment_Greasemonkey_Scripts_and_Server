import { callGeminiApi } from "./geminiApiClient.js";
import { 
    findCompanyDomain, 
    findEmailsByDomain, 
    lookupContact, 
    lookupEmailsByDomain, 
    listAllEntries 
} from "./thunderbird.js";

/**
 * Analyzes existing email patterns for a domain and guesses the email for a new display name.
 * @param {string} displayName The name of the person (e.g., "Max Mustermann")
 * @param {string} domainName The company domain (e.g., "company.com")
 * @returns {Promise<string[]>}
 */
export async function guessEmailPattern(displayName, domainName) {
    const existingContacts = await findEmailsByDomain(domainName);
    const contactsContext = existingContacts.map(c => `${c.name}: ${c.email}`).join('\n');

    const promptText = `
    Analyze the following name and email pairs from the domain "${domainName}":
    ${contactsContext || "No existing contacts found for this domain."}

    Based on the observed patterns (or common corporate standards if no pattern is found), 
    generate the most likely email addresses for "${displayName}" at the domain "${domainName}".
    Return the result as a JSON array of strings, sorted by probability in descending order.
  `.trim();

    try {
        return await callGeminiApi(promptText);
    } catch (error) {
        console.error("Error guessing email pattern:", error);
        return [];
    }
}

/**
 * Orchestrates the email finding logic by checking local history first.
 */
export async function getEmailResult(fullName, companyName) {
    const domains = await findCompanyDomain(companyName);

    if (domains && domains.length > 0) {
        console.log(`Found domain ${domains[0]} for ${companyName}. Guessing pattern...`);
        return await guessEmailPattern(fullName, domains[0]);
    }

    console.log(`No local history for ${companyName}. Falling back to generic search.`);
    const promptText = `Gib mir die Email von ${fullName} von der Firma ${companyName}. Gib mir das Ergebnis als JSON array aus mit sinkender wahrscheinlichkeit, leer falls keine ergebnisse vorhanden sind`;
    return await callGeminiApi(promptText);
}

/**
 * Helper to create a JSON response.
 */
export function createJsonResponse(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

/**
 * Helper to parse JSON body safely.
 */
async function parseRequestBody(req) {
    try {
        return await req.json();
    } catch (e) {
        return null;
    }
}

/**
 * Helper to apply an email pattern to a full name.
 * Server-side version of the logic previously in freelancermap.js.
 */
function applyPatternToServer(fullName, pattern) {
    if (!fullName || !pattern) return null;
    
    const parts = fullName.trim().split(/\s+/);
    const firstname = parts[0] ? parts[0].toLowerCase() : '';
    const lastname = parts.length > 1 ? parts[parts.length - 1].toLowerCase() : '';
    const f = firstname.charAt(0);
    const l = lastname.charAt(0);

    let email = pattern.toLowerCase();
    email = email.replace('firstname', firstname);
    email = email.replace('lastname', lastname);
    email = email.replace(/\bf\b/g, f); // replace standalone 'f'
    email = email.replace(/\bl\b/g, l); // replace standalone 'l'
    
    return email;
}

/**
 * Helper to extract a domain from a context string.
 * Server-side version of the logic previously in freelancermap.js.
 */
function extractDomainFromContext(context) {
    if (!context) return "";
    const lines = context.split('\n').map(l => l.trim()).filter(l => l !== "");
    
    for (const line of lines) {
        // 1. Check if it's an email address
        if (line.includes('@') && !line.includes('→')) {
            const parts = line.split('@');
            return parts[parts.length - 1].trim();
        }

        // 2. Clean common prefixes and brackets
        let potentialDomain = line.replace(/^(DB Domains: |Gemini Domains: |AI Found: |DB Contact: |Found: )/i, '').replace(/[\[\]"']/g, '').trim();
        
        // 3. If it's a single word with a dot, it's likely our domain
        if (potentialDomain.includes('.') && !potentialDomain.includes(' ') && !potentialDomain.includes('→')) {
            return potentialDomain;
        }
    }
    return "";
}

/**
 * Handler for identifying email patterns for a company using Gemini.
 * Returns patterns and derived emails if fullName is provided.
 */
export async function handleFindEmailFromCompanyPattern(req) {
    const body = await parseRequestBody(req);
    if (!body?.companyName) {
        return createJsonResponse({ error: 'Missing companyName' }, 400);
    }
    
    const examplesContext = body.examples && body.examples.length > 0 
        ? `Here are some known email examples for this company:\n${body.examples.join('\n')}\n`
        : '';

    const promptText = `
    Analyze the company "${body.companyName}".
    ${examplesContext}
    Identify the most likely corporate email pattern(s) used by this company.
    
    Return the result as a JSON array of strings representing the patterns.
    Use "firstname" and "lastname" as placeholders.
    
    Examples: 
    ["firstname.lastname@example.com", "f.lastname@example.com", "firstname@example.com"]
    
    If no pattern is found, return an empty array [].
    `.trim();

    try {
        const patterns = await callGeminiApi(promptText);
        
        if (body.fullName && Array.isArray(patterns)) {
            const results = patterns.map(pattern => {
                const derivedEmail = applyPatternToServer(body.fullName, pattern);
                return derivedEmail ? `${pattern} → ${derivedEmail}` : pattern;
            });
            return createJsonResponse(results);
        }
        
        return createJsonResponse(patterns);
    } catch (error) {
        console.error("Error finding email patterns:", error);
        return createJsonResponse([]);
    }
}

/**
 * Handler for getting example emails for a domain using Gemini.
 */
export async function handleGetEmailExamples(req) {
    const body = await parseRequestBody(req);
    let domainName = body?.domainName;
    
    if (!domainName && body?.context) {
        domainName = extractDomainFromContext(body.context);
        console.log(`Extracted domain from context: ${domainName}`);
    }

    if (!domainName) {
        return createJsonResponse({ error: 'Missing domainName or context' }, 400);
    }

    const promptText = `
    Find up to 20 example email addresses for the domain "${domainName}". 
    Focus specifically on HR, recruiters, or management if possible. 
    If you don't find specific ones, return any valid looking emails for that domain.
    
    Return the result as a JSON array of strings (the email addresses).
    If nothing is found, return an empty array [].
    `.trim();

    try {
        console.log(`Requesting email examples for domain: ${domainName}`);
        const result = await callGeminiApi(promptText);
        return createJsonResponse(result);
    } catch (error) {
        console.error("Error getting email examples with Gemini:", error.name, error.message);
        return createJsonResponse([]);
    }
}

/**
 * Handler for the FreelancerMap "Get Email" button.
 */
export async function handleFreelancerMapButton(req) {
    const body = await parseRequestBody(req);
    if (!body?.fullName || !body?.companyName) {
        return createJsonResponse({ error: 'Missing parameters' }, 400);
    }
    try {
        const result = await getEmailResult(body.fullName, body.companyName);
        return createJsonResponse(result);
    } catch (error) {
        return createJsonResponse({ error: 'Processing failed', details: error.message }, 500);
    }
}

/**
 * Handler for the FreelancerMap Debug button.
 */
export async function handleFreelancerMapDebug(req) {
    console.log('Debug request received for FreelancerMap');
    return handleFreelancerMapButton(req);
}

/**
 * Handler for looking up a specific contact in the DB.
 */
export async function handleLookupContact(req) {
    const body = await parseRequestBody(req);
    if (!body?.fullName) return createJsonResponse({ error: 'Missing fullName' }, 400);
    const result = await lookupContact(body.fullName);
    return createJsonResponse(result);
}

/**
 * Looks up the primary email domain for a company using the Gemini API.
 * @param {string} companyName The name of the company.
 * @returns {Promise<string>} The email domain as a string (e.g., "example.com"), or an empty string if not found.
 */
export async function lookupEmailDomainWithGemini(companyName) {
    const promptText = `What is the primary email domain for the company "${companyName}"? Return the result as a JSON array of strings, e.g. ["example.com"]. Return an empty array [] if not found.`;
    try {
        console.log(`Sending prompt to Gemini: ${promptText}`);
        const result = await callGeminiApi(promptText);
        if (Array.isArray(result) && result.length > 0) {
            return result[0].trim();
        }
        return "";
    } catch (error) {
        console.error("Error looking up email domain with Gemini:", error.name, error.message);
        return "";
    }
}

/**
 * Handler for finding domains associated with a company name in the local Thunderbird DB.
 */
export async function handleFindCompanyDomainDB(req) {
    const body = await parseRequestBody(req);
    if (!body?.companyName) return createJsonResponse({ error: 'Missing companyName' }, 400);

    const result = await findCompanyDomain(body.companyName);
    return createJsonResponse(result || []);
}

/**
 * Handler for finding domains associated with a company name using Gemini AI.
 */
export async function handleFindCompanyDomainGemini(req) {
    const body = await parseRequestBody(req);
    if (!body?.companyName) return createJsonResponse({ error: 'Missing companyName' }, 400);

    console.log(`Attempting Gemini lookup for domain of: ${body.companyName}`);
    const geminiDomain = await lookupEmailDomainWithGemini(body.companyName);
    const result = geminiDomain ? [geminiDomain] : [];

    if (result.length === 0) {
        console.log("Gemini lookup failed to return a domain.");
    }

    return createJsonResponse(result);
}

/**
 * Handler for listing all entries in the DB.
 */
export async function handleListAllEntries(req) {
    const result = await listAllEntries();
    return createJsonResponse(result);
}

/**
 * Handler for looking up emails by domain.
 */
export async function handleLookupEmailsByDomain(req) {
    const body = await parseRequestBody(req);
    if (!body?.domainName) {
        const url = new URL(req.url);
        const domain = url.searchParams.get("domain");
        if (!domain) return createJsonResponse({ error: 'Missing domainName' }, 400);
        return createJsonResponse(await lookupEmailsByDomain(domain));
    }
    return createJsonResponse(await lookupEmailsByDomain(body.domainName));
}