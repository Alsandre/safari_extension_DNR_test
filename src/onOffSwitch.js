const createOnOffSwitch = () => {
    const onOffSwitchTemplate = document.getElementById("onOffSwitchTemplate");
    return document.importNode(onOffSwitchTemplate.content, true);
};

// Globally available when loaded via importScripts
// (no export needed)
