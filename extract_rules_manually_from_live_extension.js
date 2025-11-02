// Run this script in the browser console to export your rules manually
// Steps:
// 1. Open the extension's options page or devtools tab
// 2. Press F12 to open browser console
// 3. Paste this entire script and press Enter
// 4. Your rules will be downloaded as a JSON file

(async function exportRulesManually() {
    try {
        // Get all rule groups
        const existingData = await chrome.storage.local.get({ ruleGroups: [] });
        const toExport = { v: 2, data: [] };
        
        // Get all file data for file rules
        toExport.data = await Promise.all(existingData.ruleGroups.map(async ruleGroup => {
            const fileIds = {};
            let hasFileRule = false;
            
            ruleGroup.rules.forEach(rule => {
                if (rule.type === "fileOverride" || rule.type === "fileInject") {
                    fileIds[`f${rule.id}`] = "";
                    hasFileRule = true;
                }
            });
            
            let files = {};
            if (hasFileRule) {
                files = await chrome.storage.local.get(fileIds);
            }
            
            // Create a copy of the rule group with file contents
            const exportGroup = JSON.parse(JSON.stringify(ruleGroup));
            
            // Convert matchUrl to name for MV3 compatibility
            if (exportGroup.matchUrl !== undefined && exportGroup.name === undefined) {
                exportGroup.name = exportGroup.matchUrl;
                delete exportGroup.matchUrl;
            }
            
            exportGroup.rules.forEach(rule => {
                if (rule.type === "fileOverride" || rule.type === "fileInject") {
                    rule.file = files[`f${rule.id}`] || "";
                }
            });
            
            return exportGroup;
        }));
        
        // Convert to JSON and download
        const json = JSON.stringify(toExport, null, 2);
        const blob = new Blob([json], {type: "application/json"});
        const downloadLink = document.createElement("a");
        downloadLink.download = "resource_override_rules_backup.json";
        downloadLink.href = window.URL.createObjectURL(blob);
        downloadLink.click();
        
        console.log("✅ Rules exported successfully!");
        console.log("Found", existingData.ruleGroups.length, "rule groups");
        
    } catch (error) {
        console.error("❌ Export failed:", error);
    }
})();

