// server.ts

const HUNTER_API_KEY = Deno.env.get("HUNTER_API_KEY");
const ZEROBOUNCE_API_KEY = Deno.env.get("ZEROBOUNCE_API_KEY");

if (!HUNTER_API_KEY) {
    console.error("HUNTER_API_KEY environment variable is not set. Please set it before running the server.");
    // In a production environment, you might want to throw an error or exit here.
}

if (!ZEROBOUNCE_API_KEY) {
    console.error("ZEROBOUNCE_API_KEY environment variable is not set. Please set it before running the server.");
    // In a production environment, you might want to throw an error or exit here.
}


// Explicit methods for each provider
const callHunterApi = async (email, account) => {
  const response = await fetch(`${account.url}?email=${email}&api_key=${account.key}`);
  return response.json();
};

const callZeroBounceApi = async (email, account) => {
  const response = await fetch(`${account.url}?api_key=${account.key}&email=${email}`);
  return response.json();
};


// JSDoc for APIKey type, providing type information for tooling without requiring TypeScript compilation.
/**
 * @typedef {object} APIKey
 * @property {string} provider
 * @property {string} url
 * @property {string} key
 * @property {number} remaining // Calls remaining, updated by API response or decremented locally
 */

// The API_POOL array, now without explicit TypeScript array type annotation.
/**
 * @type {APIKey[]}
 */
const API_POOL = [
  { 
    provider: "Hunter", 
    url: "https://api.hunter.io/v2/email-verifier",
    key: HUNTER_API_KEY,
    remaining: 25,
    call: callHunterApi,
    status: "enabled"
  },
  { 
    provider: "ZeroBounce", 
    url: "https://api.zerobounce.net/v2/validate", 
    key: ZEROBOUNCE_API_KEY,
    remaining: 100,
    call: callZeroBounceApi,
    status: "disabled"
  }
  // provider: "Verifalia",
  // provider: "Email Hippo",
];


export async function handler(req) {
  const url = new URL(req.url);
  const email = url.searchParams.get("email");

  if (!email) {
    return new Response(JSON.stringify({ error: "Missing email parameter" }, null, 2), { status: 400, headers: { "content-type": "application/json" } });
  }
  
  // Find the first available key that still has remaining
  // Filter out accounts where the API key is not set or provider is not enabled
  const configuredAccounts = API_POOL.filter(a => 
    a.key !== undefined && 
    a.key !== null && 
    a.key !== "" && 
    a.status === "enabled"
  );

  // Find the first available key that still has remaining among configured accounts
  const availableAccounts = configuredAccounts.filter(a => a.remaining > 0);
  // Choose a random account 
  const account = availableAccounts[Math.floor(Math.random() * availableAccounts.length)];

  if (!account) {
    return new Response(JSON.stringify({ error: "All API quotas exhausted or no suitable API provider found" }, null, 2), { status: 503, headers: { "Content-Type": "application/json" } });
  }

  let isValid = false;

  try {
    const caller = account.call;

    const externalApiResponse = await caller(email, account); // This is already the parsed JSON object from the external API

    if (account.provider === "Hunter") {
      const hunterStatus = externalApiResponse.data.status;
      isValid = (hunterStatus === "valid" || hunterStatus === "deliverable");
      if (typeof externalApiResponse.data.remaining === 'number') {
        account.remaining = externalApiResponse.data.remaining;
      }
    } else if (account.provider === "ZeroBounce") {
      const zeroBounceStatus = externalApiResponse.status;
      isValid = (zeroBounceStatus === "valid");
      // ZeroBounce doesn't return remaining credits in the validation response, so we decrement locally.
      account.remaining--;
    } else {
      // For unknown providers, we still have finalApiResponseData and a default isValid=false
      externalApiResponse = externalApiResponse;
      isValid = false; // Default for unknown providers
    }

    return new Response(JSON.stringify({
        data: externalApiResponse,
        provider: account.provider,
        remaining: account.remaining,
        isValid: isValid,
    }, null, 4), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (error) {
    console.error(`Error calling ${account.provider}:`, error);
    return new Response(JSON.stringify({
      error: `Error calling ${account.provider}: ${error.message}`,
      provider: account.provider,
      email: email,
      isValid: false
    }, null, 4), { status: 500, headers: { "Content-Type": "application/json" } });
  }
}