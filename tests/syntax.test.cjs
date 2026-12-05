'use strict';
const test = require('node:test');
const vm = require('node:vm');
const { scripts, config } = require('./helpers/game.cjs');

test('the shipped inline scripts and configuration parse', () => {
  scripts.forEach((source, index) => new vm.Script(source, { filename: `inline-${index + 1}.js` }));
  new vm.Script(config, { filename: 'config.js' });
});
