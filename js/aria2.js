import Utils from "./utils.js";
import Logger from "./logger.js";

const SOCKET_TIMEOUT = 8 * 1000;
const DEFAULT_ARIA2 = { name: "Aria2", rpcUrl: "http://localhost:6800/jsonrpc", secretKey: '' };

class Aria2 {
    static RequestId = 0;

    #isLocalhost;
    #messageHandlers;
    #pendingRequests;
    #socket;
    #online;
    #supportsWebSocket;
    #authHeader;
    #authRejected;

    /**
     * @param {object} Aria2 
     * @param {string} Aria2.name
     * @param {string} Aria2.rpcUrl 
     * @param {string} Aria2.secretKey
     * @param {string} [Aria2.username] HTTP basic auth username
     * @param {string} [Aria2.password] HTTP basic auth password
     */
    constructor(aria2 = DEFAULT_ARIA2) {
        // Keep basic auth credentials private so they never show up when the instance is logged
        const { username = '', password = '', ...remote } = aria2;
        Object.assign(this, remote);
        this.#authHeader = Utils.buildBasicAuthHeader(username, password);
        this.#authRejected = false;
        this.#isLocalhost = Utils.isLocalhost(this.rpcUrl);
        this.#messageHandlers = new Set();
        this.#pendingRequests = new Map(); // Used to manage pending RPC requests
        this.#socket = null;
        this.#online = false;
        this.#supportsWebSocket = true;
    }

    get sid() {
        return Aria2.RequestId++;
    }

    get isLocalhost() {
        return this.#isLocalhost;
    }

    /**
     * Whether a WebSocket is open or connecting, i.e. task events are (or will be) pushed by aria2.
     */
    get hasSocket() {
        return Boolean(this.#socket && this.#socket.readyState <= WebSocket.OPEN);
    }

    /**
     * Change the remote RPC URL, secretKey and basic auth credentials, closing any existing WebSocket connection.
     * @param {string} rpcUrl Aria2 RPC URL
     * @param {string} secretKey Aria2 RPC secretKey
     * @param {string} username HTTP basic auth username
     * @param {string} password HTTP basic auth password
     * @returns {Aria2} Returns this for chaining
     * @throws {Error} If rpcUrl is invalid
     */
    setRemote(name = "Aria2", rpcUrl, secretKey = '', username = '', password = '') {
        const authHeader = Utils.buildBasicAuthHeader(username, password);
        if (rpcUrl === this.rpcUrl && secretKey === this.secretKey && authHeader === this.#authHeader)
            return this;
        if (Utils.validateRpcUrl(rpcUrl) === 'INVALID') {
            throw new Error(`Invalid RPC URL for ${name}: ${rpcUrl}`);
        }
        this.closeSocket();
        this.#isLocalhost = Utils.isLocalhost(rpcUrl);
        this.#authHeader = authHeader;
        this.#authRejected = false;
        Object.assign(this, { name, rpcUrl, secretKey });
        return this;
    }

    /**
     * Open the WebSocket connection and register global event listeners.
     */
    openSocket() {
        // A browser WebSocket handshake cannot carry an Authorization header, so use HTTP only
        if (!this.#supportsWebSocket || this.#authHeader) return;

        let url = this.rpcUrl;
        url = url.replace(/^http/, "ws");
        if (this.#socket && this.#socket.url === url && this.#socket.readyState <= WebSocket.OPEN)
            return this.#socket;

        try {
            this.#socket = new WebSocket(url);

            this.#socket.addEventListener('open', (event) => {
                this.#online = true;
            });

            // Register a global message event listener to handle all RPC responses and subscription messages.
            this.#socket.addEventListener('message', this.#onMessage.bind(this));

            // Error event: notify all pending requests about the error.
            this.#socket.addEventListener('error', (event) => {
                this.#pendingRequests.forEach(({ reject }) => {
                    reject(new Error("WebSocket encountered an error"));
                });
                this.#pendingRequests.clear();
                if (this.#online) {
                    this.#supportsWebSocket = false
                    console.warn(`Failed to connect to ${this.name} via WebSocket. Task notification will not be received.`);
                }
            });

            // Close event: also notify all pending requests.
            this.#socket.addEventListener('close', (event) => {
                this.#pendingRequests.forEach(({ reject }) => {
                    reject(new Error("WebSocket closed"));
                });
                this.#pendingRequests.clear();
                this.#socket = null;
            });
        } catch (error) {
            Logger.error(error.message);
        }
        return this.#socket;
    }

    /**
     * Close the WebSocket connection.
     */
    closeSocket() {
        if (this.#socket) {
            this.#socket.close();
            this.#socket = null;
        }
        this.#supportsWebSocket = true;
    }

    /**
     * Global message handler that dispatches messages to the corresponding pending requests
     * and to all registered external message handlers.
     * @param {MessageEvent} event 
     */
    #onMessage(event) {
        let message = null;
        try {
            message = JSON.parse(event.data);
            message.source = this;
        } catch (error) {
            Logger.error(`${this.name} received invalid message: ${event.data}`, error);
            return;
        }

        // If the message includes an id, check if it corresponds to a pending request.
        if (message.id !== undefined && this.#pendingRequests.has(message.id)) {
            const { resolve } = this.#pendingRequests.get(message.id);
            resolve(message);
            this.#pendingRequests.delete(message.id);
        }

        // Dispatch the message to all registered message handlers.
        for (const handler of this.#messageHandlers) {
            try {
                handler(message);
            } catch (error) {
                Logger.error(`${this.name} message handler error:`, error);
                // Continue processing other handlers despite the error
            }
        }
    }

    /**
     * Register a message handler.
     * @param {function} messageHandler 
     */
    regMessageHandler(messageHandler) {
        if (typeof messageHandler !== 'function') {
            throw new Error("Invalid aria2 message handler");
        }
        this.#messageHandlers.add(messageHandler);
    }

    /**
     * Unregister a message handler.
     * @param {function} messageHandler 
     */
    unRegMessageHandler(messageHandler) {
        if (typeof messageHandler !== 'function') {
            throw new Error("Invalid aria2 message handler");
        }
        this.#messageHandlers.delete(messageHandler);
    }

    /**
     * Internal method to send an RPC request (supports both WebSocket and HTTP fetch).
     * @param {object} request Request object containing id, url, and payload.
     * @returns {Promise}
     */
    async #doRPC(request) {
        // Prefer using WebSocket if it is open.
        if (this.#socket && this.#socket.readyState === WebSocket.OPEN) {
            return new Promise((resolve, reject) => {
                // Add the request to the pending queue.
                this.#pendingRequests.set(request.id, { resolve, reject });
                try {
                    this.#socket.send(request.payload);
                } catch (error) {
                    this.#pendingRequests.delete(request.id);
                    return reject(error);
                }
                // Set a timeout (e.g., 8 seconds) for the RPC request.
                setTimeout(() => {
                    if (this.#pendingRequests.has(request.id)) {
                        this.#pendingRequests.delete(request.id);
                        reject(new Error("RPC request timeout"));
                    }
                }, SOCKET_TIMEOUT);
            });
        } else { // Use HTTP fetch as a fallback.
            // Do not retry credentials the server already rejected: repeated 401s can get the client IP banned
            if (this.#authRejected) {
                return Promise.reject(new Error(`HTTP 401 Unauthorized: basic auth rejected by ${this.name}`));
            }

            let url = request.url;
            url = url.replace(/^ws/, "http");

            const headers = {
                "Accept": "application/json",
                "Content-Type": "application/json"
            };
            if (this.#authHeader) {
                headers["Authorization"] = this.#authHeader;
            }

            const controller = new AbortController();
            const { signal } = controller;
            const timeoutId = setTimeout(() => controller.abort(), SOCKET_TIMEOUT);

            try {
                const response = await fetch(url, {
                    method: "POST",
                    body: request.payload,
                    headers,
                    signal
                });
                clearTimeout(timeoutId);
                if (response.status === 401 && this.#authHeader) {
                    this.#authRejected = true;
                    throw new Error(`HTTP 401 Unauthorized: basic auth rejected by ${this.name}`);
                }
                this.#online = true;
                return await response.json();
            } catch (error) {
                clearTimeout(timeoutId);
                if (error.name === 'AbortError') {
                    Logger.error(`Abort Request to ${this.name}: net::ERR_CONNECTION_TIMED_OUT`);
                }
                // Fetching error usually means aria2 is offline.
                this.#online = false;
                this.#supportsWebSocket = true;
                return Promise.reject(error);
            }
        }
    }

    /**
     * Build the RPC request payload.
     * @param {string} method Aria2 RPC method.
     * @param  {...any} params Parameter list.
     * @returns {object} Request object containing id, url, and payload.
     * @throws {Error} If method is invalid
     */
    #buildRequest(method, ...params) {
        if (!method || typeof method !== 'string') {
            throw new Error("Invalid RPC method: method must be a non-empty string");
        }

        // Validate method format - should start with "aria2."
        if (!method.startsWith("aria2.")) {
            throw new Error(`Invalid RPC method: ${method}. Method should start with "aria2."`);
        }

        const id = this.sid;
        const request = { id, url: this.rpcUrl, payload: '' };

        if (this.secretKey) {
            params.unshift("token:" + this.secretKey);
        }

        request.payload = JSON.stringify({
            jsonrpc: "2.0",
            method: method,
            id: id,
            params: params
        });

        return request;
    }

    /**
     * Add a download task.
     * @param {string|string[]} uris Download URL or an array of URLs.
     * @param {object} options Options for the download task.
     */
    addUri(uris, options) {
        if (!Array.isArray(uris)) uris = [uris];
        const request = this.#buildRequest("aria2.addUri", uris, options);
        return this.#doRPC(request);
    }

    /**
     * Get the global status.
     */
    getGlobalStat() {
        const request = this.#buildRequest("aria2.getGlobalStat");
        return this.#doRPC(request);
    }

    /**
     * Get the file list for a task.
     * @param {string} gid Task gid.
     */
    getFiles(gid) {
        const request = this.#buildRequest("aria2.getFiles", gid);
        return this.#doRPC(request);
    }

    /**
     * Get the status of a task.
     * @param {string} gid Task gid.
     * @param {string[]} keys Status keys (optional).
     */
    tellStatus(gid, keys) {
        const request = (Array.isArray(keys) && keys.length > 0)
            ? this.#buildRequest("aria2.tellStatus", gid, keys)
            : this.#buildRequest("aria2.tellStatus", gid);
        return this.#doRPC(request);
    }

    /**
     * Get the active tasks.
     * @param {string[]} keys Status keys (optional).
     */
    tellActive(keys) {
        const request = (Array.isArray(keys) && keys.length > 0)
            ? this.#buildRequest("aria2.tellActive", keys)
            : this.#buildRequest("aria2.tellActive");
        return this.#doRPC(request);
    }

    /**
     * Get the stopped tasks. A negative offset counts from the newest task, in reversed order.
     * @param {number} offset Offset in the stopped task list.
     * @param {number} num Number of tasks.
     * @param {string[]} keys Status keys (optional).
     */
    tellStopped(offset, num, keys) {
        const request = (Array.isArray(keys) && keys.length > 0)
            ? this.#buildRequest("aria2.tellStopped", offset, num, keys)
            : this.#buildRequest("aria2.tellStopped", offset, num);
        return this.#doRPC(request);
    }

    /**
     * Change the global options.
     * @param {object} options Global options.
     */
    setGlobalOptions(options) {
        const request = this.#buildRequest("aria2.changeGlobalOption", options);
        return this.#doRPC(request);
    }
}

export default Aria2;
