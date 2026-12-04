const test = require('node:test');
const assert = require('node:assert/strict');
const { createController } = require('../media/expand-thinking');
const { collapsible, documentFor } = require('./dom');

function headerOf(root) {
  return root.querySelector(':scope > [data-component="collapsible-header"]');
}

function setup(children) {
  const body = collapsible({ classes: 'host', action: 'Host', open: true, children });
  body.className = 'body';
  delete body.attrs['data-open'];
  const doc = documentFor(body);
  let clock = 0;
  const controller = createController(doc, { now: () => clock, cooldownMs: 400, log() {} });
  return {
    body,
    doc,
    controller,
    advance(ms) { clock += ms; },
  };
}

function toggleOnClick(root) {
  const header = headerOf(root);
  header.click = function () {
    this.clicked += 1;
    if (root.hasAttribute('data-open')) {
      root.removeAttribute('data-open');
      root.setAttribute('data-closed', '');
    } else {
      root.removeAttribute('data-closed');
      root.setAttribute('data-open', '');
    }
  };
}

function userClick(doc, root, isTrusted) {
  doc.dispatch('click', { target: headerOf(root).querySelector('.ui-collapsible-action'), isTrusted });
  headerOf(root).click();
}

test('start marks the document and logs that the script is running', () => {
  const closed = collapsible({ classes: 'ui-thinking-collapsible', action: 'Thinking', open: false });
  const body = collapsible({ classes: 'host', action: 'Host', open: true, children: [closed] });
  body.className = 'body';
  delete body.attrs['data-open'];
  const doc = documentFor(body);
  const logs = [];
  const controller = createController(doc, { now: () => 1000, log: (message) => logs.push(message) });

  controller.start();

  assert.equal(doc.documentElement.getAttribute('data-expand-thinking'), 'active');
  assert.equal(doc.documentElement.getAttribute('data-expand-thinking-opened'), '1');
  assert.deepEqual(logs, [
    '[expand-thinking] running',
    '[expand-thinking] opened 1 row(s) so far',
  ]);
  assert.equal(headerOf(closed).clicked, 1);
});

test('opens a closed thinking row and leaves an open one alone', () => {
  const closed = collapsible({ classes: 'ui-thinking-collapsible', action: 'Plan the edit', open: false });
  const opened = collapsible({ classes: 'ui-thinking-collapsible', action: 'Thinking', open: true });
  const { controller } = setup([closed, opened]);

  assert.equal(controller.expandAll(), 1);
  assert.equal(headerOf(closed).clicked, 1);
  assert.equal(headerOf(opened).clicked, 0);
});

test('opens every closed group whatever its label, and leaves single tool rows closed', () => {
  const edited = collapsible({ classes: 'ui-step-group-collapsible', action: 'Edited', open: false });
  const worked = collapsible({ classes: 'ui-step-group-collapsible', action: 'Worked', open: false });
  const shellRow = collapsible({ classes: 'ui-collapsible', action: 'Ran', open: false });
  const { controller } = setup([edited, worked, shellRow]);

  assert.equal(controller.expandAll(), 2);
  assert.equal(headerOf(edited).clicked, 1);
  assert.equal(headerOf(worked).clicked, 1);
  assert.equal(headerOf(shellRow).clicked, 0);
});

test('opens a thought that mounts only after its closed group opens', () => {
  const inner = collapsible({ classes: 'ui-thinking-collapsible', action: 'Thought', open: false });
  toggleOnClick(inner);
  const group = collapsible({
    classes: 'ui-step-group-collapsible agent-transcript-activity-group-collapsible',
    action: 'Thinking',
    open: false,
  });
  toggleOnClick(group);
  const openGroup = headerOf(group).click;
  headerOf(group).click = function () {
    openGroup.call(this);
    if (group.hasAttribute('data-open')) group.append(inner);
  };
  const { controller } = setup([group]);

  controller.expandAll();
  controller.expandAll();

  assert.equal(group.hasAttribute('data-open'), true);
  assert.equal(inner.hasAttribute('data-open'), true);
});

test('does not click a row with no open or closed attribute', () => {
  const row = collapsible({ classes: 'ui-thinking-collapsible', action: 'Thinking', open: false });
  delete row.attrs['data-closed'];
  const { controller } = setup([row]);

  assert.equal(controller.expandAll(), 0);
  assert.equal(headerOf(row).clicked, 0);
});

test('respects a manual collapse until the user opens that same row', () => {
  const row = collapsible({ classes: 'ui-thinking-collapsible', action: 'Thought', open: true });
  const { doc, controller, advance } = setup([row]);
  toggleOnClick(row);
  controller.start();

  userClick(doc, row, true);
  advance(400);
  assert.equal(controller.expandAll(), 0);
  assert.equal(row.hasAttribute('data-closed'), true);

  userClick(doc, row, true);
  row.removeAttribute('data-open');
  row.setAttribute('data-closed', '');
  advance(400);
  assert.equal(controller.expandAll(), 1);
  assert.equal(row.hasAttribute('data-open'), true);
});

test('a group collapsed by a trusted click, as from the keyboard, stays closed', () => {
  const group = collapsible({ classes: 'ui-step-group-collapsible', action: 'Explored', open: true });
  const { doc, controller, advance } = setup([group]);
  toggleOnClick(group);
  controller.start();

  userClick(doc, group, true);
  advance(400);
  assert.equal(controller.expandAll(), 0);
  advance(400);
  assert.equal(controller.expandAll(), 0);
  assert.equal(group.hasAttribute('data-closed'), true);
});

test('an untrusted click does not count as a manual collapse', () => {
  const group = collapsible({ classes: 'ui-step-group-collapsible', action: 'Explored', open: true });
  const { doc, controller, advance } = setup([group]);
  toggleOnClick(group);
  controller.start();

  userClick(doc, group, false);
  advance(400);
  assert.equal(controller.expandAll(), 1);
  assert.equal(group.hasAttribute('data-open'), true);
});

test('opens a closed Thinking button that is not marked with the thinking class', () => {
  const { FakeNode, documentFor } = require('./dom');
  const button = new FakeNode({ tag: 'BUTTON', class: 'row', 'aria-expanded': 'false' }, ['Thinking']);
  button.click = function () { this.clicked += 1; };
  const body = new FakeNode({ class: 'body' }, [button]);
  const doc = documentFor(body);
  const controller = createController(doc, { now: () => 1000, cooldownMs: 400 });

  assert.equal(controller.expandAll(), 1);
  assert.equal(button.clicked, 1);
  assert.equal(controller.expandAll(), 0);
});

test('does not toggle a row that is still closed after a recent click', () => {
  const row = collapsible({ classes: 'ui-thinking-collapsible', action: 'Thinking', open: false });
  const { controller, advance } = setup([row]);

  assert.equal(controller.expandAll(), 1);
  assert.equal(controller.expandAll(), 0);
  advance(400);
  assert.equal(controller.expandAll(), 1);
  assert.equal(headerOf(row).clicked, 2);
});
