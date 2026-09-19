import { callGeminiApi } from "./geminiApiClient.js";
import { 
    findCompanyDomain, 
    findEmailsByDomain, 
    lookupContact, 
    lookupEmailsByDomain 
} from "./thunderbird.js";

/**
 * Analyzes existing email patterns for a domain and derives the single most likely factual email for a display name.
 * @param {string} displayName The name of the person (e.g., "Max Mustermann")
 * @param {string} domainName The company domain (e.g., "company.com")
 * @returns {Promise<string>} The single most likely email address in cleartext, or an empty string if not found.
 */
export async function guessEmailPattern(displayName, domainName) {
    const existingContacts = await findEmailsByDomain(domainName);
    const contactsContext = existingContacts.map(c => `${c.name}: ${c.email}`).join('\n');

    const promptText = `
    You are an expert system that determines corporate email addresses based on factual evidence.
    
    Target Person: "${displayName}"
    Target Domain: "${domainName}"
    
    Known verified contacts from this domain:
    ${contactsContext || "No local contacts available for this domain."}

    Instructions:
    1. FACTUAL EVIDENCE FIRST: Carefully examine the known contacts above for a consistent email construction pattern (e.g. firstname.lastname, f.lastname, lastname.firstname).
    2. If a clear pattern exists among known contacts, apply that exact convention to "${displayName}". Properly handle German/international characters (e.g. ä->ae, ö->oe, ü->ue, ß->ss) and remove spaces/special characters.
    3. If no verified contacts are provided, ONLY determine the email if you have verified factual knowledge of the official corporate email convention for "${domainName}".
    4. DO NOT GUESS, speculate, or invent email formats. If you are not confident in the factual pattern or if evidence is insufficient, return an empty result.
    5. Return ONLY a string containing the single most likely email address (e.g. "firstname.lastname@${domainName}") or an empty string "" if cannot be determined factually.
    `.trim();

    try {
        const response = await callGeminiApi(promptText);
        const email = String(Array.isArray(response) ? response[0] : (response?.email ?? response) ?? "")
            .trim()
            .replace(/^["'`]+|["'`]+$/g, "");

        return email.includes('@') ? email : "";
    } catch (error) {
        console.error("Error determining email pattern:", error);
        return "";
    }
}

export async function handleDbStart(companyName, fullName) {
    let debug = `DB: Start for ${companyName}\n`;
    const domains = await findCompanyDomain(companyName);
    
    if (!domains || domains.length === 0) {
        debug += `No domains found for company: ${companyName}\n`;
        return createJsonResponse({ emails: [], patternMatches: [], debug });
    }

    debug += `Found domains: ${domains.join(', ')}\n`;
    
    let allEmails = [];
    let allContacts = [];
    for (const domain of domains) {
        const contacts = await findEmailsByDomain(domain);
        allContacts = allContacts.concat(contacts);
        const emails = contacts.map(c => c.email);
        allEmails = [...new Set([...allEmails, ...emails])];
    }

    debug += `Found ${allEmails.length} unique emails.\n`;

    const patternMatches = [];
    if (fullName && allContacts.length > 0) {
        const parts = fullName.trim().split(/\s+/);
        const firstname = parts[0] ? parts[0].toLowerCase() : '';
        const lastname = parts.length > 1 ? parts[parts.length - 1].toLowerCase() : '';
        
        debug += `Analyzing patterns for ${fullName} (fn: ${firstname}, ln: ${lastname})\n`;

        const patterns = new Set();
        for (const contact of allContacts) {
            const email = contact.email.toLowerCase();
            const name = contact.name.toLowerCase();
            const localPart = email.split('@')[0];
            const domainPart = email.split('@')[1];
            
            const nameParts = name.split(/\s+/).filter(p => p.length > 1);
            if (nameParts.length < 2) {
                // Try to see if we can find firstname/lastname in localPart anyway
                if (firstname && localPart.includes(firstname)) {
                    let p = localPart.replace(firstname, 'firstname');
                    if (lastname && p.includes(lastname)) {
                        patterns.add(p.replace(lastname, 'lastname') + '@' + domainPart);
                    }
                }
                continue;
            }

            const cFirst = nameParts[0];
            const cLast = nameParts[nameParts.length - 1];

            let pattern = localPart;
            // Use regex with word boundaries or careful replacement to avoid partial matches
            // but for email patterns, simple replacement is often okay if we check for both
            if (pattern.includes(cFirst) && pattern.includes(cLast)) {
                pattern = pattern.replace(cFirst, 'firstname').replace(cLast, 'lastname');
                patterns.add(pattern + '@' + domainPart);
            } else {
                // Fallback: check if initials are used
                const fi = cFirst[0];
                const li = cLast[0];
                let p2 = localPart;
                let found = false;
                if (p2.includes(cFirst) && p2.includes(li)) {
                    p2 = p2.replace(cFirst, 'firstname').replace(li, 'l');
                    found = true;
                } else if (p2.includes(fi) && p2.includes(cLast)) {
                    p2 = p2.replace(fi, 'f').replace(cLast, 'lastname');
                    found = true;
                }
                if (found) patterns.add(p2 + '@' + domainPart);
            }
        }

        // If no patterns found from contacts, add a default one as fallback
        if (patterns.size === 0 && domains.length > 0) {
            debug += `No patterns detected from contacts, adding default fallback.\n`;
            patterns.add('firstname.lastname@' + domains[0]);
        }

        debug += `Identified patterns: ${Array.from(patterns).join(', ')}\n`;

        for (const pattern of patterns) {
            const domain = pattern.split('@')[1];
            const patternLocal = pattern.split('@')[0];
            let constructed = patternLocal;
            constructed = constructed.replace('firstname', firstname);
            constructed = constructed.replace('lastname', lastname);
            constructed = constructed.replace(/\bf\b/g, firstname[0]);
            constructed = constructed.replace(/\bl\b/g, lastname[0]);

            patternMatches.push(`${constructed}@${domain}`);
        }
    } else if (domains.length > 0) {
        // Fallback if no fullName but we have domains
        patternMatches.push(`firstname.lastname@${domains[0]}`);
    }

    return createJsonResponse({ 
        emails: allEmails, 
        patternMatches: [...new Set(patternMatches)], 
        debug 
    });
}

/**
 * Orchestrates the email finding logic by checking local history first,
 * then falling back to AI domain lookup + pattern derivation, and lastly direct factual search.
 */
export async function getEmailResult(fullName, companyName) {
    const domains = await findCompanyDomain(companyName);

    if (domains && domains.length > 0) {
        console.log(`Found local domain ${domains[0]} for ${companyName}. Deriving pattern...`);
        return await guessEmailPattern(fullName, domains[0]);
    }

    console.log(`No local history for ${companyName}. Looking up domain with Gemini...`);
    const aiDomain = await lookupEmailDomainWithGemini(companyName);
    if (aiDomain) {
        console.log(`Gemini identified domain "${aiDomain}" for ${companyName}. Deriving pattern...`);
        return await guessEmailPattern(fullName, aiDomain);
    }

    console.log(`No domain found for ${companyName}. Falling back to factual email search.`);
    const promptText = `
    Determine the factual corporate email address for "${fullName}" at the company "${companyName}".
    Instructions:
    1. ONLY return an email address if you have high confidence based on verified factual knowledge.
    2. DO NOT speculate, invent, or guess combinations.
    3. Return ONLY a string containing the single email address or an empty string "" if not found. Do not include markdown, quotes, or explanations.
    `.trim();

    try {
        const res = await callGeminiApi(promptText);
        const email = String(Array.isArray(res) ? res[0] : (res?.email ?? res) ?? "")
            .trim()
            .replace(/^["'`]+|["'`]+$/g, "");
        return email.includes('@') ? email : "";
    } catch (error) {
        console.error("Error in fallback email search:", error);
        return "";
    }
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
    email = email.replaceAll('firstname', firstname);
    email = email.replaceAll('lastname', lastname);
    email = email.replace(/\bf\b/g, f); // replace standalone 'f'
    email = email.replace(/\bl\b/g, l); // replace standalone 'l'
    
    return email;
}

/**
 * Escapes values for Thunderbird's -compose command line argument.
 * Thunderbird expects values to be enclosed in single quotes, and single quotes 
 * within the values must be escaped.
 */
function escapeThunderbirdArg(val) {
    if (!val) return "";
    // Thunderbird's -compose is picky. Doubling single quotes is a common way to escape them 
    // when the whole value is wrapped in single quotes.
    return val.toString().replace(/'/g, "''");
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
    Find up to 20 REAL email addresses for the domain "${domainName}". 
    
    CRITICAL INSTRUCTIONS:
    1. DO NOT guess or make up email addresses. 
    2. ONLY return emails that you are confident exist based on your training data or common public knowledge.
    3. Focus specifically on HR, recruiters, or management if possible. 
    4. If you are unsure about an email, DO NOT include it.
    5. Search your internal knowledge for mentions of this domain in public directories, job postings, or company websites.
    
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
        const formatted = Array.isArray(result) ? result : (result ? [result] : []);
        return createJsonResponse(formatted);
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
 * Handler for the "Write Email" button.
 * Opens Thunderbird with a specific template and project name replacement.
 */
export async function handleWriteEmail(req) {
    const body = await parseRequestBody(req);
    // Remove the hard error if projectName is missing to allow "prepare anyway"
    const recipient = body?.recipient || "";
    const projectName = body?.projectName || "Project";
    const fromAddress = Deno.env.get("FROM_ADDRESS");

    try {
        const templatePath = Deno.env.get("EMAIL_TEMPLATE_PATH");
        let bodyText = "";
        let subject = "";

        if (!templatePath) {
            throw new Error("EMAIL_TEMPLATE_PATH not set in .env");
        }
        if (!fromAddress) {
            throw new Error("FROM_ADDRESS not set in .env");
        }

        const emailTemplateContent = await Deno.readTextFile(templatePath);
        console.log("Raw Email Template Content length:", emailTemplateContent.length);

        // Extract subject using a more robust multiline match that handles nested brackets on the same line
        const subjectMatch = emailTemplateContent.match(/^\[\[SUBJECT=TEXT\|(.*)\]\]\s*$/m);
        if (subjectMatch && subjectMatch[1]) {
            subject = subjectMatch[1].trim();
            console.log("Extracted Raw Subject:", subject);
        } else {
            subject = `Projekt: ${projectName}`;
        }

        // Find the end of the subject line to start the body extraction
        const subjectLineEndMatch = emailTemplateContent.match(/^\[\[SUBJECT=TEXT\|.*\]\]\s*\r?\n/m);
        const bodyStartIndex = subjectLineEndMatch ? subjectLineEndMatch[0].length : 0;

        const attachmentStartIndex = emailTemplateContent.indexOf("[[ATTACHMENT=");
        if (attachmentStartIndex !== -1) {
            bodyText = emailTemplateContent.substring(bodyStartIndex, attachmentStartIndex).trim();
            console.log("Extracted Raw Body Text length:", bodyText.length);
        } else {
            console.warn("Could not extract body from template (missing ATTACHMENT tag). Using fallback.");
            bodyText = `Hallo,\n\nich schreibe bzgl des Projekts: [[PROJECT]]\n\nDas Projekt klingt passend und interessant.` + 
                       `\n\nGruß ${fromAddress.split('@')[0] || 'Ansprechpartner'}`;
        }

        // Extract attachment path
        const attachmentMatch = emailTemplateContent.match(/\[\[ATTACHMENT=FILE\|(.*?)\]\]/i);
        const attachmentPath = attachmentMatch ? attachmentMatch[1].trim() : "";
        if (attachmentPath) {
            console.log("Extracted Attachment Path:", attachmentPath);
        }

        // Replace [[PROJECT]] in body and subject
        bodyText = bodyText.replaceAll("[[PROJECT]]", projectName);
        subject = subject.replaceAll("[[PROJECT]]", projectName);

        // Replace [[URL]] in body
        const projectUrl = body?.projectUrl || "";
        bodyText = bodyText.replaceAll("[[URL]]", projectUrl);

        // 3. Construct the Thunderbird command with escaped arguments
        const escRecipient = escapeThunderbirdArg(recipient);
        const escFrom = escapeThunderbirdArg(fromAddress);
        const escSubject = escapeThunderbirdArg(subject);
        const escBody = escapeThunderbirdArg(bodyText);
        
        let composeArgs = `to='${escRecipient}',from='${escFrom}',subject='${escSubject}',body='${escBody}'`;
        
        if (attachmentPath) {
            composeArgs += `,attachment='${escapeThunderbirdArg(attachmentPath)}'`;
        }
        
        console.log(`Launching Thunderbird with compose args: to='${escRecipient}', subject='${escSubject}'...`);
        
        const command = new Deno.Command("thunderbird", {
            args: ["-compose", composeArgs],
        });

        const process = command.spawn();
        const status = await process.status;
        
        return createJsonResponse({ success: status.success });
    } catch (error) {
        console.error("Error in handleWriteEmail:", error);
        return createJsonResponse({ error: error.message }, 500);
    }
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
        if (typeof result === "string") {
            return result.replace(/^["'`]+|["'`]+$/g, "").trim();
        }
        if (Array.isArray(result) && result.length > 0) {
            return String(result[0]).replace(/^["'`]+|["'`]+$/g, "").trim();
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