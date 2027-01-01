/** Finds out whether the browser draws with the graphics card, and tells the visitor what to do when it does not. */
const CPU = /swiftshader|basic render|llvmpipe|softpipe|software/i;
/** True for the names of drawing programs that run on the processor. */
export const drawsOnProcessor = (renderer: string) => CPU.test(renderer);

/** 'card', 'processor', or 'none' when 3D is not available at all. */
export function graphics(): 'card' | 'processor' | 'none' {
  const gl = document.createElement('canvas').getContext('webgl2'); if (!gl) return 'none';
  const ext = gl.getExtension('WEBGL_debug_renderer_info'), name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); gl.getExtension('WEBGL_lose_context')?.loseContext();
  return drawsOnProcessor(name) ? 'processor' : 'card';
}

/** Where the switch is. Pages may not link to browser settings, so the address is there to be copied. */
export function settingsAddress(agent: string) { return /Edg\//.test(agent) ? 'edge://settings/system' : /Chrome\//.test(agent) && !/Mobile|Android|OPR\//.test(agent) ? 'chrome://settings/system' : null; }

const HOW = (at: string | null) => at ? '브라우저의 그래픽 가속이 꺼져 있는 것 같습니다. 아래 주소를 복사해 주소창에 붙여 넣고, ‘가능한 경우 그래픽 가속 사용’을 켠 뒤 브라우저를 다시 시작하세요.' : '브라우저 설정에서 하드웨어(그래픽) 가속을 켜고 브라우저를 다시 시작하세요.';
/** For the full-screen message when nothing can be drawn at all. */
export const noGraphics = () => { const at = settingsAddress(navigator.userAgent); return `이 브라우저에서 3D 화면을 열 수 없습니다.\n${HOW(at)}${at ? `\n${at}` : ''}`; };

export function graphicsNotice() {
  const at = settingsAddress(navigator.userAgent), box = document.createElement('section'), row = document.createElement('div');
  const add = (tag: string, t: string) => { const e = document.createElement(tag); e.textContent = t; box.append(e); return e; }, button = (t: string, f: (b: HTMLButtonElement) => void) => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => f(b); row.append(b); };
  box.id = 'graphics'; box.setAttribute('role', 'alert'); row.className = 'row two';
  add('strong', '그래픽 카드를 쓰지 않아 화면이 느립니다'); add('p', HOW(at)); add('p', '지금은 움직일 수 있도록 그림자, 나무, 먼 건물을 줄인 간단한 화면으로 보여 줍니다.');
  if (at) { add('code', at); button('주소 복사', b => { navigator.clipboard.writeText(at).then(() => { b.textContent = '복사했습니다'; }, () => { b.textContent = '직접 입력하세요'; }); }); }
  button('이대로 보기', () => box.remove()); box.append(row); document.body.append(box);
}
