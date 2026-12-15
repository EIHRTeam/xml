// Browsers already supply XML DOM APIs. Avoid loading the Node fallback.
export const DOMParser: typeof globalThis.DOMParser = globalThis.DOMParser
export const XMLSerializer: typeof globalThis.XMLSerializer = globalThis.XMLSerializer
