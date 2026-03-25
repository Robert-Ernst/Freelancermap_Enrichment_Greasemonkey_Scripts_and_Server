// ==UserScript==
// @name         Freelancermap.com highlight
// @namespace    Robert-Ernst
// @version      2026-03-25
// @description  Do some email extraction logic on freelancermap.com
// @copyright    WTFPL
// @license      WTFPL
// @source       https://github.com/Robert-Ernst/Freelancermap_Enrichment_Greasemonkey_Scripts_and_Server/blob/main/freelancermap.js
// @match        https://www.freelancermap.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=https://www.freelancermap.com
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @run-at       document-end
// ==/UserScript==

// Logic
// 1. Get email from body
// 2. Check own emails
// 2.1 Is email already there?
// 2.2 check email from same company
// 3. guess the pattern of the email
// 4. write to the general info address

// --- Constants ---
const STORAGE_KEY = 'freelancermap_visited_projects';
const HIDDEN_KEY = 'freelancermap_hidden_projects';
const KEYWORDS_KEY = 'freelancermap_filter_keywords';

// --- Global Cache ---
let fullName = '';
let companyName = '';
let projectName = '';
let lastUrl = '';

// --- Helper Functions ---
function getProjectInfo() {
    const currentUrl = window.location.href;
    if (currentUrl !== lastUrl) {
        fullName = '';
        companyName = '';
        projectName = '';
        lastUrl = currentUrl;
    }

    if (fullName && companyName && projectName) {
        return { fullName: fullName, companyName: companyName, projectName: projectName };
    }

    const companyElement = document.querySelector('[data-id=project-show-company-link]') || document.querySelector('.project-body-info-title.mg-b-text-label-highlight').nextSibling
    const contactElement = document.querySelector('.info-item:nth-child(2) > div:nth-child(2)');
    const projectElement = document.querySelector('.h2.mg-b-display-m');

    companyName = companyElement.innerText.replace(/Copy$/, '').trim();
    fullName = contactElement.innerText.replace(/Copy$/, '').trim();
    projectName = projectElement.innerText.replace(/Copy$/, '').trim();

    return { fullName: fullName, companyName: companyName, projectName: projectName };
}
function getVisited() {
    return JSON.parse(GM_getValue(STORAGE_KEY, '[]'));
}

function getHidden() {
    return JSON.parse(GM_getValue(HIDDEN_KEY, '[]'));
}

function getKeywords() {
    let kwsString = GM_getValue(KEYWORDS_KEY);
    if (!kwsString) {
        const kws = ['SAP', 'HANA', 'Tiefbauingenieur'];
        GM_setValue(KEYWORDS_KEY, JSON.stringify(kws));
        return kws;
    }
    return JSON.parse(kwsString);
}

function saveKeywords(kws) {
    GM_setValue(KEYWORDS_KEY, JSON.stringify(kws));
}

function markHidden(url) {
    const hidden = getHidden();
    if (!hidden.includes(url)) {
        hidden.push(url);
        GM_setValue(HIDDEN_KEY, JSON.stringify(hidden));
    }
}

function markVisited(url) {
    const visited = getVisited();
    if (!visited.includes(url)) {
        visited.push(url);
        GM_setValue(STORAGE_KEY, JSON.stringify(visited));
    }
}

function shouldHideByKeywords(card, keywords) {
    const text = card.innerText.toLowerCase();
    return keywords.some(kw => text.includes(kw.toLowerCase()));
}

function extractEmails(text) {
    const emailRegex = /[\w.-]+@[\w.-]+\.[\w.-]+/g;
    const emails = text.match(emailRegex);
    return emails ? [...new Set(emails)] : [];
}

// --- Main Logic Functions ---

function CreateFoundEmailsDiv() {
    const targetElement = document.querySelector('.project-body-info.mg-b-betweenscetions');
    if (!targetElement || document.getElementById('ai-emails-div')) return;

    targetElement.style.setProperty('margin', '0', 'important');

    const emailsDiv = document.createElement('div');
    emailsDiv.id = 'ai-emails-div';
    emailsDiv.style = 'width: 100%; margin-top: 20px; padding: 15px 0; border-top: 1px solid #eee; clear: both; display: flex; gap: 20px;';
    
    // Column 1: Found Emails
    const resultsCol = document.createElement('div');
    resultsCol.id = 'ai-results-column';
    resultsCol.style = 'flex: 1; min-width: 0; max-width: 300px;';
    resultsCol.innerHTML = `
        <div class="project-body-info-title mg-b-text-label-highlight">Found Emails</div>
        <div id="ai-found-emails"></div>
    `;

    // Column 2: Debug Output
    const debugCol = document.createElement('div');
    debugCol.id = 'ai-debug-column';
    debugCol.style = 'flex: 1; min-width: 0; border-left: 1px solid #eee; padding-left: 20px; font-family: monospace; font-size: 12px; max-height: 400px; overflow-y: auto;';
    debugCol.innerHTML = `
        <div class="project-body-info-title mg-b-text-label-highlight">Debug Output</div>
        <div id="ai-debug-content"></div>
    `;

    emailsDiv.appendChild(resultsCol);
    emailsDiv.appendChild(debugCol);
    
    targetElement.insertAdjacentElement('afterend', emailsDiv);

    // Initial population from page text
    const pageText = document.body.innerText;
    const foundEmails = extractEmails(pageText);
    const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
    if (foundEmails.length > 0 && aiFoundEmailsDiv) {
        aiFoundEmailsDiv.innerHTML = foundEmails.join('<br>');
    }
}

function logToDebugColumn(text) {
    const debugContent = document.getElementById('ai-debug-content');
    if (debugContent) {
        debugContent.innerHTML += `${text}\n`;
        debugContent.parentElement.scrollTop = debugContent.parentElement.scrollHeight;
    }
}

function getOrCreateButtonContainers() {
    let mainContainer = document.getElementById('ai-button-main-container');
    if (mainContainer) {
        return {
            db: document.getElementById('ai-db-row'),
            gemini: document.getElementById('ai-gemini-row'),
            debug: document.getElementById('ai-debug-row')
        };
    }

    const projectBodyInfo = document.querySelector('.project-body-info');
    if (!projectBodyInfo) return null;

    mainContainer = document.createElement('div');
    mainContainer.id = 'ai-button-main-container';
    mainContainer.style = 'display: flex; flex-direction: column; gap: 10px; margin-top: 0px; padding: 15px 0; border-top: 1px solid #eee; width: 100%;';

    const dbRow = document.createElement('div');
    dbRow.id = 'ai-db-row';
    dbRow.style = 'display: flex; flex-wrap: wrap; gap: 10px; width: 100%;';
    
    const geminiRow = document.createElement('div');
    geminiRow.id = 'ai-gemini-row';
    geminiRow.style = 'display: flex; flex-wrap: wrap; gap: 10px; width: 100%;';

    const debugRow = document.createElement('div');
    debugRow.id = 'ai-debug-row';
    debugRow.style = 'display: flex; flex-wrap: wrap; gap: 10px; width: 100%;';

    const verifyRow = document.createElement('div');
    verifyRow.id = 'ai-verify-row';
    verifyRow.style = 'display: flex; flex-direction: column; gap: 5px; width: 100%; margin-top: 10px; position: relative; z-index: 1000;';
    verifyRow.innerHTML = `
        <textarea id="ai-verify-input" placeholder="Enter emails to verify (one per line)..." style="width: 100%; min-height: 80px; padding: 10px; border: 1px solid #ccc; border-radius: 4px; resize: vertical; font-family: monospace; box-sizing: border-box; display: block;"></textarea>
        <button id="ai-verify-button" style="padding: 8px 15px; background-color: #ffc107; color: black; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; align-self: flex-start; margin-top: 5px;">Verify Emails</button>
    `;

    mainContainer.appendChild(dbRow);
    mainContainer.appendChild(geminiRow);
    mainContainer.appendChild(debugRow);
    mainContainer.appendChild(verifyRow);

    // Add event listener for verify button
    verifyRow.querySelector('#ai-verify-button').addEventListener('click', async () => {
        const input = document.getElementById('ai-verify-input');
        const emails = input.value.split('\n').map(e => e.trim()).filter(e => e !== '');
        const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
        
        if (emails.length === 0) {
            logToDebugColumn('No emails to verify.');
            return;
        }

        logToDebugColumn(`Verifying ${emails.length} emails...`);
        
        for (const email of emails) {
            logToDebugColumn(`Verifying: ${email}...`);
            GM_xmlhttpRequest({
                method: "GET",
                url: `http://localhost:26389/verifyEmail?email=${encodeURIComponent(email)}`,
                onload: (res) => {
                    try {
                        const result = JSON.parse(res.responseText);
                        logToDebugColumn(`Result for ${email}: ${result.isValid ? 'VALID' : 'INVALID'} (${result.provider})`);
                        if (result.isValid && aiFoundEmailsDiv) {
                            // If valid, add to found emails if not already there
                            const existing = aiFoundEmailsDiv.innerHTML.split('<br>').filter(e => e.trim() !== '');
                            if (!existing.includes(email)) {
                                existing.push(email);
                                aiFoundEmailsDiv.innerHTML = existing.join('<br>');
                            }
                        }
                    } catch (e) {
                        logToDebugColumn(`Error verifying ${email}: ${e.message}`);
                    }
                },
                onerror: (err) => logToDebugColumn(`Network error verifying ${email}: ${err.statusText}`)
            });
        }
    });

    // Insert before found emails div if it exists, otherwise at the end of projectBodyInfo
    const emailsDiv = document.getElementById('ai-emails-div');
    if (emailsDiv) {
        emailsDiv.parentNode.insertBefore(mainContainer, emailsDiv);
    } else {
        projectBodyInfo.appendChild(mainContainer);
    }
    
    return { db: dbRow, gemini: geminiRow, debug: debugRow };
}

function createGetEmailbutton() {
    const containers = getOrCreateButtonContainers();
    if (!containers || document.getElementById('ai-get-email-button')) return;

    const getEmailButton = document.createElement('button');
    getEmailButton.id = 'ai-get-email-button';
    getEmailButton.textContent = 'Gemini: Get email';
    getEmailButton.style = 'padding: 8px 15px; background-color: #007bff; color: white; border: none; border-radius: 4px; cursor: pointer;';
    getEmailButton.addEventListener('click', async () => {
        const { fullName, companyName } = getProjectInfo();
        
        const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
        logToDebugColumn(`Requesting email for ${fullName} at ${companyName}...`);
        GM_xmlhttpRequest({
            method: "POST",
            url: "http://localhost:26389/fromFreelancerMapTampermonkeyButton",
            headers: { "Content-Type": "application/json" },
            data: JSON.stringify({ fullName, companyName }),
            onload: function (response) {
                try {
                    logToDebugColumn(`Server response: ${response.responseText}`);
                    const result = JSON.parse(response.responseText);
                    if (aiFoundEmailsDiv) {
                        if (result && result.length > 0) {
                            aiFoundEmailsDiv.innerHTML = result.join('<br>');
                        } else {
                            aiFoundEmailsDiv.innerHTML = 'Nothing found';
                            logToDebugColumn('No email found by Gemini.');
                        }
                    }
                } catch (e) {
                    logToDebugColumn(`Error parsing response: ${e.message}`);
                }
            },
            onerror: (err) => logToDebugColumn(`Network error: ${err.statusText}`)
        });
    });
    containers.gemini.appendChild(getEmailButton);
}

function createDebugButton() {
    const containers = getOrCreateButtonContainers();
    if (!containers || document.getElementById('ai-debug-button')) return;

    const debugButton = document.createElement('button');
    debugButton.id = 'ai-debug-button';
    debugButton.textContent = 'Debug';
    debugButton.style = 'padding: 8px 15px; background-color: #6c757d; color: white; border: none; border-radius: 4px; cursor: pointer;';
    debugButton.addEventListener('click', () => {
        const { fullName, companyName } = getProjectInfo();
        logToDebugColumn(`<br>Name: <br>${fullName}</b><br>Company: <br>${companyName}</b><br>Project: <br>${projectName}</b>`);
    });
    containers.debug.appendChild(debugButton);
}

function createFindPatternButton() {
    const containers = getOrCreateButtonContainers();
    if (!containers || document.getElementById('ai-find-pattern-button')) return;

    const btn = document.createElement('button');
    btn.id = 'ai-find-pattern-button';
    btn.textContent = 'Gemini: Find Pattern';
    btn.style = 'padding: 8px 15px; background-color: #007bff; color: white; border: none; border-radius: 4px; cursor: pointer;';
    btn.addEventListener('click', () => {
        const { fullName, companyName } = getProjectInfo();
        
        const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
        const existingEntries = aiFoundEmailsDiv ? aiFoundEmailsDiv.innerHTML.split('<br>').filter(e => e.trim() !== '') : [];
        
        logToDebugColumn(`Requesting patterns for ${companyName} using ${existingEntries.length} examples...`);
        GM_xmlhttpRequest({
            method: "POST",
            url: "http://localhost:26389/findEmailFromCompanyPattern",
            headers: { "Content-Type": "application/json" },
            data: JSON.stringify({ companyName, fullName, examples: existingEntries }),
            onload: (res) => {
                try {
                    logToDebugColumn(`Server response: ${res.responseText}`);
                    const result = JSON.parse(res.responseText);
                    if (aiFoundEmailsDiv) {
                        if (result && result.length > 0) {
                            // Replace all text in Found Emails field as requested
                            aiFoundEmailsDiv.innerHTML = result.join('<br>');
                        } else {
                            logToDebugColumn('No patterns found.');
                        }
                    }
                } catch (e) {
                    logToDebugColumn(`Error parsing response: ${e.message}`);
                }
            },
            onerror: (err) => logToDebugColumn(`Network error: ${err.statusText}`)
        });
    });
    containers.gemini.appendChild(btn);
}

function createGetEmailExamplesButton() {
    const containers = getOrCreateButtonContainers();
    if (!containers || document.getElementById('gemini-get-email-examples-button')) return;

    const btn = document.createElement('button');
    btn.id = 'gemini-get-email-examples-button';
    btn.textContent = 'Gemini: Get email examples';
    btn.style = 'padding: 8px 15px; background-color: #007bff; color: white; border: none; border-radius: 4px; cursor: pointer;';
    btn.addEventListener('click', () => {
        const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
        const context = aiFoundEmailsDiv ? aiFoundEmailsDiv.innerText : "";
        
        if (!context.trim()) {
            logToDebugColumn("Found Emails field is empty. Please run 'Find Domains' or 'Get Email' first.");
            return;
        }

        logToDebugColumn(`Requesting email examples. Backend will extract domain from context...`);
        GM_xmlhttpRequest({
            method: "POST",
            url: "http://localhost:26389/getEmailExamples",
            headers: { "Content-Type": "application/json" },
            data: JSON.stringify({ context }),
            onload: (res) => {
                try {
                    logToDebugColumn(`Server response: ${res.responseText}`);
                    const result = JSON.parse(res.responseText);
                    if (aiFoundEmailsDiv) {
                        if (result && result.length > 0) {
                            const existingEntries = aiFoundEmailsDiv.innerHTML.split('<br>').filter(e => e.trim() !== '');
                            const allResults = [...new Set([...existingEntries, ...result])];
                            aiFoundEmailsDiv.innerHTML = allResults.join('<br>');
                        } else {
                            logToDebugColumn('No email examples found.');
                        }
                    }
                } catch (e) {
                    logToDebugColumn(`Error parsing response: ${e.message}`);
                }
            },
            onerror: (err) => logToDebugColumn(`Network error: ${err.statusText}`)
        });
    });
    containers.gemini.appendChild(btn);
}

function createLookupContactButton() {
    const containers = getOrCreateButtonContainers();
    if (!containers || document.getElementById('db-lookup-contact-button')) return;

    const btn = document.createElement('button');
    btn.id = 'db-lookup-contact-button';
    btn.textContent = 'DB: Lookup Contact';
    btn.style = 'padding: 8px 15px; background-color: #28a745; color: white; border: none; border-radius: 4px; cursor: pointer;';
    btn.addEventListener('click', () => {
        const { fullName } = getProjectInfo();
        const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
        logToDebugColumn(`Looking up contact in DB: ${fullName}...`);
        GM_xmlhttpRequest({
            method: "POST",
            url: "http://localhost:26389/lookupContact",
            headers: { "Content-Type": "application/json" },
            data: JSON.stringify({ fullName }),
            onload: (res) => {
                try {
                    const result = JSON.parse(res.responseText);
                    if (result && result.PrimaryEmail) {
                        if (aiFoundEmailsDiv) {
                            aiFoundEmailsDiv.innerHTML = result.PrimaryEmail;
                        }
                        logToDebugColumn(`Found contact: ${result.PrimaryEmail}`);
                    } else {
                        if (aiFoundEmailsDiv) {
                            aiFoundEmailsDiv.innerHTML = 'Nothing found';
                        }
                        logToDebugColumn('No contact found in DB.');
                    }
                } catch (e) {
                    logToDebugColumn(`Error parsing response: ${e.message}`);
                }
            },
            onerror: (err) => logToDebugColumn(`Network error: ${err.statusText}`)
        });
    });
    containers.db.appendChild(btn);
}

function createFindDomainsDBButton() {
    const containers = getOrCreateButtonContainers();
    if (!containers || document.getElementById('db-find-domains-button')) return;

    const btn = document.createElement('button');
    btn.id = 'db-find-domains-button';
    btn.textContent = 'DB: Find Domains';
    btn.style = 'padding: 8px 15px; background-color: #28a745; color: white; border: none; border-radius: 4px; cursor: pointer;';
    btn.addEventListener('click', () => {
        const { companyName } = getProjectInfo();
        const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
        logToDebugColumn(`Looking up domains in DB for: ${companyName}...`);
        GM_xmlhttpRequest({
            method: "POST",
            url: "http://localhost:26389/findCompanyDomainDB",
            headers: { "Content-Type": "application/json" },
            data: JSON.stringify({ companyName }),
            onload: (res) => {
                try {
                    logToDebugColumn(`Server response: ${res.responseText}`);
                    const result = JSON.parse(res.responseText);
                    if (aiFoundEmailsDiv) {
                        if (result && result.length > 0) {
                            aiFoundEmailsDiv.innerHTML = result.join('<br>');
                        } else {
                            aiFoundEmailsDiv.innerHTML = 'Nothing found';
                            logToDebugColumn('No domains found in DB.');
                        }
                    }
                } catch (e) {
                    logToDebugColumn(`Error parsing response: ${e.message}`);
                }
            },
            onerror: (err) => logToDebugColumn(`Network error: ${err.statusText}`)
        });
    });
    containers.db.appendChild(btn);
}

function createFindDomainsGeminiButton() {
    const containers = getOrCreateButtonContainers();
    if (!containers || document.getElementById('gemini-find-domains-button')) return;

    const btn = document.createElement('button');
    btn.id = 'gemini-find-domains-button';
    btn.textContent = 'Gemini: Find Domains';
    btn.style = 'padding: 8px 15px; background-color: #007bff; color: white; border: none; border-radius: 4px; cursor: pointer;';
    btn.addEventListener('click', () => {
        const { companyName } = getProjectInfo();
        const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
        logToDebugColumn(`Requesting domains from Gemini for: ${companyName}...`);
        GM_xmlhttpRequest({
            method: "POST",
            url: "http://localhost:26389/findCompanyDomainGemini",
            headers: { "Content-Type": "application/json" },
            data: JSON.stringify({ companyName }),
            onload: (res) => {
                try {
                    logToDebugColumn(`Server response: ${res.responseText}`);
                    const result = JSON.parse(res.responseText);
                    if (aiFoundEmailsDiv) {
                        if (result && result.length > 0) {
                            aiFoundEmailsDiv.innerHTML = result.join('<br>');
                        } else {
                            aiFoundEmailsDiv.innerHTML = 'Nothing found';
                            logToDebugColumn('No domains found by Gemini.');
                        }
                    }
                } catch (e) {
                    logToDebugColumn(`Error parsing response: ${e.message}`);
                }
            },
            onerror: (err) => logToDebugColumn(`Network error: ${err.statusText}`)
        });
    });
    containers.gemini.appendChild(btn);
}


function highlightVisitedCards() {
    const visitedList = getVisited();
    const keywords = getKeywords();
    const hiddenList = getHidden();
    const cards = document.querySelectorAll('.project-card');

    cards.forEach(card => {
        const titleLink = card.querySelector('a[data-id="project-card-title"]');
        if (!titleLink) return;

        const projectUrl = titleLink.href;
        if (hiddenList.includes(projectUrl) || shouldHideByKeywords(card, keywords)) {
            card.style.display = 'none';
            return;
        }

        if (visitedList.includes(projectUrl) || card.classList.contains('viewed-project')) {
            card.style.setProperty('background-color', 'red', 'important');
        }

        if (!titleLink.dataset.trackerAttached) {
            titleLink.addEventListener('click', () => {
                markVisited(projectUrl);
                card.style.setProperty('background-color', 'red', 'important');
            });
            titleLink.dataset.trackerAttached = 'true';
        }

        const memoBtn = card.querySelector('[data-id="project-card-memo-list-button"]');
        if (memoBtn && !memoBtn.dataset.xAttached) {
            memoBtn.innerHTML = '<i class="fas fa-times" style="font-size: 1.8rem; color: #d9534f;"></i>';
            memoBtn.addEventListener('click', (e) => {
                e.preventDefault(); e.stopPropagation();
                markHidden(projectUrl);
                card.style.display = 'none';
            });
            memoBtn.dataset.xAttached = 'true';
        }
    });
}

function renderKeywordList(container) {
    const kws = getKeywords();
    container.innerHTML = kws.map(kw => `
        <div style="display: flex; justify-content: space-between; margin-bottom: 5px; padding: 5px; background: #f4f4f4; border-radius: 4px;">
            <span>${kw}</span>
            <button class="remove-kw" data-kw="${kw}" style="color: red; border: none; background: none; cursor: pointer; font-weight: bold; padding: 0px; padding-right: 20px">X</button>
        </div>
    `).join('');

    container.querySelectorAll('.remove-kw').forEach(btn => {
        btn.onclick = () => {
            const toRemove = btn.getAttribute('data-kw');
            saveKeywords(getKeywords().filter(k => k !== toRemove));
            renderKeywordList(container);
            highlightVisitedCards();
        };
    });
}

function showKeywordModal() {
    const existing = document.getElementById('fm-keyword-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'fm-keyword-modal';
    modal.style = `position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); background: white; padding: 20px; border-radius: 8px; z-index: 10001; box-shadow: 0 0 20px rgba(0,0,0,0.5); min-width: 300px;`;

    const overlay = document.createElement('div');
    overlay.style = 'position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0, 255, 21, 0.5); z-index: 10000;';
    overlay.onclick = () => { modal.remove(); overlay.remove(); };

    modal.innerHTML = `
        <h3 style="margin-top: 0;">Filter Keywords</h3>
        <div id="kw-list" style="max-height: 500px; overflow-y: auto; margin-bottom: 15px;"></div>
        <div style="display: flex; gap: 5px;">
            <input type="text" id="new-kw" placeholder="Add keyword..." style="flex-grow: 1; padding: 5px; border: 1px solid #ccc; border-radius: 4px;">
            <button id="add-kw" style="padding: 5px 10px; background: #5200FF; color: white; border: none; border-radius: 4px; cursor: pointer;">Add</button>
        </div>
        <button id="close-modal" style="margin-top: 15px; width: 100%; padding: 8px; border: 1px solid #ccc; background: #eee; cursor: pointer; border-radius: 4px;">Close</button>
    `;

    document.body.appendChild(overlay);
    document.body.appendChild(modal);

    const listContainer = modal.querySelector('#kw-list');
    const input = modal.querySelector('#new-kw');

    modal.querySelector('#add-kw').onclick = () => {
        const val = input.value.trim();
        if (val) {
            const kws = getKeywords();
            if (!kws.includes(val)) {
                kws.push(val);
                saveKeywords(kws);
                input.value = '';
                renderKeywordList(listContainer);
                highlightVisitedCards();
            }
        }
    };

    modal.querySelector('#close-modal').onclick = () => { modal.remove(); overlay.remove(); };
    renderKeywordList(listContainer);
}

function createFilterHeaderbutton() {
    if (document.getElementById('fm-manage-filters')) return;
    const nav = document.querySelector('.header-nav-bar');
    if (!nav) return;

    const li = document.createElement('li');
    li.className = 'nav-item';
    li.innerHTML = `
        <a id="fm-manage-filters" class="general-header-link-highlighted" style="cursor:pointer; display: flex; align-items: center; gap: 5px; background-color: #00FF15; padding: 5px 10px; border-radius: 4px; color: black !important;">
            <i class="fas fa-filter"></i> Filters
        </a>
    `;
    li.onclick = (e) => { e.preventDefault(); showKeywordModal(); };
    nav.appendChild(li);
}

function addGlobalStyles() {
    GM_addStyle(`
        .project-show-single-page {
            margin: 0 !important;
            padding: 0 !important;
        }
        .project-show-header, .project-header {
            margin: 0 !important;
        }
        .header-content {
            padding: 0 !important;
        }
        @media (min-width: 768px) {
            .project-body-info {
                gap: 20px !important;
            }
        }
        .ai-copy-btn {
            display: none;
        }
        .ai-clickable-info {
            cursor: pointer;
            transition: background-color 0.2s;
            padding: 2px 4px;
            border-radius: 4px;
        }
        .ai-clickable-info:hover {
            background-color: rgba(0, 123, 255, 0.1);
        }
        .ai-clickable-info:active {
            background-color: rgba(0, 123, 255, 0.2);
        }
        .ai-large-text {
            font-size: 24px !important;
            font-weight: bold !important;
            display: block;
            margin-bottom: 5px;
        }
        .ai-copy-btn:hover {
            background-color: #e2e6ea;
            border-color: #adb5bd;
        }
        .ai-copy-btn:active {
            background-color: #dae0e5;
            box-shadow: inset 0 3px 5px rgba(0,0,0,.125);
        }
        @keyframes flash-green-outline {
            0% { outline: 2px solid transparent; outline-offset: 2px; }
            50% { outline: 4px solid #00FF15; outline-offset: 2px; }
            100% { outline: 2px solid transparent; outline-offset: 2px; }
        }
        .ai-button-flash-green {
            animation: flash-green-outline 1.5s infinite;
            border-color: #00FF15 !important;
        }
    `);
}

function addCopyButtons() {
    // This function now handles making elements clickable for copying instead of adding buttons
    const { fullName, companyName, projectName } = getProjectInfo();
    
    // Selectors for company and contact person
    const companyNameElement = document.querySelector('[data-id=project-show-company-link]') ||
                               document.querySelector('.info-item:nth-child(1) > div:nth-child(2)');
    const contactPersonElement = document.querySelector('.info-item:nth-child(2) > div:nth-child(2)');

    // Make Company Name clickable and large
    if (companyNameElement && !companyNameElement.dataset.copyAttached) {
        companyNameElement.innerHTML = `<span class="ai-clickable-info ai-large-text">${companyName}</span>`;
        companyNameElement.onclick = (e) => {
            e.preventDefault();
            navigator.clipboard.writeText(companyName);
            logToDebugColumn(`Copied company: ${companyName}`);
        };
        companyNameElement.dataset.copyAttached = 'true';
    }

    // Make Full Name clickable and large
    if (contactPersonElement && !contactPersonElement.dataset.copyAttached) {
        contactPersonElement.innerHTML = `<span class="ai-clickable-info ai-large-text">${fullName}</span>`;
        contactPersonElement.onclick = (e) => {
            e.preventDefault();
            navigator.clipboard.writeText(fullName);
            logToDebugColumn(`Copied name: ${fullName}`);
        };
        contactPersonElement.dataset.copyAttached = 'true';
    }

    // Make Project Name clickable (no size increase)
    const selectors = ['h2.mg-b-display-m', 'h1', '.project-title', '.title'];
    for (const selector of selectors) {
        const el = document.querySelector(selector);
        if (el && !el.dataset.copyAttached) {
            el.classList.add('ai-clickable-info');
            el.onclick = (e) => {
                e.preventDefault();
                navigator.clipboard.writeText(projectName);
                logToDebugColumn(`Copied project: ${projectName}`);
            };
            el.dataset.copyAttached = 'true';
            break;
        }
    }
}

function createWriteEmailButton() {
    const containers = getOrCreateButtonContainers();
    if (!containers || document.getElementById('ai-write-email-button')) return;

    const btn = document.createElement('button');
    btn.id = 'ai-write-email-button';
    btn.textContent = 'Write Email';
    btn.style = 'padding: 8px 15px; background-color: #6c757d; color: white; border: none; border-radius: 4px; cursor: pointer;';
    btn.addEventListener('click', () => {
        const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
        const { projectName } = getProjectInfo();
        const content = aiFoundEmailsDiv ? aiFoundEmailsDiv.innerText : "";
        const emailMatch = content.match(/[\w.-]+@[\w.-]+\.[\w.-]+/);
        const recipient = emailMatch ? emailMatch[0] : "";
        const projectUrl = window.location.href;

        logToDebugColumn(`Opening Thunderbird to write email for project: ${projectName || "Unknown"}...`);
        GM_xmlhttpRequest({
            method: "POST",
            url: "http://localhost:26389/writeEmail",
            headers: { "Content-Type": "application/json" },
            data: JSON.stringify({ recipient, projectName: projectName || "Project", projectUrl }),
            onload: (res) => {
                try {
                    const result = JSON.parse(res.responseText);
                    if (result.success) {
                        logToDebugColumn("Thunderbird compose window opened.");
                    } else {
                        logToDebugColumn(`Error opening Thunderbird: ${result.error}`);
                    }
                } catch (e) {
                    logToDebugColumn(`Error parsing response: ${e.message}`);
                }
            },
            onerror: (err) => logToDebugColumn(`Network error: ${err.statusText}`)
        });
    });
    containers.debug.appendChild(btn);
}

function highlightWriteEmailButton(success = true) {
    const btn = document.getElementById('ai-write-email-button');
    if (btn) {
        if (success) {
            btn.classList.add('ai-button-flash-green');
        } else {
            btn.classList.remove('ai-button-flash-green');
        }
    }
}

function autoEmailLogic() {
    if (document.body.dataset.autoLogicExecuted === 'true') return;
    
    if (window.location.href.includes('/project/')) {
        const { fullName, companyName } = getProjectInfo();
        
        // If data is not yet available, don't mark as executed, just return and wait for next observer trigger
        if (!fullName || !companyName || companyName === 'Copy') {
            return;
        }

        // Mark as executed IMMEDIATELY to prevent loops
        document.body.dataset.autoLogicExecuted = 'true';

        const pageText = document.body.innerText;
        const foundEmails = extractEmails(pageText);
        
        if (foundEmails.length > 0) {
            const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
            if (aiFoundEmailsDiv) {
                aiFoundEmailsDiv.innerHTML = foundEmails.join('<br>');
            }
            highlightWriteEmailButton(true);
        } else {
            logToDebugColumn('Auto: No email found on page, starting DB Lookup Contact...');
            autoDbLookupContact();
        }
    }
}

function autoDbLookupContact() {
    const { fullName } = getProjectInfo();
    const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
    
    GM_xmlhttpRequest({
        method: "POST",
        url: "http://localhost:26389/lookupContact",
        headers: { "Content-Type": "application/json" },
        data: JSON.stringify({ fullName }),
            onload: (res) => {
                try {
                    const result = JSON.parse(res.responseText);
                    if (result && result.PrimaryEmail) {
                        if (aiFoundEmailsDiv) {
                            aiFoundEmailsDiv.innerHTML = result.PrimaryEmail;
                        }
                        highlightWriteEmailButton(true);
                    } else {
                        if (aiFoundEmailsDiv) {
                            aiFoundEmailsDiv.innerHTML = 'Nothing found';
                        }
                        autoDbFindDomains();
                    }
                } catch (e) {
                logToDebugColumn(`Auto DB: Error parsing lookup response: ${e.message}`);
                autoDbFindDomains();
            }
        },
        onerror: (err) => {
            logToDebugColumn(`Auto DB: Network error in lookup: ${err.statusText}`);
            autoDbFindDomains();
        }
    });
}

function autoDbFindDomains() {
    const { companyName } = getProjectInfo();
    logToDebugColumn(`Auto DB: Finding domains for: ${companyName}...`);
    GM_xmlhttpRequest({
        method: "POST",
        url: "http://localhost:26389/findCompanyDomainDB",
        headers: { "Content-Type": "application/json" },
        data: JSON.stringify({ companyName }),
        onload: (res) => {
            autoDbStart();
        },
        onerror: (err) => {
            logToDebugColumn(`Auto DB: Domains lookup failed (${err.statusText}), starting DB Start...`);
            autoDbStart();
        }
    });
}

function autoDbStart() {
    const { companyName, fullName } = getProjectInfo();
    const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
    const verifyInput = document.getElementById('ai-verify-input');
    
    logToDebugColumn(`Auto DB: DB Start for ${companyName}...`);
    GM_xmlhttpRequest({
        method: "POST",
        url: "http://localhost:26389/dbStart",
        headers: { "Content-Type": "application/json" },
        data: JSON.stringify({ companyName, fullName }),
        onload: (res) => {
            try {
                const result = JSON.parse(res.responseText);
                if (aiFoundEmailsDiv) {
                    let emailsToDisplay = [];
                    if (result.emails && result.emails.length > 0) {
                        emailsToDisplay = emailsToDisplay.concat(result.emails);
                    }
                    if (result.patternMatches && result.patternMatches.length > 0) {
                        emailsToDisplay = emailsToDisplay.concat(result.patternMatches);
                    }
                    
                    if (emailsToDisplay.length > 0) {
                        aiFoundEmailsDiv.innerHTML = [...new Set(emailsToDisplay)].join('<br>');
                        highlightWriteEmailButton(true);
                    } else {
                        aiFoundEmailsDiv.innerHTML = 'Nothing found';
                    }
                }
                if (verifyInput && result.patternMatches) {
                    verifyInput.value = result.patternMatches.join('\n');
                }
            } catch (e) {
                logToDebugColumn(`Auto DB: Error in DB Start: ${e.message}`);
            }
        },
        onerror: (err) => logToDebugColumn(`Auto DB: Network error in DB Start: ${err.statusText}`)
    });
}

function runPageSpecificLogic() {
    const url = window.location.href;
    if (url.includes('/project/')) {
        const { fullName, companyName, projectName } = getProjectInfo();
        if (projectName) {
            GM_setValue('current_project_name', projectName);
        }

        if (fullName) {
            GM_setValue('current_contact_fullname', fullName);
        }
        if (companyName) {
            GM_setValue('current_company_name', companyName);
        }

        CreateFoundEmailsDiv();
        createGetEmailbutton();
        createDebugButton();
        createWriteEmailButton();
        createFindPatternButton();
        createGetEmailExamplesButton();
        createLookupContactButton();
        createFindDomainsDBButton();
        createFindDomainsGeminiButton();
        createDbStartButton();
        addCopyButtons();
        autoEmailLogic();
    }
    if (url.includes('it-projects.html')) {
        createFilterHeaderbutton();
        highlightVisitedCards();
    }
}

function createDbStartButton() {
    const containers = getOrCreateButtonContainers();
    if (!containers || document.getElementById('db-start-button')) return;

    const btn = document.createElement('button');
    btn.id = 'db-start-button';
    btn.textContent = 'DB: Start';
    btn.style = 'padding: 8px 15px; background-color: #28a745; color: white; border: none; border-radius: 4px; cursor: pointer;';
    btn.addEventListener('click', () => {
        const { companyName, fullName } = getProjectInfo();
        const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
        const verifyInput = document.getElementById('ai-verify-input');
        
        logToDebugColumn(`DB: Start - Searching for ${companyName}...`);
        GM_xmlhttpRequest({
            method: "POST",
            url: "http://localhost:26389/dbStart",
            headers: { "Content-Type": "application/json" },
            data: JSON.stringify({ companyName, fullName }),
            onload: (res) => {
                try {
                    const result = JSON.parse(res.responseText);
                    if (result.debug) {
                        logToDebugColumn(result.debug);
                    }
                    if (aiFoundEmailsDiv && result.emails) {
                        if (result.emails.length > 0) {
                            aiFoundEmailsDiv.innerHTML = result.emails.join('<br>');
                            highlightWriteEmailButton(true);
                        } else {
                            aiFoundEmailsDiv.innerHTML = 'Nothing found';
                        }
                    }
                    if (verifyInput && result.patternMatches) {
                        verifyInput.value = result.patternMatches.join('\n');
                    }
                } catch (e) {
                    logToDebugColumn(`Error parsing response: ${e.message}`);
                }
            },
            onerror: (err) => logToDebugColumn(`Network error: ${err.statusText}`)
        });
    });
    containers.db.appendChild(btn);
}

// --- Entry Point ---
(function () {
    'use strict';
    addGlobalStyles();
    let isRunning = false;

    function safeRun() {
        if (isRunning) return;
        isRunning = true;
        setTimeout(() => {
            try {
                runPageSpecificLogic();
            } finally {
                isRunning = false;
            }
        }, 100);
    }

    const observer = new MutationObserver(safeRun);
    observer.observe(document.body, { childList: true, subtree: true });

    // Run on various load events to ensure we catch it
    if (document.readyState === 'complete') {
        safeRun();
    } else {
        window.addEventListener('load', safeRun);
        document.addEventListener('DOMContentLoaded', safeRun);
    }
})();
