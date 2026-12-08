// jsdom ships without types and only one test needs it directly (to borrow a
// DOMParser while running in the node environment), so this is all we declare.
declare module 'jsdom' {
  export class JSDOM {
    constructor(html?: string);
    readonly window: Window & typeof globalThis;
  }
}
