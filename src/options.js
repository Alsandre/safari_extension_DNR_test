/* global chrome */
// Dependencies loaded via script tags in HTML

const updateOptions = async () => {
    const options = await chrome.storage.local.get({ optionDevTools: true });
    document.getElementById("showDevTools").checked = options.optionDevTools;
};

const initOptions = () => {
    const ui = getUiElements(document);

    window.addEventListener("click", (e) => {
        const target = e.target;
        if (target.id === "optionsBtn") {
            ui.optionsPopOver.style.display = ui.optionsPopOver.style.display === "block" ? "none" : "block";
            ui.helpOverlay.style.display = "none";
        } else {
            if (!target.closest("#optionsPopOver")) {
                ui.optionsPopOver.style.display = "none";
            }
        }
    });

    ui.showDevTools.addEventListener("click", async () => {
        chrome.storage.local.set({
            optionDevTools: ui.showDevTools.checked,
        });
    });

    ui.saveRulesLink.addEventListener("click", async (e) => {
        e.preventDefault();
        const data = await exportData();
        const json = JSON.stringify(data);
        const blob = new Blob([json], {type: "text/plain"});
        const downloadLink = document.createElement("a");
        downloadLink.download = "resource_override_rules.json";
        downloadLink.href = window.URL.createObjectURL(blob);
        downloadLink.click();
        ui.optionsPopOver.style.display = "none";
    });


    ui.loadRulesLink.addEventListener("click", (e) => {
        e.preventDefault();
        ui.loadRulesInput.click();
        ui.optionsPopOver.style.display = "none";
    });

    ui.loadRulesInput.addEventListener("change", () => {
        const reader = new FileReader();
        reader.onload = async function() {
            const text = reader.result;
            try {
                const importedObj = JSON.parse(text);
                await importData(importedObj.data);
                // Reload the page to show imported rules
                window.location.reload();
            } catch (e) {
                showToast("Load Failed: Invalid JSON in file.");
            }
        };
        reader.readAsText(ui.loadRulesInput.files[0]);
        ui.loadRulesInput.value = "";
    });

    ui.clearAllRulesLink.addEventListener("click", async (e) => {
        e.preventDefault();
        if (confirm("Are you sure you want to delete ALL rules? This cannot be undone!")) {
            // Get all existing rule groups to find file IDs
            const existingData = await chrome.storage.local.get({ ruleGroups: [] });
            const fileIds = [];
            
            // Collect all file IDs from file rules
            existingData.ruleGroups.forEach(group => {
                group.rules.forEach(rule => {
                    if (rule.type === "fileOverride" || rule.type === "fileInject") {
                        fileIds.push(`f${rule.id}`);
                    }
                });
            });
            
            // Remove all file data and rule groups
            if (fileIds.length > 0) {
                await chrome.storage.local.remove(fileIds);
            }
            await chrome.storage.local.set({ ruleGroups: [] });
            
            showToast("All rules cleared!");
            ui.optionsPopOver.style.display = "none";
            
            // Reload to show empty state
            setTimeout(() => {
                window.location.reload();
            }, 500);
        }
    });
};

// Globally available when loaded via script tag
