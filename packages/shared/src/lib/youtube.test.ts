import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseYoutubeChannel, parseYoutubeVideoId, youtubeChannelPageUrl } from './youtube.js';

test('channel links of every kind are read; video links are not channels', () => {
  assert.deepEqual(parseYoutubeChannel('https://www.youtube.com/@GarageZero/videos'), { kind: 'handle', handle: 'GarageZero' });
  assert.deepEqual(parseYoutubeChannel('@xe.co-vn'), { kind: 'handle', handle: 'xe.co-vn' });
  assert.deepEqual(parseYoutubeChannel('youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw'), { kind: 'id', id: 'UC_x5XG1OV2P6uZZ5FSM9Ttw' });
  assert.deepEqual(parseYoutubeChannel('https://m.youtube.com/c/TopGear'), { kind: 'legacy', path: 'c', name: 'TopGear' });
  assert.deepEqual(parseYoutubeChannel('https://www.youtube.com/@Th%C3%A1iXeC%E1%BB%95'), { kind: 'handle', handle: 'TháiXeCổ' });
  assert.equal(parseYoutubeChannel('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(parseYoutubeChannel('https://youtu.be/dQw4w9WgXcQ'), null);
  assert.equal(parseYoutubeChannel('https://example.com/@someone'), null);
  assert.equal(parseYoutubeChannel('https://www.youtube.com/channel/not-an-id'), null);
  assert.deepEqual(parseYoutubeChannel('https://www.youtube.com/@abc/videos?x=<script>'), { kind: 'handle', handle: 'abc' });
  assert.equal(parseYoutubeChannel('https://www.youtube.com/@%E0%A4%A'), null);
  assert.equal(parseYoutubeVideoId('https://www.youtube.com/@GarageZero'), null);
});

test('the channel page address keeps the name encoded', () => {
  assert.equal(youtubeChannelPageUrl({ kind: 'handle', handle: 'TháiXeCổ' }), 'https://www.youtube.com/@Th%C3%A1iXeC%E1%BB%95');
  assert.equal(youtubeChannelPageUrl({ kind: 'id', id: 'UC_x5XG1OV2P6uZZ5FSM9Ttw' }), 'https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw');
});
