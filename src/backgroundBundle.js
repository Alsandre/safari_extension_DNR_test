/* globals chrome */
// ==== globMatchToDNRRegex.js ====
// Convert a glob-style "from" + "to" pair into a DNR-safe regex + substitution.
// Keeps capture groups only when the replacement actually uses them.
const replaceStartingAt = (str, replaceMatch, replaceWith, idx) => {
    return (
        str.substring(0, idx) +
        str.substring(idx).replace(replaceMatch, replaceWith)
    );
};

const globMatchToDNRRegex = (globStr, replaceStr = "") => {
    const escapedGlobStr = globStr.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
    const escapedReplaceStr = replaceStr.replace(/[\\]/g, "\\$&");

    const replaceStars = escapedReplaceStr.match(/(\*+)/g) || [];
    const replaceStarsCounts = {};
    replaceStars.forEach((s) => {
        const n = s.length;
        replaceStarsCounts[n] = (replaceStarsCounts[n] || 0) + 1;
    });

    const captureGroups = {};
    let captureGroupIdx = 1;
    let newMatchStr = escapedGlobStr;
    let lastMatchLocation = 0;
    const globStars = escapedGlobStr.match(/(\*+)/g) || [];
    globStars.forEach((globStar) => {
        const numStars = globStar.length;
        let replaceWith = ".*";
        if (replaceStarsCounts[numStars] && captureGroupIdx < 10) {
            replaceStarsCounts[numStars]--;
            (captureGroups[numStars] = captureGroups[numStars] || []).push(
                captureGroupIdx++
            );
            replaceWith = "(.*)";
        }
        const newLastMatchLocation =
            newMatchStr.indexOf(globStar, lastMatchLocation) +
            replaceWith.length;
        newMatchStr = replaceStartingAt(
            newMatchStr,
            globStar,
            replaceWith,
            lastMatchLocation
        );
        lastMatchLocation = newLastMatchLocation;
    });

    lastMatchLocation = 0;
    let newReplaceStr = escapedReplaceStr;
    replaceStars.forEach((replaceStar) => {
        const numStars = replaceStar.length;
        const captureGroup = captureGroups[numStars] || [];
        const captureIndex = captureGroup.shift();
        let replaceWith = "*".repeat(numStars);
        if (captureIndex) replaceWith = `\\${captureIndex}`;
        const newLastMatchLocation =
            newReplaceStr.indexOf(replaceStar, lastMatchLocation) +
            replaceWith.length;
        newReplaceStr = replaceStartingAt(
            newReplaceStr,
            replaceStar,
            replaceWith,
            lastMatchLocation
        );
        lastMatchLocation = newLastMatchLocation;
    });

    return { match: newMatchStr, replace: newReplaceStr };
};

// ==== netRequestRules.js ====
// Only URL->URL redirects using DNR. No file/data:, no headers, no injections.
const allResourceTypes = [
    "main_frame",
    "sub_frame",
    "stylesheet",
    "script",
    "image",
    "font",
    "object",
    "xmlhttprequest",
    "ping",
    "csp_report",
    "media",
    "websocket",
    "other",
];

const transformMatchReplace = (match = "", replace = "") => {
    const trimMatch = (match || "").trim();
    if (
        trimMatch.length > 2 &&
        trimMatch[0] === "/" &&
        trimMatch[trimMatch.length - 1] === "/"
    ) {
        // Slash-delimited regex provided by user; accept as-is (minus slashes).
        return { match: trimMatch.slice(1, -1), replace };
    }
    const result = globMatchToDNRRegex(match, replace);
    result.match = `^${result.match}$`;
    return result;
};

// Quick test for whether replacement needs backrefs like \1.
// Safari 15 may be fussier with regexSubstitution; if backrefs detected and rule fails,
// we’ll surface a clear error.
const replaceNeedsBackrefs = (s) => /\\[1-9]/.test(s);

const setupNetRequestRules = (
    group = {},
    deletedRuleIds = [],
    ruleErrors = {}
) => {
    if (!chrome.declarativeNetRequest) {
        console.warn(
            "declarativeNetRequest API not available. URL redirects will not work on this Safari version."
        );
        return Promise.resolve(ruleErrors);
    }

    const allRuleIds = [];
    const ruleIdToRule = {};
    const rules = group.rules || [];
    rules.forEach((rule) => {
        ruleIdToRule[rule.id] = rule;
        allRuleIds.push(rule.id);
    });

    const removeRuleIds = allRuleIds.concat(deletedRuleIds);
    const newRules = [];

    if (group.on) {
        rules.forEach((rule, idx) => {
            const priority = 10 + rules.length - idx;
            if (rule.on && !ruleErrors[rule.id]) {
                // We only support "normalOverride" (URL->URL) here.
                if (
                    rule.type === "normalOverride" &&
                    rule.match &&
                    typeof rule.replace === "string"
                ) {
                    const { match, replace } = transformMatchReplace(
                        rule.match,
                        rule.replace
                    );
                    // Prefer regexSubstitution so we can support captures.
                    const redirect = replaceNeedsBackrefs(replace)
                        ? { regexSubstitution: replace }
                        : { regexSubstitution: replace }; // even if no backrefs, keeps one path

                    newRules.push({
                        id: rule.id,
                        priority,
                        action: { type: "redirect", redirect },
                        condition: {
                            resourceTypes: allResourceTypes,
                            regexFilter: match,
                        },
                    });
                }
            }
        });
    }

    return chrome.declarativeNetRequest
        .updateDynamicRules({ removeRuleIds, addRules: newRules })
        .then(() => ruleErrors)
        .catch((e) => {
            console.error("FAILED TO UPDATE RULES!", e);
            // Try to attribute a specific rule id and produce a friendlier message.
            const message = e && e.message ? String(e.message) : "";
            const parts = message.split("Rule with id ");
            if (parts && parts.length > 1) {
                const badId = parseInt(parts[1], 10);
                let errorMessage = message;

                if (message.includes("regexSubstitution")) {
                    errorMessage =
                        "Destination uses capture groups not supported by this Safari. Try a simpler replacement (no \\1 etc.).";
                } else if (message.includes("regexFilter")) {
                    errorMessage =
                        "Your source pattern is an invalid/unsupported regex for Safari (RE2).";
                }

                ruleErrors[badId] = errorMessage;
                // Remove the failing rule and keep going so others still apply.
                return setupNetRequestRules(
                    group,
                    deletedRuleIds.concat([badId]),
                    ruleErrors
                );
            }
            return ruleErrors;
        });
};

// ==== background.js (SERVICE WORKER) ====
// Only: storage sync, dynamic rules update trigger, and a small badge (guarded).

let allRuleGroups = [];

// Badge is optional; guard in case Safari 15 is fussy.
const updateBadge = async () => {
    try {
        if (!chrome.action || !chrome.action.setBadgeText) return;
        const existingData = await chrome.storage.local.get({ ruleGroups: [] });
        const activeGroupsCount = existingData.ruleGroups.filter(
            (g) => g.on === true
        ).length;
        await chrome.action.setBadgeText({
            text: activeGroupsCount > 0 ? String(activeGroupsCount) : "",
        });
        if (chrome.action.setBadgeBackgroundColor && activeGroupsCount > 0) {
            await chrome.action.setBadgeBackgroundColor({ color: "#22c55e" });
        }
    } catch (err) {
        console.warn("Badge update failed (non-fatal):", err);
    }
};

const reloadData = async () => {
    const existingData = await chrome.storage.local.get({ ruleGroups: [] });
    allRuleGroups = existingData.ruleGroups;
    updateBadge();
};
reloadData();

const actions = {
    // Re-sync rules for the active group selection in storage.
    async sync() {
        await reloadData();
        await updateBadge();

        // Apply DNR rules for all groups collectively (enabled only).
        const enabledGroups = allRuleGroups.filter((g) => g.on);
        const merged = { on: true, rules: [] };
        enabledGroups.forEach(
            (g) => (merged.rules = merged.rules.concat(g.rules || []))
        );
        await setupNetRequestRules(merged);
    },
};

chrome.runtime.onMessage.addListener(async (request, sender, sendResponse) => {
    let sent = false;
    const reply = (...args) => {
        sent = true;
        sendResponse(...args);
    };
    const action = actions[request.action];
    if (action) {
        await action(request, sender, reply);
        if (!sent) sendResponse();
        return true; // keep the message channel open
    }
    console.error(`No action named ${request.action}`);
});

// Keep badge in sync with storage toggles (no rule updates unless you call actions.sync).
chrome.storage.onChanged.addListener((changes, namespace) => {
    if (namespace === "local" && changes.ruleGroups) updateBadge();
    // You can choose to auto-apply rules here instead of requiring actions.sync:
    // if (namespace === "local" && changes.ruleGroups) actions.sync();
});

console.log("Service Worker loaded (URL→URL redirects only).");
