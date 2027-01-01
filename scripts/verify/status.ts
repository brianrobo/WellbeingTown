/**
 * Writes docs/STATUS.md, the progress page for reading on a phone: what each part of the town rests on,
 * what is being worked on, and what is missing. Everything is taken from the built world and docs/TASKS.md.
 *   node scripts/verify/status.ts [region]
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Building, ChunkData, Manifest } from '../../src/geo/types.ts';
import { LEVELS, levelOf, readTasks, type Task } from '../lib/levels.ts';
import { loadRegion } from '../lib/region.ts';

const { region, outDir } = loadRegion(process.argv[2] ?? 'gwanggyo-wellbeing'), dir = path.join(outDir, 'chunks');
const outlines = fs.readdirSync(dir).flatMap(f => (JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as ChunkData).buildings)
  .filter(b => !b.part && !b.id.includes('~') && b.kind !== 'roof' && Math.hypot(b.rings[0][0], b.rings[0][1]) <= region.playRadius);
// A map object may have several outlines (id#n): one building, as reliable as its weakest outline.
const near = new Map<string, { b: Building; level: number }>();
for (const b of outlines) { const k = b.id.split('#')[0], level = levelOf(b), had = near.get(k); if (!had || level < had.level) near.set(k, { b, level }); }
const KIND = { apartment: '기타 공동주택', house: '주택', commercial: '상가·업무', civic: '공공시설', roof: '', other: '용도 미확인' };
const groups = new Map<string, number[]>(); for (const { b, level } of near.values()) { const k = b.kind === 'apartment' ? (b.site ?? KIND.apartment).replace(/^광교웰빙타운|아파트$/g, '').replace('e편한세상테라스광교', '테라스 ') : KIND[b.kind]; groups.set(k, [...(groups.get(k) ?? []), level]); }
const at = (l: number[], n: number) => l.filter(v => v === n).length, all = [...near.values()].map(v => v.level), N = [1, 2, 3, 4, 5];
const rows = [...groups].sort((a, b) => b[1].length - a[1].length).map(([name, l]) => `| ${name} | ${l.length} | ${N.filter(n => at(l, n)).map(n => `${n}단계\u00a0${at(l, n)}`).join(', ')} |`);
const tasks = readTasks(fs.readFileSync('docs/TASKS.md', 'utf8')), owner = (t: Task) => t.state === 'REVIEW' && t.why.startsWith('사용자'); let listed = 0;
const list = (ok: (t: Task) => boolean) => { const l = tasks.filter(ok); listed += l.length; return l.map(t => `- **${t.id}** ${t.goal}${t.state === 'BLOCKED' && t.why ? ` — ${t.why}` : ''}`).join('\n') || '- 없음'; };
const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8')) as Manifest, done = tasks.filter(t => t.state === 'DONE').length;
const TITLE: Record<string, string> = JSON.parse(fs.readFileSync('docs/preview/titles.json', 'utf8'));
const text = `# 현황

\`node scripts/verify/status.ts\`가 월드 데이터와 [작업 목록](TASKS.md)에서 만든 문서입니다. 직접 고치지 않습니다. 지도 데이터 시점: ${manifest.sources.osm.slice(0, 10)}.

직접 보기: <https://wellbeingtown.ryun2018.workers.dev/> (배포된 버전이라 아래 내용보다 늦을 수 있습니다)

## 건물은 무엇을 근거로 했나

중심에서 ${(region.playRadius / 1000).toFixed(1)} km 안의 건물 ${near.size}개입니다. 한 건물이 여러 윤곽으로 나뉜 것은 하나로 셌습니다(윤곽은 ${outlines.length}개).

${LEVELS.map((t, i) => `- **${i + 1}단계, ${at(all, i + 1)}개:** ${t}`).join('\n')}

| 단지·종류 | 수 | 단계별 |
|---|---|---|
${rows.join('\n')}

단계는 근거의 종류입니다. 실제와 얼마나 닮았는지는 숫자로 재지 못해 사용자가 확인합니다. 웨스트힐은 지도에 실제 건물의 3분의 1쯤만, 그것도 틀린 모양으로 있어 1단계입니다. 사진이 가장 도움이 되는 곳은 [촬영 요청 목록](PHOTO-LIST.md)에 있습니다.

## 진행 중

${list(t => t.state === 'IN_PROGRESS')}

## 검토·시험 중

${list(t => t.state === 'TEST' || (t.state === 'REVIEW' && !owner(t)))}

## 사용자 확인을 기다림

${list(owner)}

## 막혀 있음

${list(t => t.state === 'BLOCKED')}

## 다음 작업

${list(t => t.state === 'READY' || t.state === 'BACKLOG')}

완료 ${done}개, 전체 ${tasks.length}개.

## 화면

${Object.entries(TITLE).map(([f, t]) => `${t}\n\n![${t}](preview/${f})`).join('\n\n')}
`;
if (listed + done !== tasks.length) throw new Error('어느 목록에도 없는 작업이 있습니다');
fs.writeFileSync('docs/STATUS.md', text); console.log(`docs/STATUS.md: 건물 ${near.size}개(윤곽 ${outlines.length}), 단계별 ${N.map(n => at(all, n)).join('/')}, 작업 ${tasks.length}개`);
