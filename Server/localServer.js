import "https://deno.land/std@0.211.0/dotenv/load.ts";

import { 
    handleFindEmailFromCompanyPattern, 
    handleFreelancerMapButton, 
    handleFreelancerMapDebug,
    handleLookupContact,
    handleFindCompanyDomainDB,
    handleFindCompanyDomainGemini,
    handleGetEmailExamples,
    handleWriteEmail,
    handleLookupEmailsByDomain
} from "./gemini_requests.js";
import { handler as emailVerifyHandler } from "./emailVerifyAPICycler.js";

const port = 26389;

/**
 * Route definitions using the native URLPattern API.
 * This structure allows the server to scale without nested if/else blocks.
 */
const ROUTES = [
    {
        pattern: new URLPattern({ pathname: "/findEmailFromCompanyPattern" }),
        method: "POST",
        handler: handleFindEmailFromCompanyPattern,
    },
    {
        pattern: new URLPattern({ pathname: "/fromFreelancerMapTampermonkeyButton" }),
        method: "POST",
        handler: handleFreelancerMapButton,
    },
    {
        pattern: new URLPattern({ pathname: "/fromFreelancerMapTampermonkeyButtonDebug" }),
        method: "POST",
        handler: handleFreelancerMapDebug,
    },
    {
        pattern: new URLPattern({ pathname: "/lookupContact" }),
        method: "POST",
        handler: handleLookupContact,
    },
    {
        pattern: new URLPattern({ pathname: "/findCompanyDomainDB" }),
        method: "POST",
        handler: handleFindCompanyDomainDB,
    },
    {
        pattern: new URLPattern({ pathname: "/findCompanyDomainGemini" }),
        method: "POST",
        handler: handleFindCompanyDomainGemini,
    },
    {
        pattern: new URLPattern({ pathname: "/getEmailExamples" }),
        method: "POST",
        handler: handleGetEmailExamples,
    },
    {
        pattern: new URLPattern({ pathname: "/writeEmail" }),
        method: "POST",
        handler: handleWriteEmail,
    },
    {
        pattern: new URLPattern({ pathname: "/lookupEmailsByDomain" }),
        method: "POST",
        handler: handleLookupEmailsByDomain,
    },
    {
        pattern: new URLPattern({ pathname: "/dbStart" }),
        method: "POST",
        handler: async (req) => {
            const body = await req.json();
            const { companyName, fullName } = body;
            const { handleDbStart } = await import("./gemini_requests.js");
            return await handleDbStart(companyName, fullName);
        },
    },
    {
        pattern: new URLPattern({ pathname: "/verifyEmail" }),
        handler: emailVerifyHandler, // Handles any method, or you can specify "GET"
    },
];

Deno.serve({ port }, async (req) => {
    for (const route of ROUTES) {
        if (route.pattern.test(req.url) && (!route.method || req.method === route.method)) {
            return await route.handler(req);
        }
    }

    const url = new URL(req.url);
    console.log('Returning 404 for:', url.pathname);
    return new Response('Not Found', { status: 404 });
});

console.log(`Deno server listening at http://localhost:${port}`);