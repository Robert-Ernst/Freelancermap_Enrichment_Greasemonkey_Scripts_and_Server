import { callGeminiApi } from "./geminiApiClient.js";
import { findCompanyDomain, findEmailsByDomain } from "./thunderbird.js";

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
 * Handler for finding emails based on company patterns.
 */
export async function handleFindEmailFromCompanyPattern(req) {
    const body = await parseRequestBody(req);
    if (!body?.fullName || !body?.companyName) {
        return createJsonResponse({ error: 'Missing parameters' }, 400);
    }
    const promptText = `Gib mir die Email von ${body.fullName} von der Firma ${body.companyName}. Gib mir das Ergebnis als JSON array aus mit sinkender wahrscheinlichkeit, leer falls keine ergebnisse vorhanden sind`;
    const result = await callGeminiApi(promptText);
    return createJsonResponse(result);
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