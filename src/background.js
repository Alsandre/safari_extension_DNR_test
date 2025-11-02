/* globals chrome */
importScripts("./netRequestRules.js");

let allRuleGroups = [];

// Update badge to show count of active groups
const updateBadge = async () => {
    try {
        const existingData = await chrome.storage.local.get({ ruleGroups: [] });
        const activeGroupsCount = existingData.ruleGroups.filter(group => group.on === true).length;
        
        if (activeGroupsCount > 0) {
            // Show green badge with count of active groups
            await chrome.action.setBadgeText({ text: String(activeGroupsCount) });
            await chrome.action.setBadgeBackgroundColor({ color: '#22c55e' }); // Green
        } else {
            // No active groups - clear badge
            await chrome.action.setBadgeText({ text: '' });
        }
    } catch (error) {
        console.error('Failed to update badge:', error);
    }
};

const reloadData = async () => {
    const existingData = await chrome.storage.local.get({ ruleGroups: [] });
    allRuleGroups = existingData.ruleGroups;
    updateBadge();
};
reloadData();


const actions = {
    sync: () => {
        reloadData();
        updateBadge();
    }
};

chrome.runtime.onMessage.addListener(async (request, sender, sendResponse) => {
    // console.log("BG ON MESSAGE!", request);
    let sentResponse = false;
    const mySendResponse = (...args) => {
        sentResponse = true;
        sendResponse(...args);
    };
    const action = actions[request.action];
    if (action) {
        await action(request, sender, mySendResponse);
        if (!sentResponse) {
            sendResponse();
        }
        // !!!Important!!! Need to return true for sendResponse to work.
        return true;
    }
    console.error(`BG message handler: No action named ${request.action}`);
});

// chrome.action.onClicked.addListener(function() {
//     // open or focus options page.
//     const optionsUrl = chrome.runtime.getURL("src/devtoolstab.html");
//     chrome.tabs.query({}, function(extensionTabs) {
//         let found = false;
//         for (let i = 0, len = extensionTabs.length; i < len; i++) {
//             if (optionsUrl === extensionTabs[i].url) {
//                 found = true;
//                 chrome.tabs.update(extensionTabs[i].id, {selected: true});
//                 break;
//             }
//         }
//         if (found === false) {
//             chrome.tabs.create({url: optionsUrl});
//         }
//     });
// });

// Listen for storage changes to update badge
chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === 'local' && changes.ruleGroups) {
        updateBadge();
    }
});

console.log("hi bg9");

// eslint-disable-next-line no-unused-vars
const urlMatches = (matchStr, url) => {
    const result = transformMatchReplace(matchStr);
    let regex;
    try {
        regex = new RegExp(result.match);
    } catch {}
    return regex && regex.test(url);
};

// TODO: This code will probably get me denied
chrome.webNavigation.onCommitted.addListener((details) => {
    allRuleGroups.forEach((ruleGroup) => {
        if (ruleGroup.on) {
            const rules = ruleGroup.rules || [];
            rules.forEach((rule) => {
                if (rule.on && rule.type === "fileInject" && urlMatches(rule.match, details.url)) {
                    if (rule.fileType === "js") {
                        chrome.scripting.executeScript({
                            target: { tabId: details.tabId, frameIds: [details.frameId] },
                            // injectImmediately: true,
                            func: code => {
                                const el = document.createElement('script');
                                el.textContent = code;
                                document.head.appendChild(el);
                                el.remove();
                            },
                            args: [rule.file],
                            world: 'MAIN',
                        });
                    } else if (rule.fileType === 'css') {
                        chrome.scripting.insertCSS({
                            target: { tabId: details.tabId },
                            css: rule.file,
                            origin: "USER"
                        });
                    }
                }
            });
        }
    });
});
