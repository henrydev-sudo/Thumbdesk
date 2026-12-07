import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PROJECT_NAME, nameAfterTitleChange, projectNameFromTitle } from './project-name.js';

test('a project named by default or by its old title follows the video title', () => {
  assert.equal(nameAfterTitleChange(DEFAULT_PROJECT_NAME, null, '  Tỷ phú   giả nghèo '), 'Tỷ phú giả nghèo');
  assert.equal(nameAfterTitleChange('Tỷ phú giả nghèo', 'Tỷ phú giả nghèo', 'Tỷ phú bị từ chối thẻ'), 'Tỷ phú bị từ chối thẻ');
  assert.equal(projectNameFromTitle('x'.repeat(120))?.length, 80);
});

test('a name the person typed is kept, and an empty title changes nothing', () => {
  assert.equal(nameAfterTitleChange('Barn find ep 3', 'Old title', 'New title'), 'Barn find ep 3');
  assert.equal(nameAfterTitleChange(DEFAULT_PROJECT_NAME, null, '   '), DEFAULT_PROJECT_NAME);
  assert.equal(nameAfterTitleChange('Old title', 'Old title', ''), 'Old title');
});
