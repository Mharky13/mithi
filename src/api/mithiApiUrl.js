function resolveMithiApiBase({ DEV, VITE_API_URL }) {
  const configuredBase = (VITE_API_URL ?? '').trim();
  if (DEV) {
    if (configuredBase && configuredBase.replace(/\/+$/, '') !== '/api') {
      throw new Error('Local development must use the /api proxy. Remove the VITE_API_URL override.');
    }
    return '/api';
  }

  let url;
  try {
    url = new URL(configuredBase);
  } catch {
    throw new Error('Hosted builds require a valid HTTPS VITE_API_URL.');
  }

  if (!/^https:\/\/[^/]/i.test(configuredBase) || url.protocol !== 'https:' ||
      url.username || url.password || /[?#\\\s]/.test(configuredBase)) {
    throw new Error('VITE_API_URL must be an HTTPS base without credentials, a query, or a fragment.');
  }

  return url.origin + url.pathname.replace(/\/+$/, '');
}

export function resolveMithiApiUrl(path, environment) {
  const endpoint = path.replace(/^\/api(?=\/|$)/, '');
  const pathname = endpoint.split('?')[0];
  if (!/^\/(?!\/).+/.test(pathname) || /[\\\s]/.test(pathname) || endpoint.includes('#')) {
    throw new Error('Use a relative Mithi API endpoint.');
  }

  return resolveMithiApiBase(environment) + endpoint;
}
