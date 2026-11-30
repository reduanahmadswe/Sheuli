// Module hook: the app's `import 'whatsapp-web.js'` gets the fake instead.
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'whatsapp-web.js') {
    return { url: new URL('./fake-whatsapp-web.mjs', import.meta.url).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
