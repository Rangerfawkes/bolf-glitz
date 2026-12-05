'use strict';

// Execute the shipped scripts without a browser or network. Canvas and DOM
// rendering are intentionally stubbed; these tests exercise game behaviour.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const repo = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(repo, 'index.html'), 'utf8');
const config = fs.readFileSync(path.join(repo, 'config.js'), 'utf8');
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
  .map(match => match[1]).filter(source => source.trim());

function loadSim() {
  const context = { console };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(config, context, { filename: 'config.js' });
  const source = scripts.find(script => script.includes('class World'));
  vm.runInContext(source, context, { filename: 'simulation.js' });
  context.GolfSim.setTuning(context.BOLF_CONFIG.tune);
  return context.GolfSim;
}

function createGame({ width = 393, height = 851, saved = {}, session = {}, expose = [], globals = {} } = {}) {
  const noop = () => {};
  const graphics = new Proxy({
    measureText: text => ({ width: String(text).length * 8 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
  }, { get: (object, key) => key in object ? object[key] : noop, set: (object, key, value) => (object[key] = value, true) });
  class Element {
    constructor(id = '', tagName = 'div') {
      this.id = id; this.tagName = tagName.toUpperCase(); this.children = [];
      this.style = {}; this.dataset = {}; this.listeners = {}; this.attributes = {};
      this.value = ''; this.hidden = false; this.disabled = false; this.className = '';
      this.clientWidth = id === 'app' ? width : 150;
      this.clientHeight = id === 'app' ? height : 176;
      const classes = new Set();
      this.classList = {
        add: (...names) => names.forEach(name => classes.add(name)),
        remove: (...names) => names.forEach(name => classes.delete(name)),
        contains: name => classes.has(name),
        toggle: (name, on = !classes.has(name)) => { on ? classes.add(name) : classes.delete(name); return on; },
      };
    }
    set textContent(value) { this._text = String(value); this.children = []; }
    get textContent() { return this._text || ''; }
    set innerHTML(value) { this._html = value; this.children = [new Element('', 'span')]; }
    get innerHTML() { return this._html || ''; }
    get firstChild() { return this.children[0] || (this.children[0] = new Element()); }
    get childElementCount() { return this.children.length; }
    appendChild(child) { this.children.push(child); return child; }
    append(...children) { this.children.push(...children); }
    getContext() { return graphics; }
    addEventListener(type, handler) { this.listeners[type] = handler; }
    dispatchEvent(event) { this.listeners[event.type]?.(event); }
    click() { if (!this.disabled) this.listeners.click?.({ target: this }); }
    querySelector() { return new Element(); }
    querySelectorAll() { return []; }
    setAttribute(key, value) { this.attributes[key] = value; }
    insertAdjacentHTML() {}
    focus() {}
    select() {}
    remove() {}
    setPointerCapture() {}
  }
  const elements = new Map(), storage = new Map(Object.entries(saved)), sessionStorage = new Map(Object.entries(session));
  const raf = [], timers = new Map(), windowListeners = {}, documentListeners = {};
  let nextTimer = 0;
  const storageAPI = map => ({
    getItem: key => map.has(key) ? map.get(key) : null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
  });
  const context = {
    console, performance, Math, Date, JSON, Map, Set, Uint8Array, Float32Array, Float64Array, Int32Array,
    document: {
      hidden: false,
      getElementById: id => elements.get(id) || elements.set(id, new Element(id)).get(id),
      createElement: tag => new Element('', tag),
      addEventListener: (type, handler) => { documentListeners[type] = handler; },
      body: new Element('body'),
    },
    navigator: {}, location: { search: '', href: 'http://localhost/', origin: 'http://localhost', pathname: '/' },
    requestAnimationFrame: handler => { raf.push(handler); return raf.length; },
    setTimeout: (handler, delay = 0) => { const id = ++nextTimer; timers.set(id, { handler, delay }); return id; },
    clearTimeout: id => timers.delete(id),
    setInterval: () => ++nextTimer, clearInterval: noop,
    addEventListener: (type, handler) => { windowListeners[type] = handler; },
    Path2D: class { moveTo() {} lineTo() {} closePath() {} rect() {} arc() {} addPath() {} },
    localStorage: storageAPI(storage), sessionStorage: storageAPI(sessionStorage),
    ...globals,
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(config, context, { filename: 'config.js' });
  for (let index = 0; index < scripts.length; index++) {
    let source = scripts[index];
    // Internal helpers are exposed only inside this test VM, never in the app.
    if (expose.length && source.includes('window.__teerush =')) {
      source = source.replace(/(window\.__teerush = \{[^\n]+\};)/,
        `$1\nObject.assign(window.__teerush, { ${expose.join(', ')} });`);
    }
    vm.runInContext(source, context, { filename: `inline-${index + 1}.js` });
  }
  return { t: context.__teerush, ctx: context, el: elements, storage, sessionStorage, raf, timers, windowListeners, documentListeners, noop };
}

module.exports = { createGame, loadSim, html, config, scripts };
