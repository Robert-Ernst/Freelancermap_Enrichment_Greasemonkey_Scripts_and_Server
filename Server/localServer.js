import { 
    handleFindEmailFromCompanyPattern, 
    handleFreelancerMapButton, 
    handleFreelancerMapDebug 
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