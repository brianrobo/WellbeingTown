import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { levelOf, readTasks } from '../scripts/lib/levels.ts';

const head = '| ID | 목표 | 우선 | 담당 | 선행 | 예상 파일 | 완료 조건과 검증 | 상태 |\n|---|---|---|---|---|---|---|---|\n', row = (id: string, state: string, goal = '가') => `${head}| ${id} | ${goal} | P1 | 메인 | - | x | y | ${state} |\n`;

test('no task is lost silently, and the real list can be read', () => {
  assert.deepEqual(readTasks(row('C3a', 'BLOCKED: 키 필요')), [{ id: 'C3a', goal: '가', state: 'BLOCKED', why: '키 필요' }]); assert.equal(readTasks(row('A1', 'TEST')).length, 1);
  for (const bad of [row('A1', '**READY**'), row('A1', 'ready'), row('A1', 'READY', '가 | 나'), row('A1', 'READY') + row('A1', 'DONE'), row('A1', 'READY').replace('| A1', ' | A1'), row('A1', 'READY').replace('| A1', '\n| A1'), row('A1', 'READY').replace('상태', '현재')]) assert.throws(() => readTasks(bad));
  assert.ok(readTasks(fs.readFileSync('docs/TASKS.md', 'utf8')).length >= 28);
});

test('outlines found by machine stay at the lowest level, whatever is known about the storeys', () => {
  assert.equal(levelOf({ src: 'overture', hs: 'published', basis: 'guess' }), 1); assert.equal(levelOf({ src: 'osm', hs: 'published', basis: 'guess' }), 2);
  assert.equal(levelOf({ src: 'osm', hs: 'est-default' }), 1); assert.equal(levelOf({ src: 'osm', hs: 'counted', basis: 'photo' }), 3);
});
