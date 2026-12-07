import { resolveMithiApiUrl } from './mithiApiUrl.js';

function hasControlCharacter(value) {
  return Array.from(value).some(character => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

export function resolveMithiMediaUrl(value, environment = import.meta.env) {
  if (typeof value !== 'string') return undefined;
  const source = value.trim();
  if (!source || hasControlCharacter(source)) return undefined;
  // Keep Vite inlined images and browser-generated upload previews.
  if (/^data:image\/[a-z0-9.+-]+[;,]/i.test(source)) return source;

  if (/^(?:https?:|blob:)/i.test(source)) {
    if (!/^(?:https?:\/\/[^/\\?#\s]|blob:(?:https?:\/\/|null\/))/i.test(source) ||
        /[\\\s]/.test(source)) return undefined;
    try {
      const absolute = new URL(source);
      return absolute.username || absolute.password ? undefined : source;
    } catch {
      return undefined;
    }
  }

  if (source.startsWith('//') || /[:\\\s]/.test(source.split(/[?#]/)[0])) return undefined;
  const path = '/' + source.replace(/^\.?\//, '');
  const [pathname] = path.split(/[?#]/);
  try {
    const decoded = decodeURIComponent(pathname);
    if (decoded.includes('\\') || hasControlCharacter(decoded) ||
        /%2f|%5c|%25/i.test(pathname) || decoded.split('/').some(segment => segment === '..')) {
      return undefined;
    }
  } catch {
    return undefined;
  }

  const endpoint = path.replace(/^(?:\/api)+(?=\/)/, '');
  if (/^\/(?:images|uploads)(?:[/?#]|$)/.test(endpoint)) {
    if (!/^\/(?:images|uploads)\/[^/?#]/.test(endpoint)) return undefined;
    try {
      const hash = endpoint.indexOf('#');
      const requestPath = hash === -1 ? endpoint : endpoint.slice(0, hash);
      return resolveMithiApiUrl(requestPath, environment) + (hash === -1 ? '' : endpoint.slice(hash));
    } catch {
      // Missing or invalid deployment configuration should use the image fallback.
      return undefined;
    }
  }

  // Preserve paths owned by the frontend, including Vite's bundled assets.
  return /^\/api(?:[/?#]|$)/.test(path) ? undefined : source;
}
