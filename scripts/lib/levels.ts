/** What the model of a building rests on, from 1 (an outline) to 5 (checked on site and approved by the owner). */
import type { Building, HeightSource } from '../../src/geo/types.ts';

export const REAL_HEIGHT: HeightSource[] = ['osm-height', 'osm-levels', 'overture', 'published', 'register', 'counted'];
export const LEVELS = ['윤곽만 있음. 높이나 외관은 추정. 기계가 찾은 불완전한 윤곽도 여기에 넣음', '지도 윤곽에 층수나 높이 자료가 있음(지도, 기사). 외관은 추정', '단지의 색과 모양을 현장 사진에서 봄(일부는 사진 배경). 창 배치와 안 보이는 면은 추정', '벽 일부에 현장 사진을 입힘. 나머지 면은 추정', '여러 면을 현장에서 확인하고 사용자가 승인'];
/** Outlines from Overture were found by machine in aerial pictures: storeys from a press report do not make them reliable. */
export const levelOf = (b: Pick<Building, 'check' | 'photo' | 'basis' | 'hs' | 'src'>) => b.check === 'site' ? 5 : b.photo ? 4 : b.src === 'overture' ? 1 : b.basis === 'photo' ? 3 : REAL_HEIGHT.includes(b.hs) ? 2 : 1;

export interface Task { id: string; goal: string; state: string; why: string }
const STATES = ['BACKLOG', 'READY', 'IN_PROGRESS', 'REVIEW', 'TEST', 'DONE', 'BLOCKED'];
/** Rows of the task tables in docs/TASKS.md. Throws on a row it cannot read, so that no task is lost silently. */
export function readTasks(text: string): Task[] {
  const out: Task[] = []; let table = false;
  for (const l of text.split(/\r?\n/)) {
    // Eight cells and an id are a task, wherever they stand.
    if (!table && /^\s*\|\s*[A-Z]\d+\w*\s*\|/.test(l) && l.trim().split('|').length === 10) throw new Error(`docs/TASKS.md: 작업 표 밖의 작업 줄: ${l.slice(0, 80)}`);
    if (!l.startsWith('|')) { table = false; if (/^\s+\|/.test(l)) throw new Error(`docs/TASKS.md: 줄 앞의 빈칸: ${l.slice(0, 80)}`); continue; }
    if (/^\| ID \|.*\| 상태 \|\s*$/.test(l)) { table = true; continue; }
    if (!table || /^\|[-|\s:]+$/.test(l)) continue;
    const c = l.trim().split('|').map(v => v.trim()), m = /^([A-Z_]+)(?::\s*(.+))?$/.exec(c[8] ?? '');
    if (c.length !== 10 || !m || !STATES.includes(m[1])) throw new Error(`docs/TASKS.md: 읽을 수 없는 작업 줄: ${l.slice(0, 80)}`);
    if (out.some(t => t.id === c[1])) throw new Error(`docs/TASKS.md: 같은 작업 ID가 두 번 있음: ${c[1]}`);
    out.push({ id: c[1], goal: c[2], state: m[1], why: m[2] ?? '' });
  }
  return out;
}
