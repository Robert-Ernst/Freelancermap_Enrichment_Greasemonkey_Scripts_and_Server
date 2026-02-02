// ==UserScript==
// @name         Freelancermap.com highlight
// @namespace    Robert-Ernst
// @version      2026-01-30
// @description  Do some email extraction logic on freelancermap.com
// @copyright    WTFPL
// @license      WTFPL
// @source       https://github.com/Robert-Ernst/Tampermonkey_Userscripts/blob/main/freelancermap_highlights.js
// @match        https://www.freelancermap.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=https://www.freelancermap.com
// @grant        GM_setValue
// @grant        GM_getValue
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

// --- Helper Functions ---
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

    const pageText = document.body.innerText;
    const foundEmails = extractEmails(pageText);

    const emailsDiv = document.createElement('div');
    emailsDiv.id = 'ai-emails-div';
    emailsDiv.style = 'width: 100%; margin-top: 20px; padding: 15px 0; border-top: 1px solid #eee; clear: both;';
    emailsDiv.innerHTML = `
        <div class="project-body-info-title mg-b-text-label-highlight">Found Emails</div>
        <div>${foundEmails.length > 0 ? foundEmails.join('<br>') : 'No emails found on page'}</div>
    `;
    const aiFoundEmailsDiv = document.createElement('div');
    aiFoundEmailsDiv.id = 'ai-found-emails';
    emailsDiv.appendChild(aiFoundEmailsDiv);
    targetElement.insertAdjacentElement('afterend', emailsDiv);
}

function createGetEmailbutton() {
    const projectBodyInfo = document.querySelector('.project-body-info');
    if (!projectBodyInfo || document.getElementById('ai-get-email-button')) return;

    const contactPersonElement = document.querySelector('.info-item:nth-child(2) > div:nth-child(2)');
    const companyNameElement = document.querySelector('.info-item:nth-child(1) > div:nth-child(2)');
    const fullName = contactPersonElement ? contactPersonElement.innerText.trim() : '';
    const companyName = companyNameElement ? companyNameElement.innerText.trim() : '';

    const getEmailButton = document.createElement('button');
    getEmailButton.id = 'ai-get-email-button';
    getEmailButton.textContent = 'Get email (AI)';
    getEmailButton.style = 'margin-top: 10px; padding: 8px 15px; background-color: #007bff; color: white; border: none; border-radius: 4px; cursor: pointer; margin-right: 10px;';
    getEmailButton.addEventListener('click', async () => {
        const aiFoundEmailsDiv = document.getElementById('ai-found-emails');
        GM_xmlhttpRequest({
            method: "POST",
            url: "http://localhost:26389/fromFreelancerMapTampermonkeyButton",
            headers: { "Content-Type": "application/json" },
            data: JSON.stringify({ fullName, companyName }),
            onload: function (response) {
                try {
                    const result = JSON.parse(response.responseText);
                    if (aiFoundEmailsDiv) {
                        if (result && result.length > 0) {
                            aiFoundEmailsDiv.innerHTML = 'AI Found: ' + result.join('<br>');
                        } else {
                            aiFoundEmailsDiv.innerHTML = 'AI Found: No email found.';
                        }
                    }
                } catch (e) {
                    console.error('Error parsing AI response:', e);
                }
            }
        });
    });
    projectBodyInfo.appendChild(getEmailButton);
}

function createDebugButton() {
    const projectBodyInfo = document.querySelector('.project-body-info');
    if (!projectBodyInfo || document.getElementById('ai-debug-button')) return;

    const contactPersonElement = document.querySelector('.info-item:nth-child(2) > div:nth-child(2)');
    const companyNameElement = document.querySelector('.info-item:nth-child(1) > div:nth-child(2)');
    const fullName = contactPersonElement ? contactPersonElement.innerText.trim() : '';
    const companyName = companyNameElement ? companyNameElement.innerText.trim() : '';

    const debugButton = document.createElement('button');
    debugButton.id = 'ai-debug-button';
    debugButton.textContent = 'Debug (AI)';
    debugButton.style = 'margin-top: 10px; padding: 8px 15px; background-color: #6c757d; color: white; border: none; border-radius: 4px; cursor: pointer;';
    debugButton.addEventListener('click', () => console.log('Debug:', fullName, companyName));
    projectBodyInfo.appendChild(debugButton);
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

function runPageSpecificLogic() {
    const url = window.location.href;
    if (url.includes('/project/')) {
        createGetEmailbutton();
        createDebugButton();
        CreateFoundEmailsDiv();
    }
    if (url.includes('it-projects.html')) {
        createFilterHeaderbutton();
        highlightVisitedCards();
    }
}

// --- Entry Point ---
(function () {
    'use strict';

    const observer = new MutationObserver(() => {
        runPageSpecificLogic();
    });

    observer.observe(document.body, { childList: true, subtree: true });
    runPageSpecificLogic();
})();