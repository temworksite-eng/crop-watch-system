import assert from 'node:assert/strict';
import { test } from 'node:test';
import { primaryWorkLinks, workLinksMarkup, pageControls, pagerMarkup } from '../public/assets/ui.js';

test('primary workspace links retain the role-specific shortcuts and their order', () => {
  assert.deepEqual(primaryWorkLinks('farmer'), [
    ['/farmer', 'Dashboard', 'dashboard'], ['/farmer/report', 'Report', 'plus'], ['/farmer/reports', 'My Reports', 'reports'],
  ]);
  assert.deepEqual(primaryWorkLinks('technician'), [
    ['/technician', 'Dashboard', 'dashboard'], ['/technician/reports', 'Queue', 'queue'], ['/monitoring', 'Monitoring Map', 'map'],
  ]);
  assert.deepEqual(primaryWorkLinks('administrator'), [
    ['/administrator', 'Dashboard', 'dashboard'], ['/administrator/reports', 'Queue', 'queue'], ['/administrator/users', 'Manage Users', 'user'],
  ]);
});

test('each navigation surface can mark its own current page without mutating the shortcuts', () => {
  const links = primaryWorkLinks('farmer');
  links.push(['/conversations', 'Messages', 'message'], ['/notifications', 'Alerts', 'bell']);
  const html = workLinksMarkup(links, '/farmer/reports');
  assert.match(html, /href="\/farmer\/reports" aria-current="page"/);
  assert.equal((html.match(/aria-current="page"/g) || []).length, 1);
  assert.equal(primaryWorkLinks('farmer').length, 3);
  assert.doesNotMatch(workLinksMarkup(links, '/unknown'), /aria-current/);
});

test('pagination retains labels, page bounds, and separate current/requested pages', () => {
  assert.equal(pageControls(1, 1, 0), '');
  assert.equal(pageControls(1, 1, 1), '');
  assert.match(pageControls(1, 3, 25), /^<div class="pager"><p>25 records · Page 1 of 3<\/p>/);
  assert.match(pageControls(1, 3, 25), /data-page="0" disabled>Previous/);
  assert.match(pageControls(3, 3, 25), /data-page="4" disabled>Next/);
  assert.match(pagerMarkup(2, 4, 20, 'reports', 3), /20 reports · Page 2 of 4/);
  assert.match(pagerMarkup(2, 4, 20, 'reports', 3), /data-page="2" >Previous/);
  assert.doesNotMatch(pagerMarkup(2, 4, 20, 'reports'), /^<div class="pager">/);
});
