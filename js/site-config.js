export const SUPPORT_EMAIL = 'support@aria2e.com';

export const ENVIRONMENTS = Object.freeze({
    production: Object.freeze({
        name: 'production',
        apiBase: 'https://license.aria2e.com',
        portalUrl: 'https://license.aria2e.com/',
    }),
    staging: Object.freeze({
        name: 'staging',
        apiBase: 'https://stage.license.aria2e.com',
        portalUrl: 'https://stage.license.aria2e.com/',
    }),
});

/**
 * Check whether the current hostname points to a local development origin.
 */
export function isLocalHost(hostname) {
    const normalized = String(hostname || '').trim().toLowerCase();
    return normalized === 'localhost'
        || normalized === '127.0.0.1'
        || normalized === '[::1]'
        || normalized === '::1';
}

/**
 * Check whether the current hostname points to a local or staging preview environment.
 */
export function isStagingHost(hostname) {
    const normalized = String(hostname || '').trim().toLowerCase();
    return isLocalHost(normalized)
        || normalized === 'stage.aria2e.com'
        || normalized.startsWith('stage.')
        || normalized.endsWith('.pages.dev');
}

/**
 * Resolve runtime license API and portal endpoints from the current host and local query overrides.
 */
export function resolveSiteEnv() {
    if (typeof window === 'undefined' || !window.location) {
        return ENVIRONMENTS.production;
    }

    const host = window.location.hostname;
    let resolved = isStagingHost(host) ? ENVIRONMENTS.staging : ENVIRONMENTS.production;

    if (isLocalHost(host)) {
        const params = new URLSearchParams(window.location.search);
        const rawEnv = (params.get('env') || '').trim().toLowerCase();
        if (rawEnv === 'prod' || rawEnv === 'production') {
            resolved = ENVIRONMENTS.production;
        } else if (rawEnv === 'stage' || rawEnv === 'staging') {
            resolved = ENVIRONMENTS.staging;
        }

        const rawApi = (params.get('api') || '').trim();
        if (rawApi) {
            try {
                const parsed = new URL(rawApi);
                if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                    return {
                        name: resolved.name,
                        apiBase: parsed.origin,
                        portalUrl: `${parsed.origin}/`,
                    };
                }
            } catch {
                // Ignore malformed local override.
            }
        }
    }

    return resolved;
}
