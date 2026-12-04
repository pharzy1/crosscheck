/// <reference types="vite/client" />

/** True in the static GitHub Pages build: no server, so no AI calls. */
declare const __STATIC_DEMO__: boolean;

/** pdf.js's minified browser build; its API is typed by the interfaces in src/ui/pdf.ts. */
declare module 'pdfjs-dist/build/pdf.min.mjs';
