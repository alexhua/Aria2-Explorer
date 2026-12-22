// Debug mode flag - set to true to enable console logging
export const DEBUG = false;

export const DefaultAriaNgOptions = {
    language: 'TBD',
    theme: 'system',
    title: '${downspeed}, ${upspeed} - ${title}',
    titleRefreshInterval: 3000,
    browserNotification: false,
    browserNotificationSound: true,
    browserNotificationFrequency: 'unlimited',
    rpcAlias: 'Aria2',
    rpcHost: 'localhost',
    rpcPort: '6800',
    rpcInterface: 'jsonrpc',
    protocol: 'http',
    httpMethod: 'POST',
    rpcRequestHeaders: '',
    saveRpcOptions: true,
    rpcOptions: {},
    secret: '',
    extendRpcServers: [],
    webSocketReconnectInterval: 5000,
    globalStatRefreshInterval: 1000,
    downloadTaskRefreshInterval: 1000,
    keyboardShortcuts: false,
    swipeGesture: true,
    dragAndDropTasks: true,
    rpcListDisplayOrder: 'recentlyUsed',
    afterCreatingNewTask: 'task-list',
    removeOldTaskAfterRetrying: true,
    confirmTaskRemoval: true,
    includePrefixWhenCopyingFromTaskDetails: false,
    showPiecesInfoInTaskDetailPage: 'le10240',
    afterRetryingTask: 'task-list-default',
    pauseAfterRetry: false,
    taskListIndependentDisplayOrder: true,
    displayOrder: 'default:asc',
    downloadingTaskListPageDisplayOrder: 'default:asc',
    waitingTaskListPageDisplayOrder: 'default:asc',
    stoppedTaskListPageDisplayOrder: 'default:asc',
    fileListDisplayOrder: 'default:asc',
    peerListDisplayOrder: 'default:asc'
}

export const DefaultConfigs = {
    ariaNgOptions: DefaultAriaNgOptions,
    contextMenus: true,
    askBeforeExport: false,
    exportAll: true,
    integration: true,
    fileSize: 100,
    checkClick: false,
    askBeforeDownload: false,
    allowExternalRequest: false,
    monitorAria2: false,
    monitorAll: false,
    keepAwake: false,
    badgeText: true,
    allowNotification: true,
    keepSilent: false,
    captureMagnet: false,
    sniffStream: false,
    remindCaptureTip: true,
    rpcList: [
        { "name": "Aria2", "url": "http://localhost:6800/jsonrpc", "pattern": "" },
        { "name": "Stream", "url": "http://localhost:6900/jsonrpc", "pattern": "" }
    ],
    webUIOpenStyle: "window",   // window, popup, tab, sidePanel
    uiWindowBounds: null,       // { left, top, width, height } - persisted popup window geometry
    windowBlurClose: false,
    iconOffStyle: "Dusk",   // Dusk, Dark, Grey
    colorModeId: 2,
    allowedSites: [],
    blockedSites: [],
    allowedExts: [],
    blockedExts: []
};

export default DefaultConfigs;
