/* globals chrome, ace, js_beautify */
// Dependencies loaded via script tags in HTML

const editorUI = getUiElements(document);

let editor;
let fileId;

function updateSaveButtons(edited) {
    if (edited) {
        editorUI.fileSaveAndCloseBtn.style.color = "#ff0000";
        editorUI.fileSaveBtn.style.color = "#ff0000";
    } else {
        editorUI.fileSaveAndCloseBtn.style.color = "#000000";
        editorUI.fileSaveBtn.style.color = "#000000";
    }
}

function setEditorVal(str) {
    editor.off("change", updateSaveButtons);
    editor.setValue(str);
    editor.gotoLine(0, 0, false);
    editor.on("change", updateSaveButtons);
}

function editorGuessMode(fileName, file) {
    const data = extractMimeType(fileName, file);
    const mimeToEditorSyntax = {
        "text/javascript": "javascript",
        "text/html": "html",
        "text/css": "css",
        "text/xml": "xml"
    };
    const mode = mimeToEditorSyntax[data.mime] || "javascript";
    editorUI.syntaxSelect.value = mode;
    editor.getSession().setMode("ace/mode/" + mode);
}

function saveFile() {
    updateSaveButtons();
    saveDataAndSync({ [fileId]: editor.getValue() });
}

function saveFileAndClose() {
    saveFile();
    editorUI.editorOverlay.style.display = "none";
    editorUI.body.style.overflow = "auto";
}

function setupEditor() {
    editor = ace.edit("editor");
    editor.setTheme("ace/theme/monokai");
    editor.setShowPrintMargin(false);

    editor.on("change", updateSaveButtons);
    editor.commands.addCommand({
        name: "multiEdit",
        bindKey: {
            win: "Ctrl-D",
            mac: "Command-D"
        },
        exec: function(editor/*, line*/) {
            editor.selectMore(1);
        },
        readOnly: true
    });
    editor.commands.addCommand({
        name: "save",
        bindKey: {
            win: "Ctrl-S",
            mac: "Command-S"
        },
        exec: function(/*editor, line*/) {
            saveFile();
        },
        readOnly: true
    });
    editor.commands.addCommand({
        name: "saveAndClose",
        bindKey: {
            win: "Ctrl-Shift-S",
            mac: "Command-Shift-S"
        },
        exec: function(/*editor, line*/) {
            saveFileAndClose();
        },
        readOnly: true
    });
}

const openEditor = async (ruleId, match, isInjectFile) => {
    fileId = `f${ruleId}`;
    updateSaveButtons();
    editorUI.editorOverlay.style.display = "flex";
    editorUI.body.style.overflow = "hidden";
    if (!editor) {
        setupEditor();
    }
    match = match || "<Not defined yet>";
    editorUI.editLabel.textContent = isInjectFile ? "Editing file:" : "Editing file for match:";
    editorUI.matchContainer.textContent = match;

    const fileStr = (await chrome.storage.local.get(fileId))[fileId] || "";
    editorGuessMode(match, fileStr);

    if (chrome.devtools && isChrome()) {
        editorUI.loadSelect.style.display = "block";
        getTabResources((filteredList) => {
            editorUI.loadSelect.innerHTML = "<option value=''>Load content from resource...</option>";
            filteredList.forEach((url) => {
                const newOpt = createEl("option", { value: url });
                newOpt.textContent = shortenString(url, 250);
                editorUI.loadSelect.appendChild(newOpt);
            });
            editorUI.loadSelect.value = "";
        });
    } else {
        editorUI.loadSelect.style.display = "none";
    }

    setEditorVal(fileStr);
};

editorUI.fileSaveAndCloseBtn.addEventListener("click", saveFileAndClose);

editorUI.fileSaveBtn.addEventListener("click", saveFile);

editorUI.fileCancelBtn.addEventListener("click", () => {
    editorUI.editorOverlay.style.display = "none";
    editorUI.body.style.overflow = "auto";
});

editorUI.loadSelect.addEventListener("change", () => {
    const url = editorUI.loadSelect.value;
    editorUI.loadSelect.value = "";
    if (url) {
        fetch(url).then(d => d.text()).then(data => {
            console.log("!!!!!");
            setEditorVal(data);
            updateSaveButtons(true);
            editorGuessMode(url, data);
        }).catch(e => {
            console.error("Failed to fetch asset...", e);
        });
    }
});

editorUI.syntaxSelect.addEventListener("change", function() {
    editor.getSession().setMode("ace/mode/" + editorUI.syntaxSelect.value);
});

editorUI.findInEditor.addEventListener("click", function() {
    editor.execCommand("find");
});

editorUI.beautifyJS.addEventListener("click", function() {
    setEditorVal(js_beautify(editor.getValue()));
    updateSaveButtons(true);
});

if (navigator.userAgent.indexOf("Firefox") > -1 && !!chrome.devtools) {
    // Firefox is really broken with the "/" and "'" keys. They just dont work.
    // So try to fix them here.. wow.. just wow. I can't believe I'm fixing the ability to type.
    const brokenKeys = { "/": 1, "?": 1, "'": 1, '"': 1 };
    window.addEventListener("keydown", e => {
        const brokenKey = brokenKeys[e.key];
        const activeEl = document.activeElement;
        if (brokenKey && activeEl.className === "ace_text-input" && editor) {
            e.preventDefault();
            const cursorPosition = editor.getCursorPosition();
            editor.session.insert(cursorPosition, e.key);
        }
    });
}
