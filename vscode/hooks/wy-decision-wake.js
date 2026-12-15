#!/usr/bin/env node
// Stop 훅(async + asyncRewake): 승인 센터 결정이 이 세션 앞으로 들어오면 세션을 깨운다(사용자 결정 2026-10-09 카드 20261009-2330, 안 A).
//   매 턴 끝(Stop)마다 Claude Code가 이 스크립트를 백그라운드로 띄운다. 스크립트는 decisions.log를 지켜보다가
//   이 세션 앞 결정(줄의 session = 이 세션 이름)이 보이면 stderr에 한 줄 요약을 쓰고 종료 코드 2로 끝난다 →
//   Claude Code가 그 줄을 system reminder로 보여 주며 쉬던 세션의 새 턴을 시작한다(유휴 interactive·bg 세션 모두 실측 확인).
//   멈춤 알림(kind stuck)은 relatedSessions(pm)를 깨운다 — 멈춘 세션 자신은 받을 수 없으므로.
// 지키는 것
//   - 세션당 대기 프로세스 1개: sessions/<sessionId>.wake.lock(pid). 살아 있는 대기가 있으면 새로 뜬 쪽은 바로 끝난다.
//     세션이 끝나면(claude stop·창 닫기) Claude Code가 대기 프로세스를 함께 끝낸다. 남은 잠금은 pid가 죽었으면 넘겨받는다.
//   - 한 번 알린 결정은 다시 알리지 않는다: sessions/<sessionId>.wake.json에 decisions.log를 어디까지 읽었는지(offset) 남긴다.
//     처음 뜬 세션은 로그 끝에서 시작한다(지난 결정을 몰아 알리지 않음). 깨운 턴 동안 들어온 결정은 다음 Stop의 대기가 바로 알린다.
//   - 깨운 알림이 전달되지 않은 경우(KI-06, AUTO N8): 깨울 때 알린 줄을 pending으로 남기고, 다음 Stop의 대기가
//     대화 기록 끝부분에 그 알림 줄이 없으면 한 번만 다시 알린다. 대기가 죽은 채 쉬는 세션은 메시지 등으로 한 턴이 돌면 이어서 알린다.
//   - 세션 이름은 claude agents --json(공식 스크립트용 목록)에서 sessionId로 찾는다. /rename을 따라가도록 결정이 보일 때마다 다시 찾는다.
// 음성 요청 inbox(AUTO A4, D-55): ~/.claude/wy-ops-inbox/<namespace>/requests.log(session.ps1 ask가 JSON 한 줄 {id,at,to,text,from}을 덧붙임)도
//   같은 방식(offset·pending·재알림)으로 지켜보다가 to가 이 세션 이름이면 "[음성 요청] <id> · <본문>"으로 깨운다. offset은 sessions/<sessionId>.wake-inbox.json에 따로 둔다.
//   inbox는 승인 파일이 아니다. decisions/·used/·.trust/는 읽기만 한다.
// 어떤 오류에도 세션을 막지 않는다: 알릴 것이 없거나 실패하면 종료 코드 0(출력 없음). 결정 파일·로그는 지금처럼 남는다.
const fs = require('fs');
const path = require('path');
const store = require('../approvalStore');

const POLL_MS = 2000;
const ID_RE = /^[A-Za-z0-9-]{8,80}$/;
const INBOX_BASE = path.join(require('os').homedir(), '.claude', 'wy-ops-inbox');

const lockFile = (root, id) => path.join(root, 'sessions', `${id}.wake.lock`);
const stateFile = (root, id) => path.join(root, 'sessions', `${id}.wake.json`);
const inboxStateFile = (root, id) => path.join(root, 'sessions', `${id}.wake-inbox.json`);
// 승인 폴더와 같은 namespace 규칙: 승인 폴더가 바탕 폴더 그대로면(namespace 없음) inbox도 바탕 폴더
const inboxFor = (root) => (path.resolve(root) === path.resolve(store.ROOT) ? INBOX_BASE : path.join(INBOX_BASE, path.basename(root)));

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

// 잠금을 잡으면 true. 살아 있는 다른 대기가 잡고 있으면 false
function acquire(file, pid = process.pid) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let i = 0; i < 2; i++) {
    try {
      fs.writeFileSync(file, String(pid), { flag: 'wx' });
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') return false;
      const other = Number(String(safeRead(file)).trim());
      if (other === pid) return true;
      if (alive(other)) return false;
      try {
        fs.rmSync(file, { force: true }); // 죽은 대기의 잠금
      } catch {
        return false;
      }
    }
  }
  return false;
}

function release(file, pid = process.pid) {
  try {
    if (Number(String(safeRead(file)).trim()) === pid) fs.rmSync(file, { force: true });
  } catch {
    // 다음 대기가 죽은 pid로 보고 넘겨받는다
  }
}

function safeRead(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function readState(file) {
  try {
    const s = JSON.parse(safeRead(file));
    const offset = Number.isInteger(s.offset) && s.offset >= 0 ? s.offset : null;
    return { offset, pending: Array.isArray(s.pending) ? s.pending : null };
  } catch {
    return { offset: null, pending: null };
  }
}

// pending: 방금 깨우며 알린 결정 줄들. 다음 대기가 대화 기록에 실제로 들어갔는지 본다(KI-06)
function saveOffset(file, offset, pending) {
  store.writeJsonAtomic(file, { offset, at: new Date().toISOString(), ...(pending ? { pending } : {}) });
}

// 알림 문구에만 있는 형태(summarize 앞부분). id만 찾으면 카드를 만든 세션의 기록에 id가 이미 있어 늘 '전달됨'이 된다
const noticeKey = (l) => (l.kind === 'stuck' ? `${l.id} · stuck · ` : `${l.id} · ${l.kind} · ${l.decision}`);

// 대화 기록 끝부분(2MB)에 알림이 없는 결정 줄. 기록을 못 읽으면 전달된 것으로 본다(중복 알림보다 낫다)
function undelivered(transcriptPath, lines, key = noticeKey) {
  if (!transcriptPath || !lines || !lines.length) return [];
  let tail;
  try {
    const size = fs.statSync(transcriptPath).size;
    const n = Math.min(size, 2 * 1024 * 1024);
    const buf = Buffer.alloc(n);
    const fd = fs.openSync(transcriptPath, 'r');
    try {
      fs.readSync(fd, buf, 0, n, size - n);
    } finally {
      fs.closeSync(fd);
    }
    tail = buf.toString('utf8');
  } catch {
    return [];
  }
  return lines.filter((l) => l && typeof l.id === 'string' && !tail.includes(key(l)));
}

function sizeOf(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

// offset부터 끝까지의 완성된 줄(마지막 줄바꿈까지)과 다음 offset
function readNewLines(file, offset) {
  const size = sizeOf(file);
  if (size < offset) offset = 0; // 로그가 비워졌거나 바뀜
  if (size === offset) return { lines: [], next: offset };
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(size - offset);
    fs.readSync(fd, buf, 0, buf.length, offset);
    const end = buf.lastIndexOf(0x0a);
    if (end < 0) return { lines: [], next: offset }; // 쓰는 중인 줄
    const lines = [];
    for (const l of buf.subarray(0, end).toString('utf8').split('\n')) {
      try {
        if (l.trim()) lines.push(JSON.parse(l));
      } catch {
        // 깨진 줄은 건너뛴다
      }
    }
    return { lines, next: offset + end + 1 };
  } finally {
    fs.closeSync(fd);
  }
}

function forMe(line, name) {
  if (!line || !name) return false;
  if (line.kind === 'stuck') return Array.isArray(line.relatedSessions) && line.relatedSessions.includes(name);
  return line.session === name;
}

const clip = (s, n = 80) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

// 결정 한 줄 요약: id · kind · decision · 선택값/메모/사유 앞부분(결정 파일에서)
function summarize(root, line) {
  if (line.kind === 'stuck') return `${line.id} · stuck · ${clip(line.notice, 120)}`;
  let d = {};
  try {
    d = JSON.parse(safeRead(path.join(root, 'decisions', `${line.id}.json`)));
  } catch {
    // 로그 줄만으로 요약한다
  }
  const picked = Array.isArray(d.answers)
    ? d.answers.map((a) => [...(a.selected || []), a.other].filter(Boolean).join('+')).filter(Boolean).join(' / ')
    : '';
  const extra = clip(picked || d.note || d.reason || '');
  return [line.id, line.kind, line.decision].concat(extra ? [extra] : []).join(' · ');
}

function message(root, lines) {
  const head = `[승인 센터] 이 세션 앞 결정 ${lines.length}건이 들어왔습니다. 결정 파일(decisions/<id>.json)을 읽고 이어 가세요.`;
  return [head, ...lines.map((l) => '- ' + summarize(root, l))].join('\n');
}

// 음성 요청: to가 이 세션 이름인 줄
const forMeVoice = (line, name) => !!(line && name && typeof line.id === 'string' && line.to === name);
const voiceKey = (l) => `[음성 요청] ${l.id} · `;
function voiceMessage(lines) {
  const head = `[음성 요청] 이 세션 앞 요청 ${lines.length}건이 들어왔습니다(사용자 음성 → session.ps1 ask). 원문은 wy-ops-inbox의 requests/<id>.txt.`;
  return [head, ...lines.map((l) => '- ' + voiceKey(l) + clip(l.text, 1000))].join('\n');
}

// 대기 본체. 알릴 문구를 돌려주거나(깨움) 세션이 끝날 때까지 기다린다. 시험에서 listAgents·pollMs·shouldStop을 바꿔 끼운다
async function wait(input, { root, inbox, listAgents, pollMs = POLL_MS, shouldStop = () => false, parentPid = Number(process.env.CLAUDE_PID) } = {}) {
  const id = String((input && input.session_id) || '');
  if (!ID_RE.test(id)) return null;
  root = root || store.rootFor(input.cwd || process.cwd());
  inbox = inbox || inboxFor(root);
  const lock = lockFile(root, id);
  // 지켜볼 로그 둘: 승인 결정, 음성 요청. 각자 offset·pending을 따로 둔다
  const sources = [
    { log: store.paths(root).log, state: stateFile(root, id), mine: forMe, text: (ls) => message(root, ls), key: noticeKey },
    { log: path.join(inbox, 'requests.log'), state: inboxStateFile(root, id), mine: forMeVoice, text: voiceMessage, key: voiceKey },
  ];
  if (!acquire(lock)) return null;
  try {
    const missed = [];
    for (const s of sources) {
      const { offset, pending } = readState(s.state);
      s.offset = offset;
      if (offset === null) {
        s.offset = sizeOf(s.log); // 처음 뜬 세션은 로그 끝에서 시작(없으면 0)
        saveOffset(s.state, s.offset);
      } else if (pending) {
        // 지난번 깨움이 전달되지 않았으면(대화 기록에 없음) 한 번만 다시 알린다. 다시 알린 것은 더 확인하지 않는다
        saveOffset(s.state, offset);
        const m = undelivered(input.transcript_path, pending, s.key);
        if (m.length) missed.push(s.text(m));
      }
    }
    if (missed.length) return missed.join('\n');
    let name = null;
    const list = listAgents || require('../agentsReader').readAgents;
    for (;;) {
      if (shouldStop()) return null;
      if (parentPid && !alive(parentPid)) return null; // 세션이 끝났는데 남은 경우
      const fresh = sources.map((s) => readNewLines(s.log, s.offset));
      if (fresh.some((f) => f.lines.length)) {
        try {
          const me = ((await list()) || []).find((s) => s && s.sessionId === id);
          name = (me && me.name) || name;
        } catch {
          // 목록을 못 읽으면 앞서 찾은 이름을 쓴다
        }
        if (!name) {
          // 이름을 모르면 이 줄들을 넘기지 않고 조금 뒤 다시 본다(claude agents를 자주 부르지 않게 30초 간격)
          await sleep(pollMs * 15);
          continue;
        }
        const out = [];
        sources.forEach((s, i) => {
          const mine = fresh[i].lines.filter((l) => s.mine(l, name));
          s.offset = fresh[i].next;
          saveOffset(s.state, s.offset, mine.length ? mine : null);
          if (mine.length) out.push(s.text(mine));
        });
        if (out.length) return out.join('\n');
      } else {
        sources.forEach((s, i) => {
          if (fresh[i].next !== s.offset) {
            s.offset = fresh[i].next;
            saveOffset(s.state, s.offset);
          }
        });
      }
      await sleep(pollMs);
    }
  } finally {
    release(lock);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (require.main === module) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => (raw += d));
  process.stdin.on('end', async () => {
    let text = null;
    try {
      text = await wait(JSON.parse(raw));
    } catch {
      text = null;
    }
    if (text) {
      process.stderr.write(text + '\n');
      process.exit(2);
    }
    process.exit(0);
  });
}

module.exports = { wait, acquire, release, readNewLines, forMe, summarize, message, voiceMessage, alive, lockFile, stateFile, inboxStateFile, inboxFor, undelivered };
