chrome.storage.local.get('colorModeId').then(({ colorModeId = 2 }) => {
    const darkMode = colorModeId === 1 ||
        (colorModeId === 2 && (window.matchMedia('(prefers-color-scheme: dark)').matches || chrome.extension.inIncognitoContext));
    if (darkMode) {
        document.documentElement.classList.add('dark-mode');
    }
});