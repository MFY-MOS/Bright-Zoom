let dependencies;

export async function modules() {
  dependencies ||= Promise.all([
    import('https://cdn.jsdelivr.net/npm/mupdf@1.28.6/dist/mupdf.js'),
    import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/xlsx.mjs'),
    import('https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm'),
    import('./browser-engine.mjs'),
  ]).then(([mupdf, xlsx, pdfLib, engine]) => ({ mupdf, xlsx, pdfLib, ...engine }))
    .catch((error) => {
      dependencies = undefined;
      throw new Error('Could not load the document tools. Check your internet connection and retry.', { cause: error });
    });
  return dependencies;
}
