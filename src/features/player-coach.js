/// @diq:begin [A0] Constants & pure helpers
// Passwords (edit here)
// Note: Coach Tools password is also used to unlock chip/target editing.
// Keep these near the top for easy updates.
// Database API bridge. D1/SQLite is the runtime source of truth.
let DIQ_API_AVAILABLE = false;
let DIQ_AUTH_USER = null;
let DIQ_ACTIVE_PRACTICE_ASSIGNMENT_ID = '';
let DIQ_PRACTICE_STATE = {
  pendingCount:0,
  overdueCount:0,
  freePlayAllowed:true,
  lockedAssignmentId:null,
  lockedAssignment:null,
  nextSituation:null,
};
let DIQ_PRACTICE_ADVANCE_ACTION = null;
let DIQ_PRACTICE_NOTICE_SIGNATURE = '';
let _diqTeamSyncTimer = null;
let _diqSituationSyncTimer = null;
let _diqSituationSaveQueue = Promise.resolve();
let _diqTeamSaveQueue = Promise.resolve();
const _diqDirtyTeams = new Set();
const _diqDirtyMembers = new Map();

function diqApiUrl(path){
  return `/api/${String(path || '').replace(/^\/+/, '')}`;
}

async function diqApiRequest(path, options={}){
  const headers = Object.assign({ Accept:'application/json' }, options.headers || {});
  if(options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const response = await fetch(diqApiUrl(path), Object.assign({ credentials:'same-origin' }, options, { headers }));
  let data = null;
  try{ data = await response.json(); }catch(_e){}
  if(!response.ok){
    const err = new Error((data && data.error) || `Database request failed (${response.status}).`);
    err.status = response.status;
    throw err;
  }
  DIQ_API_AVAILABLE = true;
  window.__DIQ_API_AVAILABLE__ = true;
  return data;
}

function showDatabaseUnavailable(error){
  const message = (error && error.message) ? error.message : String(error || 'The database could not be reached.');
  window.__DIQ_DATABASE_ERROR__ = message;
  document.documentElement.dataset.diqDatabase = 'unavailable';
  let panel = document.getElementById('databaseUnavailable');
  if(!panel){
    panel = document.createElement('section');
    panel.id = 'databaseUnavailable';
    panel.setAttribute('role', 'alert');
    panel.className = 'database-unavailable';
    panel.innerHTML = '<div><h1>Database unavailable</h1><p>Diamond Defence could not load its teams, accounts, situations and results.</p><p data-database-error></p><button class="btn btn-primary" type="button">Retry</button></div>';
    panel.querySelector('button').addEventListener('click', ()=>window.location.reload());
    document.body.appendChild(panel);
  }
  const detail = panel.querySelector('[data-database-error]');
  if(detail) detail.textContent = message;
}

function reportDatabaseWriteError(context, error){
  console.error(`[Database] ${context}:`, error);
  if(!error || ![400,401,403].includes(error.status)) showDatabaseUnavailable(error);
  else if(typeof toast === 'function') toast(error.message || `${context} failed.`);
}

function reportAuthenticationError(context, error){
  console.error(`[Authentication] ${context}:`, error);
  if(error?.status === 429) return error.message || 'Too many unsuccessful attempts. Try again later.';
  if(error?.status === 401) return error.message || 'The selected account or password is incorrect.';
  if(error?.status >= 500 && error?.status !== 503) return 'Login service is temporarily unavailable. Please try again.';
  return error?.message || 'Login service is temporarily unavailable. Please try again.';
}

let DIQ_LAST_AUTH_ERROR = '';

function rememberAuthenticationError(context, error){
  DIQ_LAST_AUTH_ERROR = reportAuthenticationError(context, error);
  return DIQ_LAST_AUTH_ERROR;
}

window._diqLastAuthenticationError = ()=>DIQ_LAST_AUTH_ERROR;

async function authenticateStaff(role, password){
  try{
    const result = await diqApiRequest('auth/login', {
      method:'POST',
      body:JSON.stringify({ role, password })
    });
    DIQ_AUTH_USER = result && result.user ? result.user : null;
    window.__DIQ_AUTH_USER__ = DIQ_AUTH_USER;
    await window._diqRefreshSituationAccess?.();
    DIQ_LAST_AUTH_ERROR = '';
    window._diqUpdateAuthNavigation?.();
    if(DIQ_AUTH_USER?.mustChangePassword) queueMicrotask(()=>window._diqOpenAccountSecurity?.({ required:true }));
    return !!(DIQ_AUTH_USER && DIQ_AUTH_USER.role === role);
  }catch(error){
    rememberAuthenticationError('Staff login failed', error);
    return error?.status === 401 ? false : null;
  }
}

let COACH_LOGIN_TEAMS = [];

function renderCoachLoginNames(){
  const teamSelect = document.getElementById('coachLoginTeamSelect');
  const coachSelect = document.getElementById('coachLoginNameSelect');
  if(!teamSelect || !coachSelect) return;
  const team = COACH_LOGIN_TEAMS.find(item=>item.id === teamSelect.value);
  coachSelect.innerHTML = '<option value="">— Select coach —</option>';
  ((team && team.roster) || []).forEach(coach=>{
    const option = document.createElement('option');
    option.value = coach.playerId;
    option.textContent = coach.name || coach.playerId;
    coachSelect.appendChild(option);
  });
  coachSelect.disabled = !team;
}

async function prepareCoachLogin(){
  const teamSelect = document.getElementById('coachLoginTeamSelect');
  if(!teamSelect) return;
  try{
    const result = await diqApiRequest('coaches/options', { cache:'no-store' });
    COACH_LOGIN_TEAMS = Array.isArray(result && result.teams) ? result.teams : [];
    const previous = teamSelect.value;
    teamSelect.innerHTML = '<option value="">— Select team —</option>';
    COACH_LOGIN_TEAMS.forEach(team=>{
      const option = document.createElement('option');
      option.value = team.id;
      option.textContent = team.displayName || team.name || team.id;
      teamSelect.appendChild(option);
    });
    if(COACH_LOGIN_TEAMS.some(team=>team.id === previous)) teamSelect.value = previous;
    renderCoachLoginNames();
  }catch(error){
    const message = document.getElementById('pwMsg');
    if(message) message.textContent = error?.message || 'Coach accounts could not be loaded.';
  }
}

async function authenticateCoach(teamId, coachId, password){
  try{
    const result = await diqApiRequest('auth/login', {
      method:'POST',
      body:JSON.stringify({ role:'coach', teamId, coachId, password })
    });
    DIQ_AUTH_USER = result && result.user ? result.user : null;
    window.__DIQ_AUTH_USER__ = DIQ_AUTH_USER;
    await window._diqRefreshSituationAccess?.();
    DIQ_LAST_AUTH_ERROR = '';
    updateCoachHeaderButton();
    if(DIQ_AUTH_USER?.mustChangePassword) queueMicrotask(()=>window._diqOpenAccountSecurity?.({ required:true }));
    return !!(DIQ_AUTH_USER && DIQ_AUTH_USER.role === 'coach');
  }catch(error){
    rememberAuthenticationError('Coach login failed', error);
    return error?.status === 401 ? false : null;
  }
}

function updateCoachHeaderButton(){
  const button = document.getElementById('coachBtn');
  const identity = document.getElementById('coachIdentity');
  const user = DIQ_AUTH_USER && DIQ_AUTH_USER.role === 'coach' ? DIQ_AUTH_USER : null;
  if(button){
    button.textContent = 'Coach Tools';
    button.dataset.authState = user ? 'logged-in' : 'logged-out';
    button.title = user ? `Open tools for ${user.displayName}` : 'Coach tools';
  }
  if(identity){
    identity.textContent = user
      ? (user.teamName || 'Your team')
      : 'Not logged in';
  }
  window._diqUpdateAuthNavigation?.();
}

async function logoutCoach(){
  return window._diqLogoutCurrentAccount?.();
}

document.getElementById('coachLoginTeamSelect')?.addEventListener('change', renderCoachLoginNames);
window._diqPrepareCoachLogin = prepareCoachLogin;
window._diqAuthenticateCoach = authenticateCoach;
window._diqLogoutCoach = logoutCoach;
window._diqUpdateCoachHeaderButton = updateCoachHeaderButton;

function flushTeamsDatabaseSync(){
  clearTimeout(_diqTeamSyncTimer);
  _diqTeamSyncTimer = null;
  _diqTeamSaveQueue = _diqTeamSaveQueue.then(async ()=>{
    try{
      const teamIds = Array.from(_diqDirtyTeams);
      const memberEntries = Array.from(_diqDirtyMembers.entries());
      _diqDirtyTeams.clear();
      _diqDirtyMembers.clear();

      for(const teamId of teamIds){
        const team = (TEAMS.teams || []).find(item=>item.id === teamId);
        if(!team) continue;
        const creating = !Number.isInteger(Number(team.revision)) || Number(team.revision) < 1;
        const result = await diqApiRequest(creating ? 'admin/teams' : `admin/teams/${encodeURIComponent(team.id)}`, {
          method:creating ? 'POST' : 'PUT',
          headers:creating ? {} : { 'If-Match':String(team.revision) },
          body:JSON.stringify({ id:team.id, name:team.name })
        });
        if(result && result.record) team.revision = result.record.revision;
      }

      for(const [identity] of memberEntries){
        const [teamId, playerId] = identity.split('\u0000');
        const team = (TEAMS.teams || []).find(item=>item.id === teamId);
        const member = team && (team.roster || []).find(item=>item.playerId === playerId);
        if(!team || !member) continue;
        const creating = !Number.isInteger(Number(member.revision)) || Number(member.revision) < 1;
        const result = await diqApiRequest(
          creating
            ? `admin/teams/${encodeURIComponent(teamId)}/members`
            : `admin/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(playerId)}`,
          {
            method:creating ? 'POST' : 'PUT',
            headers:creating ? {} : { 'If-Match':String(member.revision) },
            body:JSON.stringify({
              userId:playerId,
              name:member.name,
              number:member.number,
              role:member.role || 'player',
              ...(member.password ? { password:member.password } : {})
            })
          }
        );
        if(result && result.record){
          member.revision = result.record.revision;
          member.userRevision = result.record.userRevision;
          delete member.password;
        }
      }
    }catch(error){
      reportDatabaseWriteError('Team save failed', error);
      throw error;
    }
  });
  return _diqTeamSaveQueue;
}

function queueTeamsDatabaseSync(){
  clearTimeout(_diqTeamSyncTimer);
  _diqTeamSyncTimer = setTimeout(()=>{ void flushTeamsDatabaseSync(); }, 450);
}

function queueSituationDatabaseSync(situation){
  if(!situation || !situation.key) return;
  clearTimeout(_diqSituationSyncTimer);
  const snapshot = JSON.parse(JSON.stringify(situation));
  _diqSituationSyncTimer = setTimeout(()=>{
    _diqSituationSaveQueue = _diqSituationSaveQueue.then(async ()=>{
      const live = (typeof SITUATIONS !== 'undefined' ? SITUATIONS : []).find(item=>item.key === snapshot.key);
      const revision = Number(live && live.revision);
      const creating = !Number.isInteger(revision) || revision < 1;
      const result = await diqApiRequest(
        creating ? 'situations' : `situations/${encodeURIComponent(snapshot.key)}`,
        {
          method:creating ? 'POST' : 'PUT',
          headers:creating ? {} : { 'If-Match':String(revision) },
          body:JSON.stringify(snapshot)
        }
      );
      if(live && result && result.record) live.revision = result.record.revision;
    }).catch(error=>reportDatabaseWriteError('Situation save failed', error));
  }, 500);
}

async function deleteSituationFromDatabase(key, revision){
  if(!key) return;
  try{
    await diqApiRequest(`situations/${encodeURIComponent(key)}`, {
      method:'DELETE',
      headers:{ 'If-Match':String(revision) }
    });
  }catch(error){ reportDatabaseWriteError('Situation delete failed', error); }
}

window._diqApiRequest = diqApiRequest;
window._diqAuthenticateStaff = authenticateStaff;
window._diqQueueSituationSave = queueSituationDatabaseSync;
window._diqDeleteSituation = deleteSituationFromDatabase;
window._diqFlushTeamDatabaseSync = flushTeamsDatabaseSync;

window.DIQ_TEACHING_CATEGORIES = Object.freeze([
  { id:'cutoffs-relays', label:'Cutoffs & Relays' },
  { id:'backups-rotations', label:'Backups & Rotations' },
  { id:'force-plays', label:'Force Plays' },
  { id:'fly-ball-priority', label:'Fly-Ball Priority' },
  { id:'rundowns', label:'Rundowns' },
  { id:'bunt-defense', label:'Bunt Defense' },
  { id:'first-third-defense', label:'First-and-Third Defense' },
  { id:'double-plays', label:'Double Plays' },
  { id:'base-coverage', label:'Base Coverage' },
  { id:'pitcher-catcher-responsibilities', label:'Pitcher & Catcher Responsibilities' },
  { id:'tag-ups-sacrifice-flies', label:'Tag-Ups & Sacrifice Flies' },
  { id:'situational-alignment', label:'Situational Alignment' },
]);

// Patch map (JS):
// [A0] Boot / globals
// [A1] Utilities + storage
// [A2] Marker scaling + layout
// [A3] Situation model + selection
// [A4] Targets + tolerance + notes
// [A5] Export / import (situations, results, teams)
// [A6] Player login + database-backed results
// [A7] Coach tools + database-backed results viewer + situation proposals
// Keep begin/end markers intact for patching.
/** @typedef {{ x:number, y:number }} Pt */
/** @typedef {{ [posId:string]: Pt }} Starts */
/** @typedef {{ [posId:string]: {x:number,y:number,tol:number} }} Targets */
/** @typedef {{ first:boolean, second:boolean, third:boolean }} RunnersOn */
/** @typedef {{
 *   key:string, title:string, desc:string, category:string,
 *   difficulty:'foundational'|'intermediate'|'advanced',
 *   primaryCategory:string, relatedCategories:string[],
 *   starts?:Starts, targets?:Targets,
 *   hit?:Pt, hitType?:'line'|'popup'|'grounder',
 *   batterAdvance?:number,
 *   playOutcome?:{result:string,batterResult:'out'|'first'|'second'|'third'|'home',outsRecorded:number,batterOutType?:string,batterOutOrder?:number,reviewStatus:'ready'|'needs_review'},
 *   runnerOutcomes?:Array<{startingBase:'first'|'second'|'third',result:'hold'|'second'|'third'|'home'|'out',outType?:string,outOrder?:number,taggedUp:boolean}>,
 *   outs?:0|1|2,
 *   runnersOn?:RunnersOn
 * }} Situation */

/** “enum” of position ids, frozen for safety */
const POS_IDS = Object.freeze(['P','C','1B','2B','SS','3B','LF','CF','RF']);

/** Don’t let defaults accidentally change at runtime */
const { DEFAULT_STARTS, IMG_W, IMG_H, DEFAULT_TOL, HOME_NATIVE, BASES_NATIVE } = window._diqFieldGeometry;

const TIMER_START_SECS = 60;
let _timerId = null;
let _timerSecs = TIMER_START_SECS;

// --- Player identity + per-situation results (database-backed) ---

  // --- Player identity (base random id + user-entered metadata) ---
  function slugify(str){
    return String(str || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
  }

  let PLAYER_BASE_ID = 'anonymous';
  let PLAYER_META = {team:"", name:"", number:""};

  // Ensure cached player session is loaded (and base id exists) on page load.
  // Safe to call multiple times.
  function ensurePlayerMeta(){
    PLAYER_META = (PLAYER_META && typeof PLAYER_META === 'object') ? PLAYER_META : {team:"", name:"", number:""};
    if(typeof PLAYER_META.team !== 'string') PLAYER_META.team = (PLAYER_META.team!=null ? String(PLAYER_META.team) : "");
    if(typeof PLAYER_META.name !== 'string') PLAYER_META.name = (PLAYER_META.name!=null ? String(PLAYER_META.name) : "");
    if(typeof PLAYER_META.number !== 'string') PLAYER_META.number = (PLAYER_META.number!=null ? String(PLAYER_META.number) : "");
    try{ refreshPlayerLoginUI(); }catch(_e){}
  }

  function buildPlayerId(){
    const m = (PLAYER_META && typeof PLAYER_META === 'object') ? PLAYER_META : {team:"", name:"", number:""};
    const teamSlug = slugify(m.team) || "team";
    const nameSlug = slugify(m.name) || "player";
    const num = String(m.number || "").trim().replace(/\s+/g,"");
    const numSafe = num ? num.replace(/[^0-9a-zA-Z-]/g,"") : "0";
    return `${PLAYER_BASE_ID}-${teamSlug}-${nameSlug}-${numSafe}`;
  }

  function getPlayerId(){
    return (DIQ_AUTH_USER && DIQ_AUTH_USER.role === 'player' && DIQ_AUTH_USER.id)
      ? String(DIQ_AUTH_USER.id)
      : 'anonymous';
  }

  // --- Teams (Coach-managed) + Player Login ---
  let TEAMS = { version: 1, teams: [] };

  function slugifyLoose(str){
    return String(str || "")
      .trim()
      .toLowerCase()
      .replace(/['"]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function deepClone(obj){
    return JSON.parse(JSON.stringify(obj));
  }

  function normalizeTeamsData(data){
  // Accept multiple top-level keys to be forgiving with hand-edited JSON
  const rawTeams =
    (data && (data.teams || data.Teams || data.TEAMS)) || [];
  const teamsArr = Array.isArray(rawTeams) ? rawTeams : [];

  const out = { version: 1, teams: [] };
  teamsArr.forEach((t, i)=>{
    const name = String((t && (t.name || t.team || t.teamName || t.Team || t.TeamName)) || '').trim();
    const id = String((t && (t.id || t.teamId || t.slug)) || (name ? slugify(name) : ('team-' + (i+1))));
    const rawRoster =
      (t && (t.roster || t.Roster || t.players || t.Players || t.playerList)) || [];
    const rosterArr = Array.isArray(rawRoster) ? rawRoster : [];

    const roster = rosterArr.map((p, j)=>{
      const playerName = String((p && (p.name || p.playerName || p.player || p.PlayerName)) || '').trim();
      const playerNumber = String((p && (p.number || p.playerNumber || p.num || p.PlayerNumber)) || '').trim();
      const password = String((p && (p.password || p.pass || p.pin || p.PlayerPassword)) || '').trim();
      const playerId = String((p && (p.playerId || p.id)) || '').trim();
      return {
        name: playerName,
        number: playerNumber,
        password,
        playerId,
        role: (p && p.role) === 'coach' ? 'coach' : 'player',
        revision: Number(p && p.revision) || 0,
        userRevision: Number(p && p.userRevision) || 0,
        active: !p || p.active !== false
      };
    }).filter(p=>p.name && p.number);

    out.teams.push({
      id,
      name,
      revision:Number(t && t.revision) || 0,
      active:!t || t.active !== false,
      roster:roster.map(p => ({ ...p, playerId:computeRosterPlayerId({id, name}, p) }))
    });
  });

  return out;
}

function computeRosterPlayerId(teamObj, playerObj){
  // Compatibility fallback for old roster entries that did not include IDs.
  if (playerObj && playerObj.playerId) return String(playerObj.playerId);
  const teamSlug = slugifyLoose(teamObj && (teamObj.name || teamObj.id) ? (teamObj.name || teamObj.id) : "team") || "team";
  const nameSlug = slugifyLoose(playerObj && playerObj.name ? playerObj.name : "") || "player";
  const num = String(playerObj && playerObj.number != null ? playerObj.number : "").trim().replace(/\s+/g,"");
  const numSafe = num ? num.replace(/[^0-9a-zA-Z-]/g,"") : "0";
  return `${teamSlug}-${nameSlug}-${numSafe}`;
}

  function saveTeamsToLocal(teamId, memberId){
    if(teamId && memberId){
      _diqDirtyMembers.set(`${teamId}\u0000${memberId}`, true);
    }else if(teamId){
      _diqDirtyTeams.add(String(teamId));
    }else{
      (TEAMS.teams || []).forEach(team=>{
        _diqDirtyTeams.add(String(team.id));
        (team.roster || []).forEach(member=>{
          _diqDirtyMembers.set(`${team.id}\u0000${member.playerId}`, true);
        });
      });
    }
    queueTeamsDatabaseSync();
  }

  async function loadTeamsFromJson(){
    const data = await diqApiRequest('teams/options', { cache:'no-store' });
    TEAMS = normalizeTeamsData(data);
}

  // @diq:begin [A13] Teams CSV upload
  function _csvParseLine(line, delim){
    const out = [];
    let cur = '';
    let inQ = false;
    for(let i=0;i<line.length;i++){
      const ch = line[i];
      if(inQ){
        if(ch === '"'){
          if(line[i+1] === '"'){ cur += '"'; i++; }
          else inQ = false;
        }else{
          cur += ch;
        }
      }else{
        if(ch === '"') inQ = true;
        else if(ch === delim){ out.push(cur); cur=''; }
        else cur += ch;
      }
    }
    out.push(cur);
    return out;
  }

  function parseDelimited(text){
    const raw = String(text || '').replace(/\r\n/g,'\n').replace(/\r/g,'\n');
    const lines = raw.split('\n').filter(l=>l.trim().length>0);
    if(lines.length === 0) return { headers: [], rows: [] };

    const first = lines[0];
    const comma = (first.match(/,/g)||[]).length;
    const tab = (first.match(/\t/g)||[]).length;
    const delim = tab > comma ? '\t' : ',';

    const headers = _csvParseLine(lines[0], delim).map(h=>String(h||'').trim());
    const rows = [];
    for(let i=1;i<lines.length;i++){
      const cols = _csvParseLine(lines[i], delim);
      if(cols.every(c=>String(c||'').trim()==='')) continue;
      const obj = {};
      for(let j=0;j<headers.length;j++){
        obj[headers[j]] = (cols[j]==null ? '' : String(cols[j]).trim());
      }
      rows.push(obj);
    }
    return { headers, rows };
  }

  function _truthyRemove(v){
    const s = String(v||'').trim().toLowerCase();
    return s==='1' || s==='y' || s==='yes' || s==='true' || s==='remove' || s==='delete';
  }

  function _csvEscape(v){
    const s = String(v ?? '');
    if(/[",\n\r\t]/.test(s)){
      return '"' + s.replace(/"/g,'""') + '"';
    }
    return s;
  }

  function _detectDelim(line){
    const comma = (String(line||'').match(/,/g)||[]).length;
    const tab = (String(line||'').match(/\t/g)||[]).length;
    return tab > comma ? '\t' : ',';
  }

  // Parse the v3 block CSV:
  // [TEAMS] team_name,remove
  // [PLAYERS] team_name,player_name,player_number,player_password,remove
  function parseTeamsCsvV3(text){
    const raw = String(text || '').replace(/\r\n/g,'\n').replace(/\r/g,'\n');
    const lines = raw.split('\n').map(l=>l.trim()).filter(l=>l.length>0);

    const sections = { TEAMS: [], PLAYERS: [] };
    let cur = null;
    for(const line of lines){
      const up = line.toUpperCase();
      if(up === '[TEAMS]'){ cur = 'TEAMS'; continue; }
      if(up === '[PLAYERS]'){ cur = 'PLAYERS'; continue; }
      if(cur) sections[cur].push(line);
    }

    const parseSection = (arr)=>{
      if(!arr || arr.length===0) return { headers:[], rows:[] };
      const delim = _detectDelim(arr[0]);
      const headers = _csvParseLine(arr[0], delim).map(h=>String(h||'').trim());
      const rows = [];
      for(let i=1;i<arr.length;i++){
        const cols = _csvParseLine(arr[i], delim);
        if(cols.every(c=>String(c||'').trim()==='')) continue;
        const obj = {};
        for(let j=0;j<headers.length;j++){
          obj[headers[j]] = (cols[j]==null ? '' : String(cols[j]).trim());
        }
        rows.push(obj);
      }
      return { headers, rows };
    };

    return { teams: parseSection(sections.TEAMS), players: parseSection(sections.PLAYERS) };
  }

  function applyTeamsCsvV3(parsed){
    const out = { teams:0, players:0, removedTeams:0, removedPlayers:0 };

    const mapHeaders = (headers)=>{
      const m = {};
      (headers||[]).forEach(h=>{
        const k = String(h||'').trim().toLowerCase();
        if(k) m[k]=h;
      });
      return m;
    };

    const get = (row, headerMap, key, alts=[])=>{
      const lk = String(key).toLowerCase();
      if(headerMap[lk]) return row[headerMap[lk]];
      for(const a of alts){
        const la = String(a).toLowerCase();
        if(headerMap[la]) return row[headerMap[la]];
      }
      for(const k in row){
        const kl = String(k).trim().toLowerCase();
        if(kl===lk) return row[k];
        for(const a of alts){
          if(kl===String(a).trim().toLowerCase()) return row[k];
        }
      }
      return '';
    };

    const findTeamByNameLocal = (name)=>{
      const n = String(name||'').trim().toLowerCase();
      const list = (TEAMS && Array.isArray(TEAMS.teams)) ? TEAMS.teams : [];
      for(const t of list){
        if(String(t.name||'').trim().toLowerCase() === n) return t;
      }
      return null;
    };

    // --- TEAMS ---
    const th = mapHeaders(parsed.teams.headers);
    for(const r of (parsed.teams.rows||[])){
      const teamName = String(get(r, th, 'team_name', ['team','name','team name','teamname'])).trim();
      if(!teamName) continue;

      const remove = _truthyRemove(get(r, th, 'remove', ['rm','delete','remove?']));

      const existing = findTeamByNameLocal(teamName);
      if(remove){
        if(existing){
          removeTeam(existing.id);
          out.removedTeams++;
        }
        continue;
      }

      if(!existing){
        upsertTeam(teamName);
        out.teams++;
      }
    }

    // --- PLAYERS ---
    const ph = mapHeaders(parsed.players.headers);
    for(const r of (parsed.players.rows||[])){
      const teamName = String(get(r, ph, 'team_name', ['team','team name','teamname'])).trim();
      const playerName = String(get(r, ph, 'player_name', ['player','name','player name','playername'])).trim();
      const playerNum  = String(get(r, ph, 'player_number', ['number','player number','playernumber','jersey','jersey number'])).trim();
      const password   = String(get(r, ph, 'player_password', ['password','pin','passcode','player password','playerpassword'])).trim();
      const remove = _truthyRemove(get(r, ph, 'remove', ['rm','delete','remove?']));

      if(!teamName) continue;
      if(!playerName && !playerNum) continue;

      let t = findTeamByNameLocal(teamName);
      if(!t){
        t = upsertTeam(teamName);
        out.teams++;
      }

      if(remove){
        const roster = Array.isArray(t.roster) ? t.roster : [];
        let target = null;

        if(playerNum){
          target = roster.find(p => String(p.number||'').trim() === String(playerNum).trim()) || null;
          if(target && playerName){
            const t2 = roster.find(p => String(p.number||'').trim() === String(playerNum).trim() && String(p.name||'').trim().toLowerCase() === playerName.trim().toLowerCase());
            if(t2) target = t2;
          }
        }
        if(!target && playerName){
          target = roster.find(p => String(p.name||'').trim().toLowerCase() === playerName.trim().toLowerCase()) || null;
        }
        if(!target && playerNum){
          target = roster.find(p => String(p.number||'').trim() === String(playerNum).trim()) || null;
        }

        if(target && target.playerId){
          removePlayer(t.id, target.playerId);
          out.removedPlayers++;
        }
        continue;
      }

      // Upsert: require name+number; password is optional (blank preserves existing when possible)
      if(playerName && playerNum){
        const existingRoster = Array.isArray(t.roster) ? t.roster : [];
        const ex = existingRoster.find(p => String(p.number||'').trim() === String(playerNum).trim() && String(p.name||'').trim().toLowerCase() === playerName.trim().toLowerCase()) || null;
        const passToSet = password ? password : (ex && ex.password ? ex.password : '');
        upsertPlayer(t.id, playerName, playerNum, passToSet);
        out.players++;
      }
    }

    TEAMS = normalizeTeamsData(TEAMS);
    saveTeamsToLocal();
    refreshTeamsUIAll();
    if(typeof adminRefreshAll === 'function') adminRefreshAll();
    return out;
  }

  // Backward-compatible: accept legacy v2 flat CSV OR v3 block CSV.
  function importTeamsFromCsvText(text){
    const raw = String(text || '');
    if(/\[\s*TEAMS\s*\]/i.test(raw) && /\[\s*PLAYERS\s*\]/i.test(raw)){
      const parsed = parseTeamsCsvV3(raw);
      return applyTeamsCsvV3(parsed);
    }
    const parsed = parseDelimited(raw);
    return applyTeamsRosterRows(parsed.rows, parsed.headers);
  }

  function applyTeamsRosterRows(rows, headers){
    // Legacy v2 flat CSV importer (kept for backward compatibility)
    if(!Array.isArray(rows) || rows.length===0) return { teams:0, players:0, removedTeams:0, removedPlayers:0 };

    const headerMap = {};
    (headers||[]).forEach(h=>{
      const k = String(h||'').trim().toLowerCase();
      if(k) headerMap[k]=h;
    });

    const get = (row, key, alts=[])=>{
      const lk = String(key).toLowerCase();
      if(headerMap[lk]) return row[headerMap[lk]];
      for(const a of alts){
        const la = String(a).toLowerCase();
        if(headerMap[la]) return row[headerMap[la]];
      }
      for(const k in row){
        if(String(k).trim().toLowerCase()===lk) return row[k];
        for(const a of alts){
          if(String(k).trim().toLowerCase()===String(a).trim().toLowerCase()) return row[k];
        }
      }
      return '';
    };

    const findTeamByNameLocal = (name)=>{
      const n = String(name||'').trim().toLowerCase();
      const list = (TEAMS && Array.isArray(TEAMS.teams)) ? TEAMS.teams : [];
      for(const t of list){
        if(String(t.name||'').trim().toLowerCase() === n) return t;
      }
      return null;
    };

    const normAction = (a)=>{
      const v = String(a||'').trim().toLowerCase();
      if(!v) return '';
      if(v==='remove' || v==='delete' || v==='del' || v==='rm') return 'remove';
      if(v==='add' || v==='update' || v==='upsert') return 'add';
      return v;
    };

    let teamAdds=0, playerAdds=0, removedTeams=0, removedPlayers=0;

    for(const r of rows){
      const teamName = String(get(r,'Team Name',['Team','TeamName'])).trim();
      if(!teamName) continue;

      const playerName = String(get(r,'Player Name',['Player','Name','PlayerName'])).trim();
      const playerNum  = String(get(r,'Player Number',['Number','PlayerNumber','Jersey','Jersey Number'])).trim();
      const password   = String(get(r,'Player Password',['Password','Passcode','PIN','Pin'])).trim();
      const actionRaw  = get(r,'Action',['Op','Operation','Mode']);
      const action = normAction(actionRaw);

      let t = findTeamByNameLocal(teamName);

      const hasAnyPlayerFields = !!(playerName || playerNum);
      if(action === 'remove' && !hasAnyPlayerFields){
        if(t){
          removeTeam(t.id);
          removedTeams++;
        }
        continue;
      }

      if(!t){
        t = upsertTeam(teamName);
        teamAdds++;
      }

      if(action === 'remove' && t){
        const roster = Array.isArray(t.roster) ? t.roster : [];
        let target = null;

        if(playerNum){
          target = roster.find(p => String(p.number||'').trim() === String(playerNum).trim()) || null;
          if(target && playerName){
            const t2 = roster.find(p => String(p.number||'').trim() === String(playerNum).trim() && String(p.name||'').trim().toLowerCase() === playerName.trim().toLowerCase());
            if(t2) target = t2;
          }
        }
        if(!target && playerName){
          target = roster.find(p => String(p.name||'').trim().toLowerCase() === playerName.trim().toLowerCase()) || null;
        }

        if(target && target.playerId){
          removePlayer(t.id, target.playerId);
          removedPlayers++;
        }
        continue;
      }

      if(t && playerName && playerNum && password){
        const before = (t.roster||[]).length;
        upsertPlayer(t.id, playerName, playerNum, password);
        const after = (t.roster||[]).length;
        if(after >= before) playerAdds++;
      }
    }

    TEAMS = normalizeTeamsData(TEAMS);
    saveTeamsToLocal();
    refreshTeamsUIAll();
    if(typeof adminRefreshAll === 'function') adminRefreshAll();
    return { teams:teamAdds, players:playerAdds, removedTeams, removedPlayers };
  }

  function downloadTeamsCsvTemplate(){
    // v3 clean template (no comment rows)
    const csv = [
      '[TEAMS]',
      'team_name,remove',
      '',
      '[PLAYERS]',
      'team_name,player_name,player_number,player_password,remove'
    ].join('\n');
    downloadText('diamondiq_teams_template_v3.csv', csv, 'text/csv');
  }

  function downloadSelectedTeamCsvV3(teamId){
    const id = String(teamId||'').trim();
    if(!id) return null;
    const t = findTeam(id);
    if(!t) return null;

    const lines = [];
    lines.push('[TEAMS]');
    lines.push('team_name,remove');
    lines.push([t.name||'', ''].map(_csvEscape).join(','));
    lines.push('');
    lines.push('[PLAYERS]');
    lines.push('team_name,player_name,player_number,player_password,remove');

    const roster = Array.isArray(t.roster) ? t.roster.slice() : [];
    roster.sort((a,b)=> String(a.number||'').localeCompare(String(b.number||''), undefined, {numeric:true, sensitivity:'base'}) || String(a.name||'').localeCompare(String(b.name||'')));
    for(const p of roster){
      lines.push([t.name||'', p.name||'', p.number!=null ? String(p.number) : '', p.password||'', ''].map(_csvEscape).join(','));
    }
    return lines.join('\n');
  }

  // @diq:end [A13] 


  function findTeam(teamId){
  const id = String(teamId || "").trim();
  if(!id) return null;
  const want = id;
  const wantSlug = slugifyLoose(id);
  return (TEAMS.teams || []).find(t => t.id === want || t.id === wantSlug || slugifyLoose(t.name) === wantSlug) || null;
}
  function findPlayer(teamId, playerId){
  const t = findTeam(teamId);
  if(!t) return null;
  const pid = String(playerId || "").trim();
  const pidSlug = slugifyLoose(pid);
  return (t.roster || []).find(p => p.playerId === pid || slugifyLoose(p.playerId) === pidSlug) || null;
}

  // --- Coach TEAMS UI wiring ---
  const coachTeamSelect = document.getElementById("coachTeamSelect");
  const coachTeamName = document.getElementById("coachTeamName");
  const coachTeamAddBtn = document.getElementById("coachTeamAddBtn");
  const coachTeamUpdateBtn = document.getElementById("coachTeamUpdateBtn");
  const coachTeamRemoveBtn = document.getElementById("coachTeamRemoveBtn");

  const coachResultsWorkspace = document.getElementById('coachResultsWorkspace');
  const coachResultsPlayerSelect = document.getElementById('coachResultsPlayerSelect');
  const coachResultsSeasonSelect = document.getElementById('coachResultsSeasonSelect');
  const coachResultsAssignmentSelect = document.getElementById('coachResultsAssignmentSelect');
  const coachResultsSituationSelect = document.getElementById('coachResultsSituationSelect');
  const coachResultsDifficultySelect = document.getElementById('coachResultsDifficultySelect');
  const coachResultsCategorySelect = document.getElementById('coachResultsCategorySelect');
  const coachResultsActivitySelect = document.getElementById('coachResultsActivitySelect');
  const coachResultsOutcomeSelect = document.getElementById('coachResultsOutcomeSelect');
  const coachResultsDateFrom = document.getElementById('coachResultsDateFrom');
  const coachResultsDateTo = document.getElementById('coachResultsDateTo');
  const coachResultsStatus = document.getElementById('coachResultsStatus');
  const coachResultsSummary = document.getElementById('coachResultsSummary');
  const coachDevelopmentInsights = document.getElementById('coachDevelopmentInsights');
  const coachDevelopmentContent = document.getElementById('coachDevelopmentContent');
  const coachResultsList = document.getElementById('coachResultsList');
  const coachResultsPagination = document.getElementById('coachResultsPagination');
  const practiceWorkspace = document.getElementById('practiceWorkspace');
  const playerPracticeView = document.getElementById('playerPracticeView');
  const coachPracticeView = document.getElementById('coachPracticeView');
  const playerPracticeStatus = document.getElementById('playerPracticeStatus');
  const playerPracticeList = document.getElementById('playerPracticeList');
  const playerPracticePagination = document.getElementById('playerPracticePagination');
  const coachPracticeStatus = document.getElementById('coachPracticeStatus');
  const coachPracticeList = document.getElementById('coachPracticeList');
  const coachPracticePagination = document.getElementById('coachPracticePagination');
  const practiceAssignmentForm = document.getElementById('practiceAssignmentForm');
  const practiceTitle = document.getElementById('practiceTitle');
  const practiceDueAt = document.getElementById('practiceDueAt');
  const practiceInstructions = document.getElementById('practiceInstructions');
  const practicePlayerChoices = document.getElementById('practicePlayerChoices');
  const practiceSituationChoices = document.getElementById('practiceSituationChoices');
  const practiceSituationSearch = document.getElementById('practiceSituationSearch');
  const practiceSituationCategory = document.getElementById('practiceSituationCategory');
  const practiceSituationDifficulty = document.getElementById('practiceSituationDifficulty');
  const practiceSituationFilterSummary = document.getElementById('practiceSituationFilterSummary');
  const practiceFormEyebrow = document.getElementById('practiceFormEyebrow');
  const practiceFormTitle = document.getElementById('practiceFormTitle');
  const practiceCancelEdit = document.getElementById('practiceCancelEdit');
  const practiceSaveDraft = document.getElementById('practiceSaveDraft');
  const practicePublish = document.getElementById('practicePublish');
  const practiceLifecycleTabs = document.getElementById('practiceLifecycleTabs');
  const practiceSearch = document.getElementById('practiceSearch');
  const practiceSort = document.getElementById('practiceSort');
  let coachResultsPage = 1;
  let coachResultsRequest = 0;
  let coachPracticeRequest = 0;
  let coachResultsAppliedFilters = {};
  let coachReviewView = 'overview';
  let trainingReviewFromPlayers = false;
  let coachResultsOptionsTeamId = '';
  let coachResultsAggregateCache = { key:'', summary:null, insights:null };
  let playerPracticePage = 1;
  let playerPracticeViewFilter = 'pending';
  let playerPracticeRequest = 0;
  let coachPracticePage = 1;
  let playerPracticeAssignments = [];
  let coachPracticeAssignments = [];
  let coachPracticeViewFilter = 'active';
  let practiceEditingAssignment = null;
  let trainingPracticePane = 'list';
  let trainingPracticeListScroll = 0;
  let trainingPracticeSelectedId = '';

  function escapeHtml(value){
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
    })[character]);
  }

  function setPracticeStatus(element, message='', state=''){
    if(!element) return;
    element.textContent = message;
    element.className = `operation-status${state ? ` is-${state}` : ''}`;
  }

  function normalizedPracticeState(state){
    const pendingCount = Math.max(0, Number(state?.pendingCount || 0));
    return {
      pendingCount,
      overdueCount:Math.max(0, Number(state?.overdueCount || 0)),
      nextDueAt:state?.nextDueAt || null,
      freePlayAllowed:state?.freePlayAllowed !== false && pendingCount === 0,
      lockedAssignmentId:state?.lockedAssignmentId || null,
      lockedAssignment:state?.lockedAssignment || null,
      nextSituation:state?.nextSituation || null,
    };
  }

  function updatePracticeNavigation(){
    const practice = document.getElementById('practiceToggle');
    const playbook = document.getElementById('playbookBrowserToggle');
    const random = document.getElementById('randomSitBtn');
    const user = DIQ_AUTH_USER || window.__DIQ_AUTH_USER__;
    const pending = user?.role === 'player' && DIQ_PRACTICE_STATE.pendingCount > 0;
    const context = document.getElementById('playerPracticeContext');
    const assignment = user?.role === 'player' ? DIQ_PRACTICE_STATE.lockedAssignment : null;
    if (context) {
      const situations = assignment?.situations || [];
      const completed = situations.filter(item => item.progressStatus === 'completed').length;
      context.textContent = assignment ? `${assignment.title} · ${completed} of ${situations.length} complete` : '';
      context.hidden = !assignment;
    }
    const freePracticeLabel = document.getElementById('fieldPracticeLabel');
    if (freePracticeLabel) {
      freePracticeLabel.hidden = Boolean(assignment);
      freePracticeLabel.textContent = pending ? 'Assigned practice' : 'Free practice';
      freePracticeLabel.dataset.practiceMode = pending || assignment ? 'assigned' : 'free';
    }
    if(practice){
      let label = practice.querySelector('.practice-toggle-label');
      let count = practice.querySelector('.practice-toggle-count');
      if(!label || !count){
        label = document.createElement('span');
        label.className = 'practice-toggle-label';
        count = document.createElement('span');
        count.className = 'practice-toggle-count hidden';
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        for (const [key, value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'})) icon.setAttribute(key, value);
        icon.classList.add('header-nav-icon');
        icon.innerHTML = '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2 M12 11h4 M12 16h4 M8 11h.01 M8 16h.01"/>';
        practice.replaceChildren(icon, label, count);
      }
      label.textContent = 'Assignments';
      count.textContent = String(DIQ_PRACTICE_STATE.pendingCount);
      count.setAttribute('aria-hidden', 'true');
      count.classList.toggle('hidden', !pending);
      practice.classList.toggle('has-pending-practice', pending);
      const deadline = practiceDeadline({dueAt:DIQ_PRACTICE_STATE.nextDueAt,overdue:DIQ_PRACTICE_STATE.overdueCount > 0});
      count.dataset.urgency = pending ? deadline.tone : 'neutral';
      const urgency = deadline.tone !== 'neutral' ? `, ${deadline.label.toLowerCase()}` : '';
      const description = pending
        ? `Assignments, ${DIQ_PRACTICE_STATE.pendingCount} ${DIQ_PRACTICE_STATE.pendingCount === 1 ? 'practice' : 'practices'} to complete${urgency}`
        : 'Assignments';
      practice.setAttribute('aria-label',description);
      practice.title = pending ? description : '';
    }
    if(playbook){
      playbook.disabled = Boolean(pending);
      playbook.title = pending ? 'Complete all assigned practice before opening the Situation Library.' : '';
    }
    if(random){
      random.disabled = !user || Boolean(pending);
      random.title = pending ? 'Complete all assigned practice before choosing a random situation.' : '';
    }
    window._diqApplyGameAccess?.();
  }

  function applyPracticeState(state, options={}){
    DIQ_PRACTICE_STATE = normalizedPracticeState(state);
    window.__DIQ_PRACTICE_STATE__ = DIQ_PRACTICE_STATE;
    DIQ_ACTIVE_PRACTICE_ASSIGNMENT_ID = DIQ_PRACTICE_STATE.lockedAssignmentId || '';
    updatePracticeNavigation();
    window._diqRefreshPlayerPresentation?.();
    // Pending work stays visible in navigation and the field; avoid duplicate toasts.
    return DIQ_PRACTICE_STATE;
  }

  async function refreshPlayerPracticeState(options={}){
    const user = DIQ_AUTH_USER || window.__DIQ_AUTH_USER__;
    if(user?.role !== 'player' || user.mustChangePassword) return applyPracticeState(null);
    const state = await diqApiRequest('practice/status', { cache:'no-store' });
    return applyPracticeState(state, options);
  }

  function clearPracticeAdvanceError(){
    const error=document.getElementById('practiceAdvanceError');
    if(error){error.textContent='';error.hidden=true;}
  }
  function hidePracticeAdvance(){
    clearPracticeAdvanceError();
    document.getElementById('practiceAdvancePanel')?.classList.add('hidden');
    DIQ_PRACTICE_ADVANCE_ACTION = null;
  }

  function showPracticeAdvance(state, options={}){
    clearPracticeAdvanceError();
    const panel = document.getElementById('practiceAdvancePanel');
    const title = document.getElementById('practiceAdvanceTitle');
    const message = document.getElementById('practiceAdvanceMessage');
    const button = document.getElementById('practiceAdvanceButton');
    if(!panel || !title || !message || !button) return;
    if(state.lockedAssignmentId && state.nextSituation){
      title.textContent = options.interrupted ? 'Attempt ended' : 'Situation complete';
      message.textContent = `Next: ${practiceSituationLabel(state.nextSituation)}`;
      button.textContent = 'Next assigned situation';
      DIQ_PRACTICE_ADVANCE_ACTION = { type:'continue', assignmentId:state.lockedAssignmentId };
    }else if(state.pendingCount > 0){
      title.textContent = 'Assignment complete';
      message.textContent = 'Choose your next pending practice assignment.';
      button.textContent = 'Back to Assignments';
      DIQ_PRACTICE_ADVANCE_ACTION = { type:'practice-list' };
    }else{
      title.textContent = 'Practice complete';
      message.textContent = 'You have completed all assigned situations.';
      button.textContent = 'Back to Assignments';
      DIQ_PRACTICE_ADVANCE_ACTION = { type:'practice-list' };
    }
    panel.classList.remove('hidden');
    refreshGuideText();
  }

  let practiceStartPending=false;
  function lockPracticeButtons(buttons,label){
    const previous=[...buttons].filter(Boolean).map(button=>({button,disabled:button.disabled,text:button.textContent}));
    for(const {button} of previous){button.disabled=true;button.setAttribute('aria-busy','true');if(label)button.textContent=label;}
    return()=>{for(const {button,disabled,text} of previous){button.disabled=disabled;button.removeAttribute('aria-busy');if(label)button.textContent=text;}};
  }
  async function startGuidedPractice(assignmentId){
    if(practiceStartPending)return;
    practiceStartPending=true;
    const continuation=DIQ_PRACTICE_ADVANCE_ACTION?.type==='continue'&&DIQ_PRACTICE_ADVANCE_ACTION.assignmentId===assignmentId;
    clearPracticeAdvanceError();
    const unlock=lockPracticeButtons(document.querySelectorAll('[data-practice-start],#practiceAdvanceButton'),'Preparing…');
    setPracticeStatus(playerPracticeStatus, 'Preparing your next situation…');
    try{
      const state = await diqApiRequest(`practice/assignments/${encodeURIComponent(assignmentId)}/start`, { method:'POST' });
      applyPracticeState(state);
      if(!state.nextSituation?.situationKey || !state.nextSituation?.situation){
        throw new Error('The next assigned situation could not be loaded.');
      }
      window._diqSelectPracticeSituation?.(
        state.nextSituation.situationKey,
        state.lockedAssignmentId,
        state.nextSituation.situation,
      );
      hidePracticeAdvance();
      showFieldWorkspace();
      setPracticeStatus(playerPracticeStatus);
    }catch(error){
      const message=error?.message || 'Practice could not be started.';
      setPracticeStatus(playerPracticeStatus, message, 'error');
      await refreshPlayerPracticeState().catch(()=>null);
      if(continuation){
        const inlineError=document.getElementById('practiceAdvanceError');
        if(inlineError){inlineError.textContent=`${message} Select Next assigned situation to retry, or open Assignments to review your practice.`;inlineError.hidden=false;}
      }
    }finally{practiceStartPending=false;unlock();}
  }

  function practiceSituationCode(key, displayCode){
    const assigned = String(displayCode || '').trim();
    if(/^S\d+(?:\.\d+)*$/i.test(assigned)) return assigned.toUpperCase();
    const match = String(key || '').match(/^BD-(\d+)(?:-(.+))?$/i);
    if(!match) return '';
    return `S${match[1].padStart(2, '0')}${match[2] ? `.${match[2].replaceAll('-', '.')}` : ''}`;
  }

  function practiceSituationLabel(situation){
    const code = practiceSituationCode(situation?.key || situation?.situationKey, situation?.displayCode);
    const title = String(situation?.title || situation?.desc || 'Situation').trim();
    return window._diqLibraryCards?.qualifiedSituationLabel(situation) || [code,title].filter(Boolean).join(' · ');
  }

  function practiceDueLabel(assignment){
    if(!assignment?.dueAt) return 'No due date';
    const label = new Date(assignment.dueAt).toLocaleDateString([], { month:'short', day:'numeric', year:'numeric' });
    return assignment.overdue ? `Overdue · ${label}` : `Due ${label}`;
  }

  // Calendar-day comparison avoids DST changing the meaning of tomorrow.
  function practiceDeadline(assignment, complete=false){
    const due = assignment?.dueAt ? new Date(assignment.dueAt) : null;
    const valid = due && !Number.isNaN(due.getTime());
    const shortDate = valid ? due.toLocaleDateString([], {month:'short',day:'numeric'}) : '';
    const fullDate = valid ? due.toLocaleDateString([], {month:'long',day:'numeric',year:'numeric'}) : '';
    if (!complete && assignment?.overdue) return {tone:'overdue',label:shortDate ? `Overdue · ${shortDate}` : 'Practice overdue',full:fullDate ? `Overdue. Due ${fullDate}` : 'Practice overdue'};
    if (!valid) return {tone:'neutral',label:'No due date',full:'No due date'};
    const now = new Date();
    const day = date => Date.UTC(date.getFullYear(),date.getMonth(),date.getDate());
    const days = Math.round((day(due)-day(now))/86400000);
    if (!complete && due.getTime() < now.getTime()) return {tone:'overdue',label:`Overdue · ${shortDate}`,full:`Overdue. Due ${fullDate}`};
    if (!complete && days >= 0 && days <= 2) {
      const label = days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : 'Due in 2 days';
      return {tone:'soon',label,full:`${label}. Due ${fullDate}`};
    }
    return {tone:'neutral',label:`Due ${shortDate}`,full:`Due ${fullDate}`};
  }

  function practiceDeadlineBadge(assignment, complete){
    const deadline = practiceDeadline(assignment,complete);
    if (!assignment.dueAt || Number.isNaN(new Date(assignment.dueAt).getTime())) return '<span class="practice-due">No due date</span>';
    return `<time class="dd-deadline practice-due" data-urgency="${deadline.tone}" datetime="${escapeHtml(assignment.dueAt)}" title="${escapeHtml(deadline.full)}" aria-label="${escapeHtml(deadline.full)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg><span>${escapeHtml(deadline.label)}</span></time>`;
  }

  function practiceAssignmentStatus(assignment){
    if(assignment?.status === 'archived') return 'archived';
    if(assignment?.cancelledAt) return 'cancelled';
    if(assignment?.closedAt) return 'closed';
    return assignment?.status || 'draft';
  }

  function assignmentProgress(assignment){
    const situations = Array.isArray(assignment?.situations) ? assignment.situations : [];
    const required = situations.length;
    const completed = situations.filter(item=>item.progressStatus === 'completed' || Number(item.completedRepetitions || 0) > 0).length;
    return { completed, required, percent:required ? Math.round(completed / required * 100) : 0 };
  }

  function practiceSituationStatus(item){
    if(item?.progressStatus === 'completed' || Number(item?.completedRepetitions || 0) > 0) return 'Completed';
    if(item?.progressStatus === 'incomplete') return 'Incomplete';
    return 'Not started';
  }

  function paginationHtml(report, role){
    if(!report || Number(report.totalPages || 1) <= 1) return '';
    return `<button class="btn btn-ghost" type="button" data-practice-page="${Number(report.page)-1}" data-practice-role="${role}" ${report.hasPrevious ? '' : 'disabled'}>← Previous</button>
      <span>Page ${Number(report.page)} of ${Number(report.totalPages)}</span>
      <button class="btn btn-ghost" type="button" data-practice-page="${Number(report.page)+1}" data-practice-role="${role}" ${report.hasNext ? '' : 'disabled'}>Next →</button>`;
  }

  function renderPlayerPractice(report){
    if(!playerPracticeList) return;
    const assignments = Array.isArray(report?.assignments) ? report.assignments : [];
    playerPracticeAssignments = assignments;
    const completedView = playerPracticeViewFilter === 'completed';
    document.getElementById('playerPracticePageTitle').textContent = completedView ? 'Completed practice' : 'Assigned practice';
    document.getElementById('playerPracticePageSubtitle').textContent = completedView ? 'Review your finished assignments.' : 'Complete the situations assigned by your coach.';
    for (const button of playerPracticeView.querySelectorAll('[data-player-practice-view]')) {
      if (button.dataset.playerPracticeView === playerPracticeViewFilter) button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    }
    for (const [view,count] of Object.entries(report.counts || {})) {
      const badge = playerPracticeView.querySelector(`[data-player-practice-count="${view}"]`);
      if (badge) badge.textContent = String(count);
    }
    if(!assignments.length){
      playerPracticeList.innerHTML = completedView
        ? '<div class="practice-empty"><strong>No completed practice yet</strong><span>Finished practices will appear here.</span></div>'
        : '<div class="practice-empty"><strong>No practice to complete</strong><span>You’re up to date. New assignments from your coach will appear here.</span></div>';
    }else{
      playerPracticeList.innerHTML = assignments.map(assignment=>{
        const recipient = (assignment.recipients || []).find(item=>item.playerId === DIQ_AUTH_USER?.id);
        const progress = assignmentProgress(assignment);
        const next = (assignment.situations || []).find(item=>item.progressStatus !== 'completed' && Number(item.completedRepetitions || 0) === 0);
        const complete = recipient?.status === 'completed' || assignment.status === 'completed';
        const tone = complete ? 'success' : recipient?.status === 'in_progress' ? 'info' : 'neutral';
        const completedAt = recipient?.completedAt;
        const completionDate = completedAt ? new Date(completedAt) : null;
        const cardDate = complete
          ? completionDate && !Number.isNaN(completionDate.getTime())
            ? `<time class="practice-due practice-completed-date" datetime="${escapeHtml(completedAt)}" title="${escapeHtml(completionDate.toLocaleString())}">Completed ${escapeHtml(completionDate.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}))}</time>`
            : '<span class="practice-due practice-completed-date">Completion date unavailable</span>'
          : practiceDeadlineBadge(assignment,false);

        const situationRows = (assignment.situations || []).map(item=>{
          const done = item.progressStatus === 'completed' || Number(item.completedRepetitions || 0) > 0;
          const nextUp = !complete && item === next;
          const state = done ? 'completed' : nextUp ? 'next' : 'pending';
          const status = done ? 'Completed' : nextUp ? 'Next up' : practiceSituationStatus(item);
          const check = done ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>' : '';
          return `<li data-state="${state}"><span>${escapeHtml(practiceSituationLabel(item))}</span><strong>${check}${escapeHtml(status)}</strong></li>`;
        }).join('');
        const situationList = `<ul class="dd-checklist practice-situation-list" aria-label="Practice situations">${situationRows}</ul>`;
        return `<article class="dd-task-card practice-assignment-card${assignment.overdue ? ' is-overdue' : ''}${complete ? ' is-complete' : ''}">
          <div class="practice-card-heading"><div><h3>${escapeHtml(assignment.title)}</h3><span class="dd-status" data-tone="${tone}">${escapeHtml(complete ? 'Completed' : recipient?.status === 'in_progress' ? 'In progress' : 'Assigned')}</span></div>${cardDate}</div>
          ${assignment.instructions ? `<div class="dd-task-notes"><span>Coach’s notes</span><p>${escapeHtml(assignment.instructions)}</p></div>` : ''}
          <div class="practice-progress-copy"><strong>${progress.completed} of ${progress.required} complete</strong></div>
          ${(assignment.situations || []).length > 3 ? `<details class="dd-task-details"><summary>Situations (${assignment.situations.length})</summary>${situationList}</details>` : situationList}
          ${next && !complete ? `<div class="practice-start-rules"><strong>${recipient?.lockActive || DIQ_PRACTICE_STATE.lockedAssignmentId === assignment.id ? 'Practice rules' : 'Before you start'}</strong><ul><li>Complete the situations in the order shown.</li><li>Reset is unavailable while assigned practice is pending.</li><li>Complete all required assignments to unlock free practice, Situation Library, and Random.</li></ul></div>` : ''}
          ${next && !complete ? `<button class="dd-button btn-green" data-variant="primary" type="button" data-practice-start="${escapeHtml(assignment.id)}" ${DIQ_PRACTICE_STATE.lockedAssignmentId && DIQ_PRACTICE_STATE.lockedAssignmentId !== assignment.id ? 'disabled title="Finish your current practice assignment first"' : ''}>${recipient?.lockActive || DIQ_PRACTICE_STATE.lockedAssignmentId === assignment.id ? 'Continue practice' : 'Start practice'}</button>` : ''}
        </article>`;
      }).join('');
    }
    if(playerPracticePagination) playerPracticePagination.innerHTML = paginationHtml(report, 'player');
  }

  let practiceQueue = [];
  let practiceQueueDrag=null,practiceQueueDragFrame=0,practiceQueueKeyboard=null;
  let practiceRecentlySavedId='';
  let practiceFormBaseline=null;
  function practiceFormSnapshot(){
    return JSON.stringify({title:practiceTitle?.value||'',instructions:practiceInstructions?.value||'',dueAt:practiceDueAt?.value||'',players:[...(practicePlayerChoices?.querySelectorAll('input:checked')||[])].map(input=>input.value).sort(),situations:[...practiceQueue]});
  }
  function hasUnsavedPracticeEdits(){
    return Boolean(practiceFormBaseline!==null&&practiceAssignmentForm?.getClientRects().length&&practiceFormSnapshot()!==practiceFormBaseline);
  }
  function allowDiscardPracticeEdits(){
    return !hasUnsavedPracticeEdits()||window.confirm('Discard unsaved assignment changes? Save your draft or changes first if you want to keep them.');
  }
  document.addEventListener('click',event=>{
    const target=event.target instanceof Element?event.target.closest('button,a'):null;
    if(!target||!hasUnsavedPracticeEdits())return;
    const leavesForm=target.matches('#practiceCancelEdit,#practiceBuilderBack,#practiceNewAssignment,[data-practice-view],[data-training-section],[data-coach-tab],[data-training-action="new"]')||Boolean(target.closest('.app-navigation nav'))||target.matches('.navigation-brand');
    if(!leavesForm)return;
    if(practiceSavePending){event.preventDefault();event.stopImmediatePropagation();return;}
    if(!allowDiscardPracticeEdits()){event.preventDefault();event.stopImmediatePropagation();return;}
    resetPracticeForm();
  },true);
  window.addEventListener('beforeunload',event=>{if(hasUnsavedPracticeEdits()){event.preventDefault();event.returnValue='';}});
  let practiceBuilderStep=1;
  function showPracticeBuilderStep(step,focus=false){
    if(focus&&Number(step)>1&&!practiceTitle.value.trim()){
      showPracticeBuilderStep(1);
      updatePracticeReadiness(true);
      document.getElementById('practiceNameError').hidden=false;
      practiceTitle.focus();
      return;
    }
    practiceBuilderStep=Math.max(1,Math.min(3,Number(step)));
    practiceAssignmentForm.querySelectorAll('[data-practice-panel]').forEach(panel=>panel.classList.toggle('hidden',Number(panel.dataset.practicePanel)!==practiceBuilderStep));
    practiceAssignmentForm.querySelectorAll('[data-practice-step]').forEach(button=>{
      if(Number(button.dataset.practiceStep)===practiceBuilderStep)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');
    });
    const titles=['Details & players','Select situations','Review & assign'];
    document.getElementById('practiceStepTitle').textContent=titles[practiceBuilderStep-1];
    document.getElementById('practiceStepBack').classList.toggle('hidden',practiceBuilderStep===1);
    const next=document.getElementById('practiceStepNext');next.classList.toggle('hidden',practiceBuilderStep===3);next.textContent=practiceBuilderStep===1?'Next: Situations':'Next: Review & assign';
    practicePublish.classList.toggle('hidden',practiceBuilderStep!==3||Boolean(practiceEditingAssignment));
    const players=[...practicePlayerChoices.querySelectorAll('input:checked')].map(input=>input.closest('label')?.textContent.trim()).filter(Boolean);
    const review=document.getElementById('practiceReviewDetails');
    review.replaceChildren();
    [practiceTitle.value.trim()||'Practice name not set',players.length?`Players: ${players.join(', ')}`:'No players selected',practiceDueAt.value?`Due ${practiceDueAt.value}`:'No due date',practiceInstructions.value.trim()].filter(Boolean).forEach(text=>{const line=document.createElement('p');line.textContent=text;review.append(line);});
    if(focus)document.getElementById('practiceStepTitle').focus();
  }
  practiceAssignmentForm?.addEventListener('click',event=>{
    const step=event.target.closest('[data-practice-step]');
    if(step)showPracticeBuilderStep(step.dataset.practiceStep,true);
    if(event.target.closest('#practiceStepBack'))showPracticeBuilderStep(practiceBuilderStep-1,true);
    if(event.target.closest('#practiceStepNext'))showPracticeBuilderStep(practiceBuilderStep+1,true);
  });
  function syncPracticeBuilderHeading(){
    if(coachPracticeView?.classList.contains('hidden')) return;
    const editing=trainingPracticePane==='editor';
    const actions=document.getElementById('trainingPracticeHeadingActions');
    const back=document.getElementById('practiceBuilderBack');
    if(actions && back) actions.prepend(back);
    if(back) back.classList.toggle('hidden',!editing);
    document.getElementById('practiceNewAssignment')?.classList.toggle('hidden',editing);
    document.getElementById('practiceCoachRefresh')?.classList.toggle('hidden',editing);
    const heading=document.getElementById('practiceWorkspaceTitle');
    const subtitle=document.getElementById('practiceWorkspaceSubtitle');
    if(heading) heading.textContent=editing?(practiceEditingAssignment?'Edit practice':'New practice'):'Practices';
    if(subtitle) subtitle.textContent=editing?'Choose players, add situations, and set the practice order.':'Assign focused work and track each player’s progress.';
  }
  function showPracticePane(pane='list'){
    const enteringEditor=pane==='editor'&&trainingPracticePane!=='editor';
    trainingPracticePane = pane;
    if(enteringEditor)showPracticeBuilderStep(1);
    syncPracticeBuilderHeading();
    practiceAssignmentForm?.classList.toggle('hidden', pane !== 'editor');
    document.querySelector('#coachPracticeView .practice-manage-list')?.classList.toggle('hidden', pane !== 'list');
    document.getElementById('practiceProgressDetail')?.classList.toggle('hidden', pane !== 'progress');
  }
  function updatePracticeSelection(){
    cancelPracticeQueueDrag();
    const count = practicePlayerChoices?.querySelectorAll('input:checked').length || 0;
    const rosterSize=practicePlayerChoices?.querySelectorAll('input[type=checkbox]').length||0;
    document.getElementById('practicePlayerCount').textContent = `${count} of ${rosterSize} players selected`;
    const checked = [...practiceSituationChoices.querySelectorAll('input:checked')].map(input=>input.value);
    practiceQueue = practiceQueue.filter(key=>checked.includes(key));
    checked.forEach(key=>{if(!practiceQueue.includes(key)) practiceQueue.push(key);});
    document.getElementById('practiceQueueCount').textContent = `${practiceQueue.length} situations selected · Players complete these in the order below.`;
    const locked = practiceEditingAssignment?.status === 'active';
    document.getElementById('practiceSelectedQueue').innerHTML = practiceQueue.map((key,index)=>{
      const situation = trainingCatalog.find(item=>item.key === key) || SITUATIONS.find(item=>item.key === key);
      return `<li data-queue-key="${escapeHtml(key)}">${locked?'':`<button type="button" class="btn btn-ghost practice-drag-handle" data-queue-drag="${escapeHtml(key)}" aria-label="Reorder ${escapeHtml(key)}" aria-describedby="practiceKeyboardHelp" aria-pressed="${practiceQueueKeyboard?.key===key}" title="Drag to reorder, or press Space for keyboard controls"><svg class="lucide lucide-move-vertical" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 8 4-4 4 4M12 4v16m-4-4 4 4 4-4"/></svg></button>`}<span class="practice-queue-position" aria-hidden="true">${index+1}</span><span class="practice-queue-name">${escapeHtml(situation ? practiceSituationLabel(situation) : key)}<small class="practice-filtered-badge" hidden>Outside current filter · Included</small></span>${locked ? '' : `<div class="practice-queue-actions">${[-1,1].map(direction=>`<button type="button" class="btn btn-ghost" data-queue-shift="${escapeHtml(key)}" data-direction="${direction}" aria-label="Move ${escapeHtml(key)} ${direction<0?'up':'down'}" ${index+direction<0||index+direction>=practiceQueue.length?'disabled':''}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${direction<0?'m6 15 6-6 6 6':'m6 9 6 6 6-6'}"/></svg></button>`).join('')}<button type="button" class="btn btn-ghost" data-queue-remove="${escapeHtml(key)}" aria-label="Remove ${escapeHtml(key)} from practice" title="Remove from practice"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div>`}</li>`;
    }).join('');
    document.getElementById('practiceQueueEmpty').hidden=practiceQueue.length>0;
    updatePracticeFilteredSelections();
    updatePracticeReadiness();
  }
  function updatePracticeReadiness(showErrors=false){
    if(showErrors)practiceAssignmentForm.dataset.validationShown='true';
    const players=practicePlayerChoices?.querySelectorAll('input:checked').length||0;
    const named=Boolean(practiceTitle?.value.trim());
    const nameError=document.getElementById('practiceNameError');
    if(nameError)nameError.hidden=named||practiceAssignmentForm.dataset.validationShown!=='true';
    if(!practiceSavePending){practiceSaveDraft.disabled=!named;practicePublish.disabled=!named;}
    const dated=practiceDueAt?.value;
    const validDate=!practiceDueAt||practiceDueAt.validity.valid;
    const missing=[!named?'Add a practice name':'',!players?'Select at least one player':'',!practiceQueue.length?'Add at least one situation':'',!validDate?'Choose a valid due date':''].filter(Boolean);
    const summary=document.getElementById('practiceReadinessSummary');
    if(summary)summary.textContent=`${players} ${players===1?'player':'players'} · ${practiceQueue.length} ${practiceQueue.length===1?'situation':'situations'}${hiddenPracticeSelections().length?` (${hiddenPracticeSelections().length} hidden by filters)`:''} · ${dated&&validDate?'Due '+new Date(dated+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric'}):'No due date'}`;
    const help=document.getElementById('practiceReadinessHelp');
    if(help)help.textContent=missing.length?missing.join(' · '):practiceEditingAssignment?'Ready to save changes':'Ready to save a draft or assign to players';
    const highlight=practiceAssignmentForm?.dataset.validationShown==='true';
    practiceTitle?.setAttribute('aria-invalid',String(highlight&&!named));
    practiceDueAt?.setAttribute('aria-invalid',String(highlight&&!validDate));
    practicePlayerChoices?.closest('fieldset')?.classList.toggle('practice-needs-attention',highlight&&!players);
    document.querySelector('.practice-builder-situations')?.classList.toggle('practice-needs-attention',highlight&&!practiceQueue.length);
    return missing;
  }
  practiceAssignmentForm?.addEventListener('input',()=>{updatePracticeReadiness();const feedback=document.getElementById('practiceFormFeedback');if(feedback)feedback.hidden=true;});
  practiceAssignmentForm?.addEventListener('invalid',()=>updatePracticeReadiness(true),true);
  function showPracticeProgress(assignment){
    if(!assignment) return;
    const detail = document.getElementById('practiceProgressDetail');
    trainingPracticeListScroll=window.scrollY;
    trainingPracticeSelectedId=assignment.id;
    detail.innerHTML = `<button type="button" class="training-navigation-link" data-practice-back>← Back to Practices</button><div class="practice-list-heading"><h3 tabindex="-1">${escapeHtml(assignment.title)}</h3></div>
      <p>${escapeHtml(practiceDueLabel(assignment))} · ${Number(assignment.situationCount)} situations</p>
      ${assignment.instructions ? `<p>${escapeHtml(assignment.instructions)}</p>` : ''}
      <p>${Number(assignment.completedRecipientCount)} of ${Number(assignment.recipientCount)} players complete</p>
      <table class="practice-progress-table"><thead><tr><th>Player</th><th>Progress</th><th>Completed</th><th>Review</th></tr></thead><tbody>${(assignment.recipients||[]).map(recipient=>`<tr><td>${escapeHtml(recipient.playerNumber ? '#'+recipient.playerNumber+' ' : '')}${escapeHtml(recipient.playerName)}</td><td><span class="dd-status" data-tone="${recipient.status==='completed'?'success':recipient.status==='in_progress'?'info':'neutral'}">${escapeHtml(recipient.status.replaceAll('_',' '))}</span></td><td>${recipient.completedAt ? escapeHtml(new Date(recipient.completedAt).toLocaleDateString()) : '—'}</td><td><button type="button" class="btn btn-ghost" data-assignment-review="${escapeHtml(assignment.id)}" data-review-player="${escapeHtml(recipient.playerId)}">Review attempts</button></td></tr>`).join('')}</tbody></table>
      <h4>Practice order</h4><ol>${[...(assignment.situations||[])].sort((a,b)=>a.sortOrder-b.sortOrder).map(item=>`<li>${escapeHtml(item.title)}</li>`).join('')}</ol>`;
    showPracticePane('progress');
    if(document.body.classList.contains('training-redesign-open'))requestAnimationFrame(()=>{window.scrollTo({top:0,behavior:'instant'});detail.querySelector('h3')?.focus({preventScroll:true});});
  }
  function updatePracticeTabIndicator(){
    if(!practiceLifecycleTabs)return;
    let indicator=practiceLifecycleTabs.querySelector('.practice-tab-indicator');
    if(!indicator){indicator=document.createElement('span');indicator.className='practice-tab-indicator';indicator.setAttribute('aria-hidden','true');practiceLifecycleTabs.append(indicator);}
    const selected=practiceLifecycleTabs.querySelector('[aria-selected="true"]');
    if(selected){indicator.style.width=selected.offsetWidth+'px';indicator.style.transform=`translateX(${selected.offsetLeft}px)`;}
  }
  window.addEventListener('resize',updatePracticeTabIndicator);
  practiceLifecycleTabs?.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    const tabs=[...practiceLifecycleTabs.querySelectorAll('[data-practice-view]')];
    const index=tabs.indexOf(event.target);if(index<0)return;
    event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
    tabs[next].focus();tabs[next].click();
  });
  function syncPracticeTabs(){
    const history = ['completed','closed','archived'].includes(coachPracticeViewFilter);
    document.getElementById('practiceHistoryField')?.classList.toggle('hidden', !history);
    if(history) document.getElementById('practiceHistoryStatus').value = coachPracticeViewFilter;
    practiceLifecycleTabs?.querySelectorAll('[data-practice-view]').forEach(tab=>{
      const selected = tab.dataset.practiceView === (history ? 'history' : coachPracticeViewFilter);
      tab.classList.toggle('is-active', selected);tab.setAttribute('aria-selected', String(selected));tab.tabIndex=selected?0:-1;
    });
  }
  function practiceActionHelp(label, attributes, explanation, danger=false){
    return `<div class="practice-action-option"><button class="btn ${danger ? 'btn-danger' : 'btn-ghost'}" type="button" ${attributes}>${escapeHtml(label)}</button><details class="practice-action-help"><summary aria-label="About ${escapeHtml(label)}">ⓘ</summary><p>${escapeHtml(explanation)}</p></details></div>`;
  }
  function openPracticeDeletion(ids,trigger){
    if(document.getElementById('practiceDeletionDialog'))return;
    closePracticeActionMenus();
    const dialog=document.createElement('dialog');dialog.id='practiceDeletionDialog';dialog.className='practice-deletion-dialog';
    dialog.setAttribute('aria-labelledby','practiceDeletionTitle');
    dialog.innerHTML=`<form><h2 id="practiceDeletionTitle">Delete ${ids.length===1?'practice':'practices'}?</h2><p class="practice-deletion-names"></p><p>Recipients, situation references, and assignment progress will be permanently removed. This cannot be undone.</p><fieldset><legend>What should happen to player results?</legend><label><input type="radio" name="results" value="keep" checked> <span><strong>Delete practice, keep results</strong><small>Keep saved player attempts without an assignment link.</small></span></label><label><input type="radio" name="results" value="delete"> <span><strong>Delete practice and its results</strong><small>Permanently delete only attempts linked to the selected practices. Other practices and free-practice results remain.</small></span></label></fieldset><p class="practice-deletion-error" role="alert" hidden></p><div class="practice-deletion-actions"><button class="dd-button" type="button" data-cancel autofocus>Cancel</button><button class="dd-button" data-variant="danger" type="submit">Delete practice${ids.length===1?'':'s'}, keep results</button></div></form>`;
    dialog.querySelector('.practice-deletion-names').textContent=coachPracticeAssignments.filter(item=>ids.includes(item.id)).map(item=>item.title).join(' · ');
    const form=dialog.querySelector('form'),submit=form.querySelector('[type=submit]'),cancel=form.querySelector('[data-cancel]');
    let deleting=false;
    form.addEventListener('change',()=>{submit.textContent=form.querySelector('[name=results]:checked').value==='delete'?'Delete practice and its results':`Delete practice${ids.length===1?'':'s'}, keep results`;});
    cancel.addEventListener('click',()=>dialog.close());
    dialog.addEventListener('cancel',event=>{if(deleting)event.preventDefault();});
    dialog.addEventListener('close',()=>{dialog.remove();if(trigger.isConnected)(trigger.closest('details')?.querySelector('summary')||trigger).focus();else document.getElementById('practiceNewAssignment')?.focus();});
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(deleting)return;
      deleting=true;form.inert=true;form.setAttribute('aria-busy','true');
      const results=form.querySelector('[name=results]:checked').value;
      const error=form.querySelector('.practice-deletion-error');error.hidden=true;
      try{
        await diqApiRequest('admin/assignments/delete',{method:'POST',body:JSON.stringify({ids,confirmation:'DELETE',results})});
        dialog.close();
        await loadPracticeAssignments('coach');
        setPracticeStatus(coachPracticeStatus,results==='delete'?'Practices and their associated results deleted.':'Practices deleted. Player results retained.','success');
      }catch(failure){
        if(dialog.isConnected){error.textContent=failure.message;error.hidden=false;}
        else setPracticeStatus(coachPracticeStatus,failure.message,'error');
      }finally{deleting=false;form.inert=false;form.removeAttribute('aria-busy');}
    });
    document.body.append(dialog);dialog.showModal();
  }
  function updatePracticeBulkSelection(){
    const boxes=[...coachPracticeList.querySelectorAll('[data-practice-bulk-id]')];
    const selected=boxes.filter(input=>input.checked).length;
    for(const input of boxes)input.closest('tr')?.classList.toggle('practice-row-selected',input.checked);
    const all=coachPracticeList.querySelector('[data-practice-select-all]');
    if(all){all.checked=boxes.length>0&&selected===boxes.length;all.indeterminate=selected>0&&selected<boxes.length;}
    const count=coachPracticeList.querySelector('[data-practice-selection-count]');if(count)count.textContent=`${selected} selected`;
    coachPracticeList.querySelectorAll('[data-practice-delete-selected],[data-practice-clear-selection]').forEach(button=>button.disabled=!selected);
  }
  practiceWorkspace?.addEventListener('change',event=>{
    if(event.target.matches('[data-practice-select-all]'))coachPracticeList.querySelectorAll('[data-practice-bulk-id]').forEach(input=>input.checked=event.target.checked);
    if(event.target.matches('[data-practice-select-all],[data-practice-bulk-id]'))updatePracticeBulkSelection();
  });
  function renderTrainingPractices(assignments,canDelete){
    if(!assignments.length){coachPracticeList.innerHTML='<div class="dd-task-card"><strong>No practices in this view</strong><p>Create a practice or change the filters.</p></div>';return;}
    const selectable=canDelete&&assignments.some(item=>item.status==='archived'||item.cancelledAt);
    const action=(label,attributes,danger=false)=>`<button class="dd-button" data-variant="${danger?'danger':'ghost'}" type="button" ${attributes}>${label}</button>`;
    const rows=assignments.map(assignment=>{
      const recipients=(assignment.recipients||[]).filter(item=>!item.withdrawnAt);
      const notStarted=recipients.filter(item=>item.status==='assigned').length;
      const inProgress=recipients.filter(item=>item.status==='in_progress').length;
      const draft=assignment.status==='draft';
      const editable=assignment.status==='active'&&!assignment.closedAt&&!assignment.cancelledAt;
      const group=(name,items)=>items.filter(Boolean).length?`<div class="practice-menu-group" role="group" aria-label="${name}"><span class="practice-menu-label">${name}</span>${items.filter(Boolean).join('')}</div>`:'';
      const described=(label,attributes,help,danger=false)=>`<button class="dd-button" data-variant="${danger?'danger':'ghost'}" type="button" ${attributes}><span>${label}</span><small>${help}</small></button>`;
      const details=[
        group('Review and edit',[
          !draft?action('Review practice',`data-practice-progress="${escapeHtml(assignment.id)}"`):'',
          draft||editable?action('Edit',`data-practice-edit="${escapeHtml(assignment.id)}"`):'',
          draft?action('Assign to players',`data-practice-action="publish" data-assignment-id="${escapeHtml(assignment.id)}"`):''
        ]),
        group('Reuse',[
          described('Duplicate',`data-practice-action="duplicate" data-assignment-id="${escapeHtml(assignment.id)}"`,'Create an independent draft copy'),
          !draft?described('Retake',`data-practice-action="retake" data-assignment-id="${escapeHtml(assignment.id)}"`,'Create a new round linked to this practice'):''
        ]),
        group('Availability and cleanup',[
          editable?described('Close practice',`data-practice-action="close" data-assignment-id="${escapeHtml(assignment.id)}"`,'Stop new starts; keep recorded results'):'',
          editable?described('Cancel practice',`data-practice-action="cancel" data-assignment-id="${escapeHtml(assignment.id)}"`,'Stop practice, including active attempts',true):'',
          described(assignment.status==='archived'?'Restore':'Archive',`data-practice-action="${assignment.status==='archived'?'restore':'archive'}" data-assignment-id="${escapeHtml(assignment.id)}"`,assignment.status==='archived'?'Restore without automatically reassigning':'Move to Archived and stop assigned practice'),
          canDelete&&(assignment.status==='archived'||assignment.cancelledAt)?action('Delete practice…',`data-practice-delete-one="${escapeHtml(assignment.id)}"`,true):'',
          draft?action('Delete draft',`data-practice-delete="${escapeHtml(assignment.id)}"`,true):''
        ])
      ].join('');
      return `<tr class="practice-assignment-card${canDelete&&(assignment.status==='archived'||assignment.cancelledAt)?' training-clickable-row':''}" data-practice-row data-saved-practice="${assignment.id===practiceRecentlySavedId?escapeHtml(assignment.id):''}">${selectable?`<td class="practice-select-cell">${assignment.status==='archived'||assignment.cancelledAt?`<input type="checkbox" data-practice-bulk-id="${escapeHtml(assignment.id)}" aria-label="Select ${escapeHtml(assignment.title)}">`:''}</td>`:''}<td><h3><button class="training-row-title" type="button" ${draft?`data-practice-edit="${escapeHtml(assignment.id)}"`:`data-practice-progress="${escapeHtml(assignment.id)}"`}>${escapeHtml(assignment.title)}</button>${assignment.id===practiceRecentlySavedId?'<span class="practice-saved-badge">Just saved</span>':''}</h3><small>${Number(assignment.situationCount||0)} ${Number(assignment.situationCount)===1?'situation':'situations'}${coachPracticeViewFilter==='active'||draft?'':` · ${escapeHtml(practiceAssignmentStatus(assignment).replaceAll('_',' '))}`}</small></td><td>${practiceDeadlineBadge(assignment,assignment.status!=='active'||Boolean(assignment.closedAt||assignment.cancelledAt)||(Number(assignment.recipientCount)>0&&Number(assignment.completedRecipientCount)>=Number(assignment.recipientCount)))}</td><td><strong>${Number(assignment.completedRecipientCount||0)} of ${Number(assignment.recipientCount||0)} complete</strong>${inProgress?`<small>${inProgress} in progress</small>`:''}</td><td><details class="training-row-menu"><summary aria-label="Actions for ${escapeHtml(assignment.title)}">•••</summary><div>${details}</div></details></td></tr>`;
    }).join('');
    coachPracticeList.innerHTML=`<div class="training-table-wrap"><table class="training-table training-practice-table${selectable?' has-selection':''}"><thead><tr>${selectable?'<th scope="col" class="practice-select-cell"><input type="checkbox" data-practice-select-all aria-label="Select all eligible practices on this page"></th>':''}<th scope="col">Practice</th><th scope="col">Deadline</th><th scope="col">Player completion</th><th scope="col"><span class="training-sr-only">Practice actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>`;
    if(canDelete && (coachPracticeViewFilter==='archived'||assignments.some(item=>item.cancelledAt))) {
      coachPracticeList.insertAdjacentHTML('afterbegin','<div class="practice-card-actions"><span data-practice-selection-count role="status">0 selected</span><button type="button" class="dd-button" data-practice-clear-selection disabled>Clear selection</button><button type="button" class="dd-button" data-variant="danger" data-practice-delete-selected disabled>Delete selected practices…</button></div>');
    }
  }

  function renderCoachPractice(report){
    syncPracticeTabs();
    requestAnimationFrame(updatePracticeTabIndicator);
    if(!coachPracticeList) return;
    const assignments = Array.isArray(report?.assignments) ? report.assignments : [];
    coachPracticeAssignments = assignments;
    const canDeleteAssignments = canWriteTraining(DIQ_AUTH_USER || window.__DIQ_AUTH_USER__, trainingScopeTeams.find(team=>team.id===staffTeamId()) || {id:staffTeamId()});
    if(document.body.classList.contains('training-redesign-open')) {
      renderTrainingPractices(assignments,canDeleteAssignments);
      if(coachPracticePagination)coachPracticePagination.innerHTML = paginationHtml(report,'coach');
      return;
    }
    if(!assignments.length){
      const label = coachPracticeViewFilter === 'draft' ? 'drafts' : `${coachPracticeViewFilter} assignments`;
      coachPracticeList.innerHTML = `<div class="practice-empty"><strong>No ${escapeHtml(label)}</strong><span>Change the status tab or search, or create a new practice queue.</span></div>`;
    }else{
      coachPracticeList.innerHTML = assignments.map(assignment=>{
        const percent = assignment.recipientCount
          ? Math.round(Number(assignment.completedRecipientCount || 0) / Number(assignment.recipientCount) * 100)
          : 0;
        const displayStatus = practiceAssignmentStatus(assignment);
        const lateCompletions = (assignment.recipients || []).filter(recipient=>
          assignment.dueAt && recipient.completedAt && new Date(recipient.completedAt) > new Date(assignment.dueAt)).length;

        return `<article class="practice-assignment-card compact${assignment.overdue ? ' is-overdue' : ''}">
          ${canDeleteAssignments && (assignment.status === 'archived' || assignment.cancelledAt) ? `<label style="display:flex;align-items:center;gap:10px"><input style="width:20px;flex:0 0 20px" type="checkbox" data-practice-bulk-id="${escapeHtml(assignment.id)}">Select ${escapeHtml(assignment.title)}</label>` : ''}
          <div class="practice-card-heading"><div><span class="practice-status is-${escapeHtml(displayStatus)}">${escapeHtml(displayStatus)}</span><h3>${escapeHtml(assignment.title)}</h3></div><span class="practice-due">${escapeHtml(practiceDueLabel(assignment))}</span></div>
          <p class="muted">${escapeHtml(findTeam(assignment.teamId)?.name || assignment.teamId || '')} · Created by ${escapeHtml(assignment.coachName || 'Staff')}</p>
          ${assignment.instructions ? `<p>${escapeHtml(assignment.instructions)}</p>` : ''}
          <div class="practice-card-metrics"><span><strong>${Number(assignment.situationCount || 0)}</strong> situations</span><span><strong>${Number(assignment.completedRecipientCount || 0)} of ${Number(assignment.recipientCount || 0)}</strong> players complete</span></div>
          <div class="practice-card-metrics">${Number(assignment.cycleNumber) > 1 ? `<span>Retake ${Number(assignment.cycleNumber) - 1}</span>` : ''}${lateCompletions ? `<span>${lateCompletions} late completion${lateCompletions === 1 ? '' : 's'}</span>` : ''}</div>
          <div class="practice-progress"><span style="width:${percent}%"></span></div>
          <div class="practice-card-actions">
            <button class="btn-green" type="button" ${assignment.status === 'draft' ? 'data-practice-edit' : 'data-practice-progress'}="${escapeHtml(assignment.id)}">${assignment.status === 'draft' ? 'Continue editing' : 'View progress'}</button>
            <details class="practice-more-actions"><summary>More actions</summary><div class="practice-action-options">
            ${assignment.status === 'draft' || (assignment.status === 'active' && !assignment.closedAt && !assignment.cancelledAt) ? practiceActionHelp('Edit', `data-practice-edit="${escapeHtml(assignment.id)}"`, assignment.status === 'draft' ? 'Change the details, players, and situations before assigning this practice.' : 'Change the details or add players. The assigned situations and existing players stay in place.') : ''}
            ${assignment.status === 'draft' ? practiceActionHelp('Assign to players', `data-practice-action="publish" data-assignment-id="${escapeHtml(assignment.id)}"`, 'Make this draft available to the selected players.') : ''}
            ${assignment.status === 'active' && !assignment.closedAt && !assignment.cancelledAt ? practiceActionHelp('Close assignment', `data-practice-action="close" data-assignment-id="${escapeHtml(assignment.id)}"`, 'Remove this practice from player queues. Existing results are kept; unfinished attempts are not marked abandoned.') + practiceActionHelp('Cancel assignment', `data-practice-action="cancel" data-assignment-id="${escapeHtml(assignment.id)}"`, 'Remove this practice from player queues and mark unfinished attempts as abandoned. Completed results are kept.', true) : ''}
            ${practiceActionHelp('Duplicate', `data-practice-action="duplicate" data-assignment-id="${escapeHtml(assignment.id)}"`, 'Create a separate draft copy to edit and assign. The original practice and its results stay unchanged.')}
            ${assignment.status !== 'draft' ? practiceActionHelp('Retake', `data-practice-action="retake" data-assignment-id="${escapeHtml(assignment.id)}"`, 'Create a new draft for another round of this practice, linked to the original. Previous results are kept.') : ''}
            ${assignment.status === 'archived' ? practiceActionHelp('Restore', `data-practice-action="restore" data-assignment-id="${escapeHtml(assignment.id)}"`, 'Move this practice out of Archived. Restoring does not put it back in player queues.') : practiceActionHelp('Archive', `data-practice-action="archive" data-assignment-id="${escapeHtml(assignment.id)}"`, 'Move this practice to Archived and remove it from player queues. Its records are kept.', true)}
            ${canDeleteAssignments&&(assignment.status==='archived'||assignment.cancelledAt)?practiceActionHelp('Delete practice…',`data-practice-delete-one="${escapeHtml(assignment.id)}"`,'Choose whether to keep or permanently delete associated player results.',true):''}
            ${assignment.status === 'draft' ? practiceActionHelp('Delete draft', `data-practice-delete="${escapeHtml(assignment.id)}"`, 'Permanently delete this unused draft. This cannot be undone.', true) : ''}
            </div></details>
          </div>
        </article>`;
      }).join('');
    }
    if(canDeleteAssignments && assignments.some(item => item.status === 'archived' || item.cancelledAt)) {
      coachPracticeList.insertAdjacentHTML('afterbegin', '<div class="practice-card-actions"><button type="button" class="btn btn-ghost" data-practice-select-page>Select all on this page</button><button type="button" class="btn btn-ghost" data-practice-clear-selection>Clear selection</button><button type="button" class="dd-button" data-variant="danger" data-practice-delete-selected>Delete selected practices…</button></div>');
    }
    if(coachPracticePagination) coachPracticePagination.innerHTML = paginationHtml(report, 'coach');
  }

  async function loadPracticeAssignments(role){
    const user = DIQ_AUTH_USER || window.__DIQ_AUTH_USER__;
    if(!user) return;
    const player = role === 'player';
    const status = player ? playerPracticeStatus : coachPracticeStatus;
    setPracticeStatus(status, 'Loading assignments…');
    const requestId = player ? ++playerPracticeRequest : ++coachPracticeRequest;
    const requestTeam = player ? null : staffTeamId();
    try{
      const page = player ? playerPracticePage : coachPracticePage;
      const params = new URLSearchParams({ page:String(page), pageSize:'6' });
      if(player) params.set('view',playerPracticeViewFilter);
      if(!player){
        params.set('teamId',staffTeamId());
        params.set('view', coachPracticeViewFilter);
        params.set('sort', practiceSort?.value || 'newest');
        if(practiceSearch?.value.trim()) params.set('search', practiceSearch.value.trim());
      }
      const report = await diqApiRequest(`practice/assignments?${params}`, { cache:'no-store' });
      if(player ? requestId !== playerPracticeRequest : requestId !== coachPracticeRequest || requestTeam !== staffTeamId()) return;
      if(player && Number(report.page || 1) > Number(report.totalPages || 1)){
        playerPracticePage = Number(report.totalPages || 1);
        return loadPracticeAssignments('player');
      }
      if(!player && Number(report.page || 1) > Number(report.totalPages || 1)){
        coachPracticePage = Number(report.totalPages || 1);
        return loadPracticeAssignments('coach');
      }
      if(player) renderPlayerPractice(report);
      else renderCoachPractice(report);
      if(player) await refreshPlayerPracticeState();
      setPracticeStatus(status);
    }catch(error){
      if (player ? requestId === playerPracticeRequest : requestId === coachPracticeRequest && requestTeam === staffTeamId()) setPracticeStatus(status, error?.message || 'Assignments could not be loaded.', 'error');
    }
  }

  async function refreshCoachPracticeWorkspace(){
    try{
      await loadTeamsFromJson();
      renderPracticeFormChoices();
      await loadPracticeAssignments('coach');
    }catch(error){
      setPracticeStatus(coachPracticeStatus, error?.message || 'Practice data could not be refreshed.', 'error');
    }
  }

  function renderPracticeFormChoices(assignment=practiceEditingAssignment){
    const user = DIQ_AUTH_USER || window.__DIQ_AUTH_USER__;
    const team = findTeam(staffTeamId());
    const assignedPlayers = new Set((assignment?.recipients || []).map(recipient=>recipient.playerId));
    practiceQueue = [...(assignment?.situations || [])].sort((a,b)=>a.sortOrder-b.sortOrder).map(situation=>situation.situationKey);
    const assignedSituations = new Set(practiceQueue);
    const activeEdit = assignment?.status === 'active';
    if(practicePlayerChoices){
      practicePlayerChoices.innerHTML = (team?.roster || [])
        .filter(member=>member.role !== 'coach' && member.active !== false)
        .map(member=>`<label><input type="checkbox" value="${escapeHtml(member.playerId)}" ${assignedPlayers.has(member.playerId) ? 'checked' : ''} ${activeEdit && assignedPlayers.has(member.playerId) ? 'disabled' : ''}> <span>${escapeHtml(member.number ? `#${member.number} ` : '')}${escapeHtml(member.name)}</span></label>`)
        .join('') || '<span class="muted">No active players are available.</span>';
    }
    if(practiceSituationChoices){
      if(practiceSituationCategory && practiceSituationCategory.options.length <= 1){
        window.DIQ_TEACHING_CATEGORIES.forEach(category=>practiceSituationCategory.appendChild(new Option(category.label, category.id)));
      }
      practiceSituationChoices.innerHTML = '<div class="practice-picker-columns" aria-hidden="true"><span></span><span>Situation</span><span>Batted-ball type</span><span>Runners</span><span>Outs</span><span>Difficulty</span></div>' + (trainingCatalogTeam === staffTeamId() ? trainingCatalog : []).map(situation=>`
        <label class="practice-situation-choice" data-search="${escapeHtml(`${practiceSituationLabel(situation)} ${situation.displayCode || ''} ${situation.desc || ''} ${window._diqAudienceLabel?.(situation)||''}`.toLowerCase())}" data-categories="${escapeHtml([situation.primaryCategory, ...(situation.relatedCategories || [])].join('|'))}" data-difficulty="${escapeHtml(situation.difficulty || 'intermediate')}">
          <input type="checkbox" value="${escapeHtml(situation.key)}" ${assignedSituations.has(situation.key) ? 'checked' : ''} ${activeEdit ? 'disabled' : ''}>
          <span class="practice-picker-name"><strong>${escapeHtml(practiceSituationLabel(situation))}</strong><small>${escapeHtml(window._diqAudienceLabel?.(situation)||'')}</small><small>${escapeHtml([...new Set([situation.primaryCategory,...(situation.relatedCategories||[])].filter(Boolean))].map(category=>window._diqTeachingCategoryLabel?.(category)||category).join(', ') || 'Uncategorized')}</small></span>
          <span class="practice-picker-ball">${escapeHtml(({ground_ball:'Ground ball',line_drive:'Line drive',fly_ball:'Fly ball',pop_fly:'Pop fly'})[situation.boardAnimation?.battedBall?.type] || ({grounder:'Ground ball',line:'Line drive',popup:'Fly ball'})[situation.hitType] || 'Not specified')}</span>
          <span class="practice-picker-runners">${escapeHtml((()=>{const bases=['first','second','third'].filter(base=>situation.runnersOn?.[base]);return bases.length===3?'Bases loaded':bases.length?'On '+bases.join(' & '):'Bases empty';})())}</span>
          <span class="practice-picker-outs">${Number.isInteger(situation.outs)?situation.outs:'—'}</span>
          <span class="practice-picker-difficulty">${escapeHtml(window._diqDifficultyLabel?.(situation.difficulty) || situation.difficulty || 'Intermediate')}</span>
        </label>`).join('');
      filterPracticeSituationChoices();
      updatePracticeSelection();
    }
    practiceFormBaseline=practiceFormSnapshot();
  }

  function cancelPracticeQueueDrag(){
    const drag=practiceQueueDrag;practiceQueueDrag=null;
    cancelAnimationFrame(practiceQueueDragFrame);practiceQueueDragFrame=0;
    document.querySelectorAll('#practiceSelectedQueue .practice-dragging,#practiceSelectedQueue .practice-drop-before,#practiceSelectedQueue .practice-drop-after').forEach(row=>row.classList.remove('practice-dragging','practice-drop-before','practice-drop-after'));
    if(drag?.handle.hasPointerCapture(drag.pointerId))drag.handle.releasePointerCapture(drag.pointerId);
  }
  function practiceQueueDropPosition(){
    const queue=document.getElementById('practiceSelectedQueue'),drag=practiceQueueDrag;
    if(!queue||!drag)return 0;
    const rows=[...queue.children].filter(row=>row.dataset.queueKey!==drag.key);
    queue.querySelectorAll('.practice-drop-before,.practice-drop-after').forEach(row=>row.classList.remove('practice-drop-before','practice-drop-after'));
    const rect=queue.getBoundingClientRect();
    if(drag.x<rect.left-20||drag.x>rect.right+20||drag.y<rect.top-50||drag.y>rect.bottom+50)return null;
    const slot=rows.findIndex(row=>{const box=row.getBoundingClientRect();return drag.y<box.top+box.height/2;});
    const index=slot<0?rows.length:slot;
    if(rows[index])rows[index].classList.add('practice-drop-before');else rows.at(-1)?.classList.add('practice-drop-after');
    return index;
  }
  function scrollPracticeQueueDrag(){
    const drag=practiceQueueDrag,queue=document.getElementById('practiceSelectedQueue');
    if(!drag?.active||!queue)return;
    const rect=queue.getBoundingClientRect();
    if(drag.x>=rect.left-20&&drag.x<=rect.right+20){
      const delta=drag.y<rect.top+44?-12:drag.y>rect.bottom-44?12:0;
      if(delta)queue.scrollTop+=delta;
    }
    drag.slot=practiceQueueDropPosition();
    practiceQueueDragFrame=requestAnimationFrame(scrollPracticeQueueDrag);
  }
  const practiceQueueElement=document.getElementById('practiceSelectedQueue');
  function focusPracticeQueueHandle(key){
    [...practiceQueueElement.querySelectorAll('[data-queue-drag]')].find(handle=>handle.dataset.queueDrag===key)?.focus({preventScroll:true});
  }
  function finishPracticeKeyboardReorder(cancel=false,restoreFocus=true){
    const operation=practiceQueueKeyboard;if(!operation)return;
    practiceQueueKeyboard=null;
    if(cancel)practiceQueue=operation.original;
    updatePracticeSelection();
    if(restoreFocus)focusPracticeQueueHandle(operation.key);
    document.getElementById('practiceReorderStatus').textContent=cancel?'Reordering canceled. Original order restored.':`Dropped at position ${practiceQueue.indexOf(operation.key)+1} of ${practiceQueue.length}.`;
  }
  practiceQueueElement?.addEventListener('keydown',event=>{
    const handle=event.target.closest('[data-queue-drag]');
    if(!handle||practiceEditingAssignment?.status==='active'||practiceSavePending)return;
    const toggle=event.key===' '||event.key==='Enter';
    if(!toggle&&!practiceQueueKeyboard)return;
    if(!toggle&&!['ArrowUp','ArrowDown','Escape'].includes(event.key))return;
    event.preventDefault();event.stopPropagation();
    if(toggle){
      if(event.repeat)return;
      if(practiceQueueKeyboard)finishPracticeKeyboardReorder();
      else{cancelPracticeQueueDrag();practiceQueueKeyboard={key:handle.dataset.queueDrag,original:[...practiceQueue]};handle.setAttribute('aria-pressed','true');handle.closest('li').classList.add('practice-keyboard-picked');document.getElementById('practiceReorderStatus').textContent='Picked up. Use Up and Down arrows to move. Space drops; Escape cancels.';}
      return;
    }
    if(event.key==='Escape'){finishPracticeKeyboardReorder(true);return;}
    const key=practiceQueueKeyboard.key,index=practiceQueue.indexOf(key),next=index+(event.key==='ArrowUp'?-1:1);
    if(next<0||next>=practiceQueue.length)return;
    [practiceQueue[index],practiceQueue[next]]=[practiceQueue[next],practiceQueue[index]];
    updatePracticeSelection();focusPracticeQueueHandle(key);
    [...practiceQueueElement.children].find(row=>row.dataset.queueKey===key)?.classList.add('practice-keyboard-picked');
    document.getElementById('practiceReorderStatus').textContent=`Position ${next+1} of ${practiceQueue.length}. Space drops; Escape cancels.`;
  });
  practiceQueueElement?.addEventListener('focusout',()=>queueMicrotask(()=>{
    if(practiceQueueKeyboard&&document.activeElement?.dataset?.queueDrag!==practiceQueueKeyboard.key)finishPracticeKeyboardReorder(false,false);
  }));
  practiceQueueElement?.addEventListener('pointerdown',event=>{
    const handle=event.target.closest('[data-queue-drag]');
    if(!handle||event.button!==0||event.isPrimary===false||practiceEditingAssignment?.status==='active'||practiceSavePending)return;
    practiceQueueKeyboard=null;
    practiceQueueElement.querySelectorAll('[data-queue-drag]').forEach(button=>button.setAttribute('aria-pressed','false'));
    practiceQueueElement.querySelectorAll('.practice-keyboard-picked').forEach(row=>row.classList.remove('practice-keyboard-picked'));
    cancelPracticeQueueDrag();
    practiceQueueDrag={key:handle.dataset.queueDrag,handle,pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,active:false,slot:null};
    handle.setPointerCapture(event.pointerId);event.preventDefault();
  });
  practiceQueueElement?.addEventListener('pointermove',event=>{
    const drag=practiceQueueDrag;if(!drag||drag.pointerId!==event.pointerId)return;
    drag.x=event.clientX;drag.y=event.clientY;
    if(!drag.active&&Math.hypot(drag.x-drag.startX,drag.y-drag.startY)>5){
      drag.active=true;drag.handle.closest('li').classList.add('practice-dragging');
      document.getElementById('practiceReorderStatus').textContent='Dragging situation. Drop at the highlighted line to reorder.';
      scrollPracticeQueueDrag();
    }
    if(drag.active){event.preventDefault();drag.slot=practiceQueueDropPosition();}
  });
  practiceQueueElement?.addEventListener('pointerup',event=>{
    const drag=practiceQueueDrag;if(!drag||drag.pointerId!==event.pointerId)return;
    drag.x=event.clientX;drag.y=event.clientY;
    const slot=drag.active?practiceQueueDropPosition():null;
    cancelPracticeQueueDrag();
    if(slot===null)return;
    const ordered=practiceQueue.filter(key=>key!==drag.key);ordered.splice(slot,0,drag.key);practiceQueue=ordered;
    updatePracticeSelection();
    [...practiceQueueElement.querySelectorAll('[data-queue-drag]')].find(handle=>handle.dataset.queueDrag===drag.key)?.focus({preventScroll:true});
    document.getElementById('practiceReorderStatus').textContent=`Moved to position ${slot+1} of ${practiceQueue.length}.`;
  });
  practiceQueueElement?.addEventListener('pointercancel',()=>{cancelPracticeQueueDrag();document.getElementById('practiceReorderStatus').textContent='Reordering canceled. Order unchanged.';});
  practiceQueueElement?.addEventListener('lostpointercapture',()=>cancelPracticeQueueDrag());
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&practiceQueueDrag){event.preventDefault();cancelPracticeQueueDrag();document.getElementById('practiceReorderStatus').textContent='Reordering canceled. Order unchanged.';}});
  function hiddenPracticeSelections(){
    return [...(practiceSituationChoices?.querySelectorAll('.practice-situation-choice.hidden input:checked')||[])].map(input=>input.value);
  }
  function updatePracticeFilteredSelections(){
    const hidden=hiddenPracticeSelections();
    const count=document.getElementById('practiceQueueCount');
    if(count)count.textContent=`All ${practiceQueue.length} selected ${practiceQueue.length===1?'situation below will':'situations below will'} be included, in this order.${hidden.length?` ${hidden.length} outside the current available-list filters.`:''}`;
    const notice=document.getElementById('practiceHiddenSelection');
    if(notice)notice.hidden=!hidden.length;
    const text=document.getElementById('practiceHiddenSelectionText');
    if(text)text.textContent=`${hidden.length} selected ${hidden.length===1?'situation is':'situations are'} hidden by the available-list filters and WILL be included in this practice. All ${practiceQueue.length} selections are listed in Practice order.`;
    document.querySelectorAll('#practiceSelectedQueue [data-queue-key]').forEach(row=>{const filtered=hidden.includes(row.dataset.queueKey);row.classList.toggle('practice-queue-filtered',filtered);const badge=row.querySelector('.practice-filtered-badge');if(badge)badge.hidden=!filtered;});
  }
  function filterPracticeSituationChoices(){
    const query = String(practiceSituationSearch?.value || '').trim().toLowerCase();
    const category = String(practiceSituationCategory?.value || '');
    const difficulty = String(practiceSituationDifficulty?.value || '');
    let visible = 0;
    practiceSituationChoices?.querySelectorAll('.practice-situation-choice').forEach(row=>{
      const categories = String(row.dataset.categories || '').split('|');
      const show = (!query || String(row.dataset.search || '').includes(query))
        && (!category || categories.includes(category))
        && (!difficulty || row.dataset.difficulty === difficulty);
      row.classList.toggle('hidden', !show);
      if(show) visible += 1;
    });
    if(practiceSituationFilterSummary){
      practiceSituationFilterSummary.textContent = `${visible} ${visible === 1 ? 'situation' : 'situations'} shown`;
    }
    updatePracticeFilteredSelections();
    updatePracticeReadiness();
  }

  function updatePracticeDueDate(){
    const value = practiceDueAt?.value || '';
    const status = document.getElementById('practiceDueStatus');
    if(status) status.textContent = value
      ? `Due ${value.slice(5,7)}/${value.slice(8,10)}/${value.slice(0,4)}`
      : 'Due date (optional)';
    practiceDueAt?.closest('.practice-due-field')?.classList.toggle('has-due-date', Boolean(value));
    document.getElementById('practiceRemoveDueDate')?.classList.toggle('hidden', !value);
    updatePracticeReadiness();
  }
  practiceDueAt?.addEventListener('input', updatePracticeDueDate);
  practiceDueAt?.addEventListener('change', updatePracticeDueDate);
  document.getElementById('practiceRemoveDueDate')?.addEventListener('click', ()=>{
    practiceDueAt.value = '';
    updatePracticeDueDate();
    practiceDueAt.focus();
  });

  function resetPracticeForm(){
    practiceEditingAssignment = null;
    showPracticePane();
    practiceAssignmentForm?.reset();
    updatePracticeDueDate();
    if(practiceFormEyebrow) practiceFormEyebrow.textContent = 'New practice';
    delete practiceAssignmentForm.dataset.validationShown;
    const feedback=document.getElementById('practiceFormFeedback');if(feedback)feedback.hidden=true;
    if(practiceFormTitle) practiceFormTitle.textContent = 'Build a practice';
    if(practiceSaveDraft) practiceSaveDraft.textContent = 'Save draft';
    practicePublish?.classList.remove('hidden');
    practiceCancelEdit?.classList.add('hidden');
    const selectTeam = document.getElementById('practiceSelectTeam');
    if(selectTeam) selectTeam.textContent = 'Select all players';
    renderPracticeFormChoices(null);
  }

  function editPracticeAssignment(assignment){
    if(!assignment) return;
    practiceEditingAssignment = assignment;
    showPracticePane('editor');
    if(practiceTitle) practiceTitle.value = assignment.title || '';
    if(practiceInstructions) practiceInstructions.value = assignment.instructions || '';
    if(practiceDueAt) practiceDueAt.value = assignment.dueAt ? String(assignment.dueAt).slice(0,10) : '';
    updatePracticeDueDate();
    if(practiceFormEyebrow) practiceFormEyebrow.textContent = assignment.status === 'draft' ? 'Edit draft' : 'Edit active practice';
    if(practiceFormTitle) practiceFormTitle.textContent = assignment.status === 'draft'
      ? 'Update the complete practice queue'
      : 'Update details or add new players';
    if(practiceSaveDraft) practiceSaveDraft.textContent = 'Save changes';
    showPracticeBuilderStep(1);
    practicePublish?.classList.add('hidden');
    practiceCancelEdit?.classList.remove('hidden');
    const selectTeam = document.getElementById('practiceSelectTeam');
    if(selectTeam) selectTeam.textContent = assignment.status === 'active' ? 'Select new players' : 'Select all players';
    delete practiceAssignmentForm.dataset.validationShown;
    renderPracticeFormChoices(assignment);
    practiceAssignmentForm?.scrollIntoView({ behavior:'smooth', block:'start' });
  }

  function selectedPracticeInput(publish){
    const playerIds = [...(practicePlayerChoices?.querySelectorAll('input[type="checkbox"]:checked') || [])].map(input=>input.value);
    const situations = practiceQueue.map(situationKey=>({ situationKey }));
    const input = {
      teamId:staffTeamId(),
      title:practiceTitle?.value || '',
      instructions:practiceInstructions?.value || '',
      dueAt:practiceDueAt?.value || null,
      playerIds,
      situations,
      publish,
    };
    if(practiceEditingAssignment?.status === 'active'){
      const existing = new Set((practiceEditingAssignment.recipients || []).map(recipient=>recipient.playerId));
      input.addPlayerIds = playerIds.filter(playerId=>!existing.has(playerId));
    }
    return input;
  }

  let practiceSavePending=false;
  async function createPracticeAssignment(publish){
    if(practiceSavePending)return;
    const missing=updatePracticeReadiness(true);
    if(missing.length){showPracticeBuilderStep(!practiceTitle.value.trim()||!practicePlayerChoices.querySelector('input:checked')||!practiceDueAt.validity.valid?1:2,true);setPracticeStatus(coachPracticeStatus,missing.join('. '),'error');const target=!practiceTitle.value.trim()?practiceTitle:!practicePlayerChoices.querySelector('input:checked')?practicePlayerChoices.querySelector('input:not(:disabled)'):!practiceQueue.length?practiceSituationSearch:practiceDueAt;target?.focus();return;}
    const hiddenSelections=hiddenPracticeSelections();
    if(publish&&hiddenSelections.length&&!window.confirm(`This practice includes ${hiddenSelections.length} selected ${hiddenSelections.length===1?'situation':'situations'} hidden by the available-list filters. They remain listed in Practice order. Assign all ${practiceQueue.length} selected situations to players?`))return;
    practiceSavePending=true;
    const unlock=lockPracticeButtons([practiceSaveDraft,practicePublish]);
    practiceAssignmentForm?.setAttribute('aria-busy','true');
    practiceAssignmentForm.inert=true;
    const editing = practiceEditingAssignment;
    setPracticeStatus(coachPracticeStatus, editing ? 'Saving changes…' : publish ? 'Publishing assignment…' : 'Saving draft…');
    try{
      const saved=await diqApiRequest(editing ? `practice/assignments/${encodeURIComponent(editing.id)}` : 'practice/assignments', {
        method:editing ? 'PUT' : 'POST',
        body:JSON.stringify(selectedPracticeInput(publish)),
      });
      practiceRecentlySavedId=saved.assignment?.id||editing?.id||'';
      if(practiceSearch)practiceSearch.value='';
      if(practiceSort)practiceSort.value='newest';
      resetPracticeForm();
      if(!editing){
        coachPracticeViewFilter = publish ? 'active' : 'draft';
        practiceLifecycleTabs?.querySelectorAll('[data-practice-view]').forEach(tab=>{
          tab.classList.toggle('is-active', tab.dataset.practiceView === coachPracticeViewFilter);
          tab.setAttribute('aria-selected', String(tab.dataset.practiceView === coachPracticeViewFilter));
        });
      }
      coachPracticePage = 1;
      await loadPracticeAssignments('coach');
      setPracticeStatus(coachPracticeStatus, editing ? 'Practice changes saved.' : publish ? 'Practice assigned to players.' : 'Practice draft saved.', 'success');
      const savedRow=[...coachPracticeList.querySelectorAll('[data-saved-practice]')].find(row=>row.dataset.savedPractice===practiceRecentlySavedId);savedRow?.querySelector('h3 button')?.focus({preventScroll:true});savedRow?.scrollIntoView({block:'nearest',behavior:'smooth'});
    }catch(error){
      setPracticeStatus(coachPracticeStatus, error?.message || 'Practice could not be saved.', 'error');
      const feedback=document.getElementById('practiceFormFeedback');if(feedback){feedback.textContent=error?.message||'Practice could not be saved.';feedback.hidden=false;}
    }finally{practiceSavePending=false;unlock();practiceAssignmentForm?.removeAttribute('aria-busy');practiceAssignmentForm.inert=false;updatePracticeReadiness();}
  }

  function showFieldWorkspace(){
    window._diqPracticeLocationChanged?.(null);
    practiceWorkspace?.classList.add('hidden');
    document.querySelector('.field-card')?.classList.remove('hidden');
    window.dispatchEvent(new Event('resize'));
  }

  function openPracticeWorkspace(role='player', view='pending'){
    const user = DIQ_AUTH_USER || window.__DIQ_AUTH_USER__;
    if(!user) return window._diqOpenAuthModal?.('player');
    const player = role === 'player' && user.role === 'player';
    document.getElementById('coachResultsWorkspace')?.classList.add('hidden');
    document.getElementById('adminWorkspace')?.classList.add('hidden');
    document.querySelector('.field-card')?.classList.add('hidden');
    practiceWorkspace?.classList.remove('hidden');
    playerPracticeView?.classList.toggle('hidden', !player);
    coachPracticeView?.classList.toggle('hidden', player);
    const title = document.getElementById('practiceWorkspaceTitle');
    const subtitle = document.getElementById('practiceWorkspaceSubtitle');
    const eyebrow = document.getElementById('practiceWorkspaceEyebrow');
    if(title) title.textContent = player ? 'Assignments' : 'Practices';
    if(subtitle) subtitle.textContent = player
      ? 'Complete the situations assigned by your coach.'
      : 'Assign focused work and track each player’s progress.';
    if(eyebrow) eyebrow.textContent = player ? 'Assigned practice' : 'Coach workspace';
    let headingActions=document.getElementById('trainingPracticeHeadingActions');
    if(!player){
      if(!headingActions){headingActions=document.createElement('div');headingActions.id='trainingPracticeHeadingActions';headingActions.className='training-practice-heading-actions';practiceWorkspace.querySelector('.practice-workspace-header').append(headingActions);}
      headingActions.append(document.getElementById('practiceNewAssignment'),document.getElementById('practiceCoachRefresh'));
      document.getElementById('practiceNewAssignment').textContent='+ New practice';
      const refresh=document.getElementById('practiceCoachRefresh');refresh.setAttribute('aria-label','Refresh practices');refresh.title='Refresh practices';refresh.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8 M3 3v5h5 M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16 M16 16h5v5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    }
    if(headingActions)headingActions.hidden=player;

    if(player){
      playerPracticeViewFilter = view === 'completed' ? 'completed' : 'pending';
      window._diqPracticeLocationChanged?.(playerPracticeViewFilter);
      playerPracticePage = 1;
      void loadPracticeAssignments('player');
    }else{
      coachPracticePage = 1;
      if (document.body.classList.contains('training-redesign-open') && trainingPracticePane === 'editor') {
        showPracticePane('editor');
        void loadPracticeAssignments('coach');
      } else {
        resetPracticeForm();
        void refreshCoachPracticeWorkspace();
      }
    }
  }

  window._diqOpenPracticeWorkspace = openPracticeWorkspace;
  window._diqRefreshPracticeState = refreshPlayerPracticeState;
  window._diqApplyPracticeState = applyPracticeState;
  window._diqHidePracticeAdvance = hidePracticeAdvance;
  window._diqSetActivePracticeAssignment = assignmentId=>{
    DIQ_ACTIVE_PRACTICE_ASSIGNMENT_ID = String(assignmentId || '');
  };
  window._diqClearActivePracticeAssignment = ()=>{
    DIQ_ACTIVE_PRACTICE_ASSIGNMENT_ID = '';
  };

  document.getElementById('practiceAdvanceButton')?.addEventListener('click', ()=>{
    const action = DIQ_PRACTICE_ADVANCE_ACTION;
    if(action?.type === 'continue') void startGuidedPractice(action.assignmentId);
    else if(action?.type === 'practice-list'){
      hidePracticeAdvance();
      openPracticeWorkspace('player');
    }else hidePracticeAdvance();
  });
  window.addEventListener('focus', ()=>{
    if((DIQ_AUTH_USER || window.__DIQ_AUTH_USER__)?.role === 'player'){
      void refreshPlayerPracticeState().catch(()=>null);
    }
  });

  document.getElementById('practiceWorkspaceClose')?.addEventListener('click', ()=>{
    const user = DIQ_AUTH_USER || window.__DIQ_AUTH_USER__;
    if(user?.role === 'coach') document.getElementById('coachCardCloseBtn')?.click();
    else showFieldWorkspace();
  });
  document.getElementById('practiceCoachRefresh')?.addEventListener('click', ()=>void refreshCoachPracticeWorkspace());
  document.getElementById('practiceSelectTeam')?.addEventListener('click', ()=>{
    const boxes = [...(practicePlayerChoices?.querySelectorAll('input[type="checkbox"]:not(:disabled)') || [])];
    const select = boxes.some(box=>!box.checked);
    boxes.forEach(box=>{ box.checked = select; });
    updatePracticeSelection();
  });
  practiceSaveDraft?.addEventListener('click', ()=>void createPracticeAssignment(false));
  practiceCancelEdit?.addEventListener('click', resetPracticeForm);
  document.getElementById('practiceBuilderBack')?.addEventListener('click', resetPracticeForm);
  document.getElementById('practiceNewAssignment')?.addEventListener('click', ()=>{resetPracticeForm();showPracticePane('editor');practiceTitle?.focus();});
  document.getElementById('practiceHistoryStatus')?.addEventListener('change', event=>{coachPracticeViewFilter=event.target.value;coachPracticePage=1;void loadPracticeAssignments('coach');});
  practicePlayerChoices?.addEventListener('change', updatePracticeSelection);
  practiceSituationChoices?.addEventListener('change', updatePracticeSelection);

  practiceLifecycleTabs?.addEventListener('click', event=>{
    const button = event.target.closest('[data-practice-view]');
    if(!button) return;
    const history = button.dataset.practiceView === 'history';
    document.getElementById('practiceHistoryField').classList.toggle('hidden', !history);
    coachPracticeViewFilter = history ? document.getElementById('practiceHistoryStatus').value : button.dataset.practiceView;
    coachPracticePage = 1;
    practiceLifecycleTabs.querySelectorAll('[data-practice-view]').forEach(tab=>{
      tab.classList.toggle('is-active', tab === button);
      tab.setAttribute('aria-selected', String(tab === button));
    });
    resetPracticeForm();
    syncPracticeTabs();requestAnimationFrame(updatePracticeTabIndicator);
    void loadPracticeAssignments('coach');
  });
  document.getElementById('practiceApplyFilters')?.addEventListener('click', ()=>{
    coachPracticePage = 1;
    void loadPracticeAssignments('coach');
  });
  practiceSearch?.addEventListener('keydown', event=>{
    if(event.key === 'Enter'){
      event.preventDefault();
      coachPracticePage = 1;
      syncTrainingLocation();
      void loadPracticeAssignments('coach');
    }
  });
  let practiceSearchTimer;
  practiceSearch?.addEventListener('input',()=>{
    clearTimeout(practiceSearchTimer);
    practiceSearchTimer=setTimeout(()=>{coachPracticePage=1;syncTrainingLocation();void loadPracticeAssignments('coach');},250);
  });
  practiceSort?.addEventListener('change', ()=>{
    coachPracticePage = 1;
    void loadPracticeAssignments('coach');
  });
  practiceSituationSearch?.addEventListener('input', filterPracticeSituationChoices);
  practiceSituationCategory?.addEventListener('change', filterPracticeSituationChoices);
  practiceSituationDifficulty?.addEventListener('change', filterPracticeSituationChoices);
  practiceAssignmentForm?.addEventListener('submit', event=>{
    event.preventDefault();
    if(practiceBuilderStep<3){showPracticeBuilderStep(practiceBuilderStep+1,true);return;}
    if(practiceEditingAssignment)return;
    void createPracticeAssignment(true);
  });
  function closePracticeActionMenus(except=null){
    document.querySelectorAll('.training-row-menu[open]').forEach(menu=>{
      if(menu===except)return;
      const panel=menu.querySelector(':scope>div');
      if(panel?.matches(':popover-open'))panel.hidePopover();
      menu.open=false;
    });
  }
  practiceWorkspace?.addEventListener('toggle',event=>{
    const menu=event.target;
    if(!menu.matches?.('.training-row-menu'))return;
    const panel=menu.querySelector(':scope>div');
    if(!menu.open){if(panel.matches(':popover-open'))panel.hidePopover();return;}
    closePracticeActionMenus(menu);
    if(typeof panel.showPopover==='function'){panel.setAttribute('popover','manual');if(!panel.matches(':popover-open'))panel.showPopover();}
    const anchor=menu.querySelector('summary').getBoundingClientRect();
    panel.style.maxHeight=`${Math.max(120,window.innerHeight-24)}px`;
    const rect=panel.getBoundingClientRect();
    const top=anchor.bottom+6+rect.height<=window.innerHeight-12?anchor.bottom+6:Math.max(12,anchor.top-rect.height-6);
    panel.style.left=`${Math.max(12,Math.min(anchor.right-rect.width,window.innerWidth-rect.width-12))}px`;
    panel.style.top=`${top}px`;
  },true);
  document.addEventListener('pointerdown',event=>{
    if(!event.target.closest('.training-row-menu'))closePracticeActionMenus();
  });
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    const menu=document.querySelector('.training-row-menu[open]');
    if(menu){event.preventDefault();closePracticeActionMenus();menu.querySelector('summary').focus();}
  });
  window.addEventListener('resize',()=>closePracticeActionMenus());
  document.addEventListener('scroll',event=>{if(!event.target.closest?.('.training-row-menu>div'))closePracticeActionMenus();},true);
  practiceWorkspace?.addEventListener('click', event=>{
    if(event.target.closest('.training-row-menu button'))closePracticeActionMenus();
    const row=event.target.closest('[data-practice-row]');
    if(row&&!event.target.closest('button,details,input,label,a')){const checkbox=row.querySelector('[data-practice-bulk-id]');if(checkbox){checkbox.checked=!checkbox.checked;updatePracticeBulkSelection();}return;}

    const sectionToggle = event.target.closest('.dd-section-toggle');
    if (sectionToggle) {
      const expanded = sectionToggle.getAttribute('aria-expanded') !== 'true';
      sectionToggle.setAttribute('aria-expanded',String(expanded));
      sectionToggle.closest('.dd-workspace-sidebar').classList.toggle('is-expanded',expanded);
      return;
    }
    const playerSection = event.target.closest('[data-player-practice-view]');
    if (playerSection && ['pending','completed'].includes(playerSection.dataset.playerPracticeView)) {
      playerPracticeViewFilter = playerSection.dataset.playerPracticeView;
      window._diqPracticeLocationChanged?.(playerPracticeViewFilter);
      playerPracticePage = 1;
      void loadPracticeAssignments('player');
      return;
    }

    const review = event.target.closest('[data-assignment-review]');
    if(review){
      coachResultsAppliedFilters = {assignmentId:review.dataset.assignmentReview,playerId:review.dataset.reviewPlayer};
      Object.entries(coachFilterControls()).forEach(([key,control])=>{
        if(!control) return;
        if(control.multiple) Array.from(control.options).forEach(option=>option.selected=option.value===coachResultsAppliedFilters[key]);
        else control.value=coachResultsAppliedFilters[key] || '';
      });
      renderCoachPlayerChoices();
      document.getElementById('coachAttemptView').value='all';
      setCoachReviewView('attempts');
      selectTrainingSection('attempts');
      return;
    }
    if(event.target.closest('[data-practice-back]')){showPracticePane();requestAnimationFrame(()=>{updatePracticeTabIndicator();window.scrollTo({top:trainingPracticeListScroll,behavior:'instant'});const button=[...coachPracticeList.querySelectorAll('[data-practice-progress]')].find(item=>item.dataset.practiceProgress===trainingPracticeSelectedId);button?.focus({preventScroll:true});});return;}
    const progress = event.target.closest('[data-practice-progress]');
    if(progress){showPracticeProgress(coachPracticeAssignments.find(item=>item.id===progress.dataset.practiceProgress));return;}
    if(event.target.closest('[data-practice-show-selected]')){practiceSituationSearch.value='';practiceSituationCategory.value='';practiceSituationDifficulty.value='';filterPracticeSituationChoices();practiceSituationSearch.focus();return;}
    const shift=event.target.closest('[data-queue-shift]');
    if(shift){
      if(shift.disabled||practiceEditingAssignment?.status==='active')return;
      const index=practiceQueue.indexOf(shift.dataset.queueShift),target=index+Number(shift.dataset.direction);
      if(index>=0&&target>=0&&target<practiceQueue.length){[practiceQueue[index],practiceQueue[target]]=[practiceQueue[target],practiceQueue[index]];updatePracticeSelection();[...document.querySelectorAll('[data-queue-drag]')].find(button=>button.dataset.queueDrag===shift.dataset.queueShift)?.focus({preventScroll:true});}
      return;
    }
    const removeFromQueue=event.target.closest('[data-queue-remove]');
    if(removeFromQueue){if(practiceEditingAssignment?.status==='active')return;const input=[...practiceSituationChoices.querySelectorAll('input[type=checkbox]')].find(input=>input.value===removeFromQueue.dataset.queueRemove);if(input)input.checked=false;updatePracticeSelection();document.getElementById('practiceOrderTitle')?.focus();return;}
    const pageButton = event.target.closest('[data-practice-page]');
    if(pageButton && !pageButton.disabled){
      const page = Number(pageButton.dataset.practicePage || 1);
      if(pageButton.dataset.practiceRole === 'player'){
        playerPracticePage = page;
        void loadPracticeAssignments('player');
      }else{
        coachPracticePage = page;
        void loadPracticeAssignments('coach');
      }
      return;
    }
    const start = event.target.closest('[data-practice-start]');
    if(start){
      void startGuidedPractice(start.dataset.practiceStart);
      return;
    }
    const edit = event.target.closest('[data-practice-edit]');
    if(edit){
      editPracticeAssignment(coachPracticeAssignments.find(assignment=>assignment.id === edit.dataset.practiceEdit));
      return;
    }
    if(event.target.closest('[data-practice-select-page],[data-practice-clear-selection]')) {
      const select = Boolean(event.target.closest('[data-practice-select-page]'));
      coachPracticeList.querySelectorAll('[data-practice-bulk-id]').forEach(input => input.checked = select);
      updatePracticeBulkSelection();
      return;
    }
    const deleteOne=event.target.closest('[data-practice-delete-one]');
    const bulkDelete=event.target.closest('[data-practice-delete-selected]');
    if(deleteOne||bulkDelete){
      const ids=deleteOne?[deleteOne.dataset.practiceDeleteOne]:[...coachPracticeList.querySelectorAll('[data-practice-bulk-id]:checked')].map(input=>input.dataset.practiceBulkId);
      if(!ids.length){setPracticeStatus(coachPracticeStatus,'Select practices to delete.','error');return;}
      openPracticeDeletion(ids,deleteOne||bulkDelete);
      return;
    }
    const remove = event.target.closest('[data-practice-delete]');
    if(remove){
      if(!window.confirm('Permanently delete this unused draft? This cannot be undone.')) return;
      remove.disabled = true;
      void diqApiRequest(`practice/assignments/${encodeURIComponent(remove.dataset.practiceDelete)}`, {
        method:'DELETE',
      }).then(()=>{
        resetPracticeForm();
        setPracticeStatus(coachPracticeStatus, 'Draft deleted.', 'success');
        return loadPracticeAssignments('coach');
      }).catch(error=>setPracticeStatus(coachPracticeStatus, error?.message || 'Draft could not be deleted.', 'error'));
      return;
    }
    const action = event.target.closest('[data-practice-action]');
    if(action){
      const verb = action.dataset.practiceAction;
      if(['cancel','archive'].includes(verb) && !window.confirm(
        verb === 'cancel'
          ? 'Cancel this practice? It will immediately leave every player queue.'
          : 'Archive this practice? It will immediately leave every player queue.',
      )) return;
      action.disabled = true;
      void diqApiRequest(`practice/assignments/${encodeURIComponent(action.dataset.assignmentId)}`, {
        method:'PATCH',
        body:JSON.stringify({ action:verb }),
      }).then(result=>{
        const actionLabel = { publish:'published', archive:'archived', close:'closed', cancel:'cancelled', restore:'restored', duplicate:'duplicated', retake:'created as a new retake draft' }[verb] || 'updated';
        if(['duplicate','retake'].includes(verb)){
          coachPracticeViewFilter = 'draft';
          coachPracticePage = 1;
          practiceLifecycleTabs?.querySelectorAll('[data-practice-view]').forEach(tab=>{
            tab.classList.toggle('is-active', tab.dataset.practiceView === 'draft');
            tab.setAttribute('aria-selected', String(tab.dataset.practiceView === 'draft'));
          });
          practiceEditingAssignment = result.assignment || null;
        }
        setPracticeStatus(coachPracticeStatus, `Assignment ${actionLabel}.`, 'success');
        return loadPracticeAssignments('coach');
      }).then(()=>{
        if(practiceEditingAssignment) editPracticeAssignment(practiceEditingAssignment);
      }).catch(error=>setPracticeStatus(coachPracticeStatus, error?.message || 'Assignment could not be updated.', 'error'));
    }
  });

  function setCoachResultsStatus(message, state=''){
    if(!coachResultsStatus) return;
    coachResultsStatus.textContent = message || '';
    coachResultsStatus.className = `operation-status${state ? ` is-${state}` : ''}`;
  }

  function closeCoachPlayerPicker(restoreFocus=false){
    const picker = document.getElementById('coachPlayerPicker');
    if(!picker?.open) return;
    picker.open = false;
    if(restoreFocus) picker.querySelector('summary')?.focus();
  }
  document.addEventListener('pointerdown', event=>{
    const picker = document.getElementById('coachPlayerPicker');
    if(picker?.open && !picker.contains(event.target)) closeCoachPlayerPicker();
  });
  document.addEventListener('keydown', event=>{
    if(event.key === 'Escape' && document.getElementById('coachPlayerPicker')?.open){
      event.preventDefault();
      event.stopPropagation();
      closeCoachPlayerPicker(true);
    }
  }, true);
  document.getElementById('coachPlayerPicker')?.addEventListener('focusout', event=>{
    if(event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) closeCoachPlayerPicker();
  });

  function coachPlayerValue(){return Array.from(coachResultsPlayerSelect.selectedOptions).map(option=>option.value).filter(Boolean).join(',');}
  function renderCoachPlayerChoices(){
    const container = document.getElementById('coachPlayerChoices');
    if(!container) return;
    container.replaceChildren();
    const selected = coachPlayerValue().split(',').filter(Boolean);
    document.getElementById('coachPlayerPickerLabel').textContent = selected.length ? `${selected.length} player${selected.length === 1 ? '' : 's'} selected` : 'All players';
    const all = document.createElement('button'); all.type='button'; all.className='btn btn-ghost'; all.textContent='All players';
    all.addEventListener('click', ()=>{Array.from(coachResultsPlayerSelect.options).forEach(option=>option.selected=false);renderCoachPlayerChoices();applyCoachResultsFilters();});
    container.appendChild(all);
    Array.from(coachResultsPlayerSelect.options).filter(option=>option.value).forEach(option=>{
      const label = document.createElement('label'); const input = document.createElement('input'); input.type='checkbox';input.value=option.value;input.checked=option.selected;
      input.addEventListener('change', ()=>{option.selected=input.checked;document.getElementById('coachPlayerPickerLabel').textContent=coachPlayerValue() ? `${coachPlayerValue().split(',').length} players selected` : 'All players';applyCoachResultsFilters();});
      label.append(input, document.createTextNode(option.textContent));container.appendChild(label);
    });
  }
  function populateCoachResultsPlayers(teamId){
    if(!coachResultsPlayerSelect) return;
    const selected = new Set(Array.from(coachResultsPlayerSelect.selectedOptions).map(option=>option.value));
    coachResultsPlayerSelect.innerHTML = '<option value="">All recent team activity</option>';
    const team = findTeam(teamId);
    (team?.roster || []).filter(player => player.role !== 'coach').forEach(player=>{
      const option = document.createElement('option');
      option.value = player.playerId;
      option.textContent = `#${player.number || '—'} ${player.name}`;
      coachResultsPlayerSelect.appendChild(option);
    });
    Array.from(coachResultsPlayerSelect.options).forEach(option=>option.selected = selected.has(option.value));
    renderCoachPlayerChoices();
  }

  function populateCoachResultsSituations(){
    if(!coachResultsSituationSelect) return;
    const selected = coachResultsSituationSelect.value;
    coachResultsSituationSelect.innerHTML = '<option value="">All situations</option>';
    (Array.isArray(SITUATIONS) ? SITUATIONS : []).forEach(situation=>{
      const option = document.createElement('option');
      option.value = String(situation.key || '');
      option.textContent = situation.title
        ? `${situation.title}`
        : String(situation.key || 'Situation');
      coachResultsSituationSelect.appendChild(option);
    });
    if(selected && [...coachResultsSituationSelect.options].some(option=>option.value === selected)){
      coachResultsSituationSelect.value = selected;
    }
  }

  function replaceCoachResultsOptions(select, placeholder, options, valueFor, labelFor){
    if(!select) return;
    const selected = select.value;
    const selections = new Set(Array.from(select.selectedOptions).map(option=>option.value));
    select.replaceChildren();
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = placeholder;
    select.appendChild(empty);
    (Array.isArray(options) ? options : []).forEach(item=>{
      const option = document.createElement('option');
      option.value = String(valueFor(item) || '');
      option.textContent = String(labelFor(item) || option.value);
      select.appendChild(option);
    });
    if(select.multiple){Array.from(select.options).forEach(option=>option.selected = selections.has(option.value));renderCoachPlayerChoices();}
    else if(selected && [...select.options].some(option=>option.value === selected)) select.value = selected;
  }

  function applyCoachResultsOptions(options){
    if(!options) return;
    replaceCoachResultsOptions(
      coachResultsPlayerSelect,
      'All recent team activity',
      options.players,
      player=>player.id,
      player=>`#${player.number || '—'} ${player.name}`,
    );
    replaceCoachResultsOptions(
      coachResultsSeasonSelect,
      'All seasons',
      options.seasons,
      season=>season.id,
      season=>`${season.name}${season.status === 'active' ? '' : ` · ${season.status}`}`,
    );
    replaceCoachResultsOptions(
      coachResultsAssignmentSelect,
      'All assignments',
      options.assignments,
      assignment=>assignment.id,
      assignment=>[
        assignment.title,
        Number(assignment.cycleNumber) > 1 ? `Retake ${assignment.cycleNumber}` : '',
        assignment.seasonName || '',
      ].filter(Boolean).join(' · '),
    );
    replaceCoachResultsOptions(
      coachResultsSituationSelect,
      'All situations',
      options.situations,
      situation=>situation.key,
      situation=>[situation.title, window._diqAudienceLabel?.(situation)].filter(Boolean).join(' · '),
    );
    replaceCoachResultsOptions(
      coachResultsCategorySelect,
      'All categories',
      options.categories,
      category=>category.id,
      category=>category.label,
    );
  }

  function readCoachResultsFilters(){
    return {
      view:document.getElementById('coachAttemptView')?.value || 'all',
      playerId:Array.from(coachResultsPlayerSelect?.selectedOptions || []).map(option=>option.value).filter(Boolean).join(','),
      seasonId:String(coachResultsSeasonSelect?.value || ''),
      assignmentId:String(coachResultsAssignmentSelect?.value || ''),
      situationKey:String(coachResultsSituationSelect?.value || ''),
      difficulty:String(coachResultsDifficultySelect?.value || ''),
      categoryId:String(coachResultsCategorySelect?.value || ''),
      activityType:String(coachResultsActivitySelect?.value || ''),
      outcome:String(coachResultsOutcomeSelect?.value || ''),
      dateFrom:String(coachResultsDateFrom?.value || ''),
      dateTo:String(coachResultsDateTo?.value || ''),
    };
  }

  function coachResultsQuery(page=coachResultsPage){
    const query = new URLSearchParams({ page:String(page), view:document.getElementById('coachAttemptView')?.value || 'all' });
    Object.entries(coachResultsAppliedFilters).forEach(([key,value])=>{
      if(value) query.set(key, String(value));
    });
    return query;
  }

  function trainingScoreBand(value){
    if(value == null || value === '' || !Number.isFinite(Number(value)))return {color:'var(--text-primary)',label:'No recorded score'};
    const score=Math.round(Math.max(0,Math.min(100,Number(value))));
    return score<50?{color:'#a86000',label:'Needs attention'}:score<80?{color:'#2463bd',label:'Developing'}:{color:'#007f83',label:'Strong'};
  }
  function trainingScoreColor(value){return trainingScoreBand(value).color;}
  function renderCoachResultsSummary(summary={}){
    if(!coachResultsSummary) return;
    const formatPercent = value => value != null && Number.isFinite(Number(value)) ? `${Math.round(Number(value))}%` : '—';
    const completed = Number(summary.passed || 0) + Number(summary.failed || 0);
    const primary = [
      ['Failed attempts', Number(summary.failed || 0), `${Number(summary.passed || 0)} passed · ${completed} completed attempts`, 'volume'],
      ['Overall pass rate', completed ? formatPercent(Number(summary.passed || 0) / completed * 100) : '—', `${Number(summary.passed || 0)} of ${completed} completed attempts passed`, 'pass'],
      ['Average positioning score', formatPercent(summary.averageScorePercent), 'Across completed attempts with a recorded score', 'positioning'],
    ];
    const markup = primary.map(([label,value,context,metric])=>{
      const score=metric==='pass'?(completed?Number(summary.passed||0)/completed*100:null):summary.averageScorePercent;
      const band=trainingScoreBand(score);
      const color=metric==='volume'?(Number(summary.failed||0)>0?'#a86000':'var(--text-primary)'):band.color;
      return `<div class="coach-summary-card" data-metric="${metric}" style="--metric-color:${color}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong>${metric!=='volume'?`<span class="training-metric-band">${band.label}</span>`:''}<small>${escapeHtml(context)}</small></div>`;
    }).join('');
    let activityContext = document.getElementById('coachSummaryActivityContext');
    if(!activityContext){
      activityContext = document.createElement('p');
      activityContext.id = 'coachSummaryActivityContext';
      coachResultsSummary.before(activityContext);
    }
    const activePlayers = Number(summary.players || 0);
    activityContext.textContent = `${activePlayers} player${activePlayers === 1 ? '' : 's'} with activity in the selected period`;
    coachResultsSummary.innerHTML = markup;
    const playerSummary = document.getElementById('coachSelectedPlayerSummary');
    if(playerSummary){
      playerSummary.hidden = !coachResultsAppliedFilters.playerId;
      playerSummary.innerHTML = coachResultsAppliedFilters.playerId ? `<h3>${escapeHtml(coachResultsAppliedFilters.playerId.includes(',') ? 'Selected players' : (coachResultsPlayerSelect.selectedOptions[0]?.textContent || 'Player'))} · Summary</h3><div class="coach-results-summary">${markup}</div>` : '';
    }
  }

  function renderCoachDevelopmentInsights(insights={}, selectedPlayer=''){
    if(!coachDevelopmentInsights || !coachDevelopmentContent) return;
    const title = document.getElementById('coachDevelopmentTitle');
    if(title) title.textContent = selectedPlayer ? (selectedPlayer.includes(',') ? 'Selected players’ development' : 'Player development') : 'Team development';
    const finalizedAttempts = Number(insights.finalizedAttempts || 0);
    if(!finalizedAttempts){
      coachDevelopmentContent.innerHTML = '<div class="coach-results-empty">No completed results match these filters yet.</div>';
      return;
    }
    const hasNumber = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
    const formatPercent = value => hasNumber(value) ? `${Math.round(Number(value))}%` : '—';
    const positioning = insights.phases?.positioning || {};
    const sequence = insights.phases?.sequence || {};
    const phaseCard = (label, phase) => {
      const available=hasNumber(phase.passRate);
      const rate=available?Math.max(0,Math.min(100,Number(phase.passRate))):0;
      return `<div class="training-skill-donut"><h4>${escapeHtml(label)}</h4><div class="training-donut-value" style="--skill-color:${trainingScoreColor(available?rate:null)}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="49" fill="none" stroke="var(--border)" stroke-width="10"/><circle cx="60" cy="60" r="49" fill="none" stroke="var(--skill-color)" stroke-width="10" pathLength="100" stroke-dasharray="${rate} 100" transform="rotate(-90 60 60)"/></svg><strong>${escapeHtml(formatPercent(phase.passRate))}</strong></div><span class="training-skill-band" style="color:${trainingScoreColor(available?rate:null)}">${trainingScoreBand(available?rate:null).label}</span><p>${Number(phase.passed||0)} of ${Number(phase.attempts||0)} passed</p></div>`;
    };
    const trend = Array.isArray(insights.trend) ? insights.trend : [];
    const dated = trend.map(point => ({...point, time:Date.parse(`${point.period}${point.period.length === 7 ? '-01' : ''}T00:00:00Z`)})).filter(point=>Number.isFinite(point.time)).sort((a,b)=>a.time-b.time);
    const interval=dated[0]?.interval || 'day';
    const buckets=[];
    if(dated.length){
      const byTime=new Map(dated.map(point=>[point.time,point]));
      const cursor=new Date(dated[0].time);
      const last=dated.at(-1).time;
      while(cursor.valueOf()<=last){
        buckets.push(byTime.get(cursor.valueOf()) || {time:cursor.valueOf(),attempts:0,passed:0,passRate:null});
        if(interval==='month')cursor.setUTCMonth(cursor.getUTCMonth()+1);
        else cursor.setUTCDate(cursor.getUTCDate()+(interval==='week'?7:1));
      }
    }
    const maximum=Math.max(1,...buckets.map(point=>Number(point.attempts||0)));
    const trendMarkup=buckets.length?`<div class="training-results-legend"><span><i data-outcome="passed"></i>Passed</span><span><i data-outcome="failed"></i>Failed</span><span>Bar height = completed attempts</span></div><div class="training-daily-results">${buckets.map(point=>{
      const total=Number(point.attempts||0),passed=Number(point.passed||0),failed=total-passed;
      const label=(interval==='week'?'Week of ':'')+new Date(point.time).toLocaleDateString(undefined,{month:'short',...(interval==='month'?{year:'numeric'}:{day:'numeric'}),timeZone:'UTC'});
      return `<div class="training-daily-result"><div class="training-daily-plot" aria-hidden="true">${total?`<span class="training-daily-total">${total}</span><div class="training-daily-stack" style="height:${total/maximum*150}px"><span data-outcome="passed" style="height:${passed/total*100}%"></span><span data-outcome="failed" style="height:${failed/total*100}%"></span></div>`:'<span class="training-no-plays">—</span>'}</div><strong>${escapeHtml(label)}</strong><small>${total?`${passed} passed · ${failed} failed`:'No attempts'}</small>${total?`<small>${formatPercent(point.passRate)} pass rate</small>`:''}</div>`;
    }).join('')}</div>`:'<p class="coach-insight-empty">No completed attempts in this date range yet.</p>';
    const attention = Array.isArray(insights.attentionSituations) ? insights.attentionSituations : [];
    const attentionMarkup = attention.length ? `<div class="coach-review-table-wrap"><table class="coach-review-table training-priority-table"><thead><tr><th scope="col">Situation</th><th scope="col">Failed attempts</th><th scope="col">Positioning misses</th><th scope="col">Sequence misses</th><th scope="col"><span class="sr-only">Review</span></th></tr></thead><tbody>${attention.map(situation=>`<tr class="training-focus-history-row"><td><button type="button" class="training-history-title" data-attention-key="${escapeHtml(situation.situationKey||'')}">${escapeHtml(coachSituationName(situation))}</button></td><td>${Number(situation.missed||0)} of ${Number(situation.attempts||0)}</td><td>${Number(situation.positioningMisses||0)}</td><td>${Number(situation.sequenceMisses||0)}</td><td><span class="training-row-chevron" aria-hidden="true">›</span></td></tr>`).join('')}</tbody></table></div>` : '<p class="coach-insight-success">No missed situations in the filtered results.</p>';
    coachDevelopmentContent.innerHTML = `<div class="training-report-grid">
      <article class="training-report-panel training-report-trend"><h3>Results by ${interval}</h3><p>${finalizedAttempts} completed attempts · Passed and failed results</p>${trendMarkup}</article>
      <article class="training-report-panel training-report-skills"><h3>Pass rate by skill</h3><p>Passing results for each recorded skill.</p><div class="training-skill-donuts">${phaseCard('Positioning', positioning)}${phaseCard('Throw sequence', sequence)}</div><small>Skill pass rates count passing plays. Average positioning score above measures scoring accuracy.</small></article>
      <article class="training-report-panel training-report-priorities"><h3>Coaching priorities</h3><p>Review situations with unsuccessful plays. A play can include both positioning and sequence misses.</p>${attentionMarkup}</article>
    </div>`;
  }

  function resultBadge(value, state){
    if(value === '—') return '<span class="coach-review-empty">—</span>';
    return `<span class="coach-review-badge is-${state}">${escapeHtml(value)}</span>`;
  }

  function countText(value, kind){
    if(value === '—') return '<span class="coach-review-empty">—</span>';
    const [currentValue, totalValue] = String(value).split('/').map(Number);
    let state = 'warning';
    if(Number.isFinite(currentValue) && Number.isFinite(totalValue) && totalValue > 0){
      if(kind === 'tries'){
        state = currentValue <= 1 ? 'success' : currentValue >= totalValue ? 'fail' : 'warning';
      }else{
        const ratio = currentValue / totalValue;
        state = ratio >= 1 ? 'success' : ratio >= 0.5 ? 'warning' : 'fail';
      }
    }
    return `<span class="coach-review-count is-${state}">${escapeHtml(value)}</span>`;
  }

  function coachReviewValues(attempt){
    const phaseOne = attempt.phase1 || {
      ok:attempt.phase1Ok ?? (
        Number(attempt.phase) === 1
          ? Number(attempt.score) >= Number(attempt.total) && Number(attempt.total) > 0
          : null
      ),
      scoreCorrect:attempt.phase1ScoreCorrect ?? attempt.score,
      scoreTotal:attempt.phase1ScoreTotal ?? attempt.total,
      triesUsed:attempt.phase1TriesUsed ?? (Number(attempt.phase) === 1 ? attempt.triesUsed : null),
      elapsed:attempt.phase1Elapsed ?? (Number(attempt.phase) === 1 ? attempt.timeElapsed : null),
    };
    const stages = Array.isArray(attempt.sequenceStages) ? attempt.sequenceStages : [];
    const lastStage = stages[stages.length - 1] || (Number(attempt.phase) === 2 ? {
      success:attempt.sequenceSuccess ?? attempt.success,
      triesUsed:attempt.triesUsed,
      timeElapsed:attempt.timeElapsed,
      picked:attempt.picked,
    } : null);
    const sequence = Array.isArray(lastStage?.picked) ? lastStage.picked : [];
    const outcome = attempt.outcome
      || (attempt.success === true ? 'passed' : attempt.success === false ? 'failed' : null);
    return {
      dateTime: new Date(attempt.completedAt || attempt.startedAt || attempt.createdAt || attempt.ts).toLocaleString(),
      positionResult: attempt.lifecycleStatus === 'incomplete'
        ? 'IN PROGRESS'
        : outcome === 'abandoned' ? 'NOT FINISHED' : outcome === 'passed' ? 'PASS' : outcome === 'failed' ? 'FAIL' : '—',
      positionScore: phaseOne?.scoreCorrect != null && phaseOne?.scoreTotal != null
        ? `${phaseOne.scoreCorrect}/${phaseOne.scoreTotal}` : '—',
      positionTries: phaseOne?.triesUsed != null ? `${phaseOne.triesUsed}/${MAX_TRIES}` : '—',
      positionTime: phaseOne?.elapsed != null ? `${phaseOne.elapsed}s` : '—',
      sequenceResult: lastStage ? (lastStage.success ? 'PASS' : 'FAIL') : '—',
      sequenceTries: lastStage?.triesUsed != null ? `${lastStage.triesUsed}/${MAX_TRIES}` : '—',
      sequenceTime: lastStage?.timeElapsed != null ? `${lastStage.timeElapsed}s` : '—',
      selectedSequence: sequence.length ? sequence.join(' → ') : '—',
    };
  }

  function coachSituationName(record){
    const situation = (SITUATIONS || []).find(item=>item.key === record.situationKey);
    if(!situation) return record.situationTitle || 'Situation';
    const parts = situationDisplayLabel(situation).split(' · ');
    return parts.length > 1 ? `${parts.slice(1).join(' · ')} · ${parts[0]}` : parts[0];
  }

  let allSelectedAttemptIds=null,attemptSelectionScope='';
  function renderCoachResultsPage(report){
    if(!coachResultsList || !coachResultsPagination) return;
    const attempts = Array.isArray(report.attempts) ? report.attempts : [];
    const canDelete=canWriteTraining(DIQ_AUTH_USER || window.__DIQ_AUTH_USER__,trainingScopeTeams.find(team=>team.id===staffTeamId())||{id:staffTeamId()});
    const selectionScope=JSON.stringify([DIQ_AUTH_USER?.id,staffTeamId(),coachResultsAppliedFilters,report.mode]);
    if(attemptSelectionScope!==selectionScope){attemptSelectionScope=selectionScope;allSelectedAttemptIds=null;}
    const selectedPlayer = (report.playerIds || [report.playerId].filter(Boolean)).join(',');
    const heading = document.getElementById('coachResultsTitle');
    const subtitle = document.getElementById('coachResultsSubtitle');
    if(heading) heading.textContent = document.body.classList.contains('training-redesign-open') ? 'Attempt history' : selectedPlayer ? (selectedPlayer.includes(',') ? 'Selected Players’ Reviews' : 'Player Reviews') : 'Team Reviews';
    if(subtitle) subtitle.textContent = selectedPlayer ? `${coachResultsPlayerSelect.selectedOptions[0]?.textContent||'Selected players'} · Review results and identify coaching opportunities.` : 'Review player results and identify coaching opportunities.';
    renderCoachResultsSummary(report.summary || {});
    renderCoachDevelopmentInsights(report.insights || {}, selectedPlayer);
    coachResultsList.replaceChildren();
    if(!attempts.length){
      coachResultsList.innerHTML = '<div class="coach-results-empty">No saved player results were found.</div>';
    }else{
      const rows = attempts.map((attempt, attemptIndex)=>{
        const values = coachReviewValues(attempt);
        const positionState = values.positionResult === 'PASS'
          ? 'success'
          : ['NOT FINISHED', 'IN PROGRESS'].includes(values.positionResult) ? 'warning' : 'fail';
        const sequenceState = values.sequenceResult === 'PASS' ? 'success' : 'fail';
        const situationMetadata = [
          attempt.difficulty
            ? `${String(attempt.difficulty).charAt(0).toUpperCase()}${String(attempt.difficulty).slice(1)}`
            : '',
          attempt.primaryCategory || '',
        ].filter(Boolean).join(' · ');
        return `<tr class="training-attempt-row" data-attempt-row="${attemptIndex}" data-attempt-id="${escapeHtml(attempt.id || '')}">
          ${canDelete?`<td class="attempt-select-cell"><input type="checkbox" data-attempt-select="${escapeHtml(attempt.id||'')}" aria-label="Select attempt by ${escapeHtml(attempt.playerName||'player')} for ${escapeHtml(coachSituationName(attempt))}" ${attempt.lifecycleStatus==='incomplete'?'disabled title="An in-progress attempt cannot be deleted"':''}></td>`:''}
          <td><span class="coach-review-primary">#${escapeHtml(attempt.playerNumber || '—')} ${escapeHtml(attempt.playerName || '')}</span></td>
          <td><button type="button" class="training-history-title" data-attempt-index="${attemptIndex}">${escapeHtml(coachSituationName(attempt))}</button></td>
          <td><span class="training-result"><span aria-hidden="true" class="training-history-result-icon" data-result="${positionState}">${values.positionResult==='PASS'?'✓':values.positionResult==='FAIL'?'×':values.positionResult==='IN PROGRESS'?'◷':'○'}</span>${values.positionResult==='PASS'?'Passed':values.positionResult==='FAIL'?'Failed':values.positionResult==='IN PROGRESS'?'In progress':'Not finished'}</span></td>
          <td class="training-history-score">${escapeHtml(values.positionScore.replace('/', ' of '))}</td>
          <td>${escapeHtml(trainingDate(attempt.completedAt||attempt.startedAt||attempt.createdAt||attempt.ts))}</td>
          ${canDelete?'':'<td><span class="training-row-chevron" aria-hidden="true">›</span></td>'}
        </tr>`;
      }).join('');
      coachResultsList.innerHTML = `${canDelete?'<div class="attempt-bulk-actions"><span data-attempt-selection-count role="status">0 selected</span><button class="dd-button" type="button" data-attempt-select-matching>Select all matching attempts across all pages</button><button class="dd-button" type="button" data-attempt-clear>Clear selection</button><button class="dd-button" data-variant="danger" type="button" data-delete-attempts disabled>Delete selected attempts…</button></div>':''}<div class="coach-review-table-wrap">
        <table class="coach-review-table coach-results-table">
          <thead><tr>
            ${canDelete?'<th class="attempt-select-cell"><input type="checkbox" data-attempt-select-all aria-label="Select all eligible attempts on this page"></th>':''}<th>Player</th><th>Situation</th><th>Result</th><th class="training-history-score">Position score</th><th class="training-history-date">When</th>${canDelete?'':'<th><span class="training-sr-only">Open review</span></th>'}
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
    }
    const updateAttemptSelection=()=>{
      const boxes=[...coachResultsList.querySelectorAll('[data-attempt-select]:not(:disabled)')];
      if(allSelectedAttemptIds)for(const input of boxes)input.checked=allSelectedAttemptIds.includes(input.dataset.attemptSelect);
      const selected=boxes.filter(input=>input.checked),totalSelected=allSelectedAttemptIds?allSelectedAttemptIds.length:selected.length;
      const all=coachResultsList.querySelector('[data-attempt-select-all]');if(all){all.checked=boxes.length>0&&boxes.length===selected.length;all.indeterminate=selected.length>0&&selected.length<boxes.length;all.disabled=!boxes.length;}
      const count=coachResultsList.querySelector('[data-attempt-selection-count]');if(count)count.textContent=allSelectedAttemptIds?`${totalSelected} selected across all pages`:`${selected.length} selected`;
      const remove=coachResultsList.querySelector('[data-delete-attempts]');if(remove)remove.disabled=!totalSelected;
      for(const input of boxes)input.closest('tr')?.classList.toggle('attempt-row-selected',input.checked);
    };
    coachResultsList.querySelector('[data-attempt-clear]')?.addEventListener('click',()=>{allSelectedAttemptIds=null;coachResultsList.querySelectorAll('[data-attempt-select]').forEach(input=>input.checked=false);updateAttemptSelection();});
    coachResultsList.querySelector('[data-attempt-select-matching]')?.addEventListener('click',async event=>{
      const button=event.currentTarget;button.disabled=true;
      try{const selection=await diqApiRequest(`reports/team/${encodeURIComponent(staffTeamId())}/selection?${coachResultsQuery()}`,{cache:'no-store'});if(attemptSelectionScope!==selectionScope||!button.isConnected)return;allSelectedAttemptIds=selection.ids;updateAttemptSelection();}
      catch(error){setCoachResultsStatus(error.message||'Unable to select matching attempts.','error');}
      finally{button.disabled=false;}
    });
    coachResultsList.querySelector('[data-attempt-select-all]')?.addEventListener('change',event=>{allSelectedAttemptIds=null;coachResultsList.querySelectorAll('[data-attempt-select]:not(:disabled)').forEach(input=>input.checked=event.target.checked);updateAttemptSelection();});
    coachResultsList.querySelectorAll('[data-attempt-select]').forEach(input=>input.addEventListener('change',()=>{if(allSelectedAttemptIds){allSelectedAttemptIds=input.checked?[...new Set([...allSelectedAttemptIds,input.dataset.attemptSelect])]:allSelectedAttemptIds.filter(id=>id!==input.dataset.attemptSelect);}updateAttemptSelection();}));
    coachResultsList.querySelectorAll('[data-attempt-row]').forEach(row=>row.addEventListener('click',event=>{if(event.target.closest('button,a,input'))return;const checkbox=row.querySelector('[data-attempt-select]');if(checkbox){if(!checkbox.disabled){checkbox.checked=!checkbox.checked;checkbox.dispatchEvent(new Event('change'));}}else row.querySelector('[data-attempt-index]')?.click();}));
    updateAttemptSelection();
    coachResultsList.querySelector('[data-delete-attempts]')?.addEventListener('click',async()=>{
      const ids=allSelectedAttemptIds?[...allSelectedAttemptIds]:[...coachResultsList.querySelectorAll('[data-attempt-select]:checked:not(:disabled)')].map(input=>input.dataset.attemptSelect);
      if(!ids.length)return;
      const selected=attempts.filter(attempt=>ids.includes(attempt.id));
      const names=allSelectedAttemptIds?'Selection covers all pages of the current team, player, and report filters.':selected.map(attempt=>`${attempt.playerName||'Player'} · ${coachSituationName(attempt)}`).join('\n');
      if(!window.confirm(`Permanently delete ${ids.length} ${ids.length===1?'attempt':'attempts'}?\n${names}\n\nResults and reports will be recalculated. Linked practice progress will be rebuilt from remaining attempts. If no qualifying result remains, that situation becomes pending again and an otherwise active or completed practice may reopen. Closed, canceled, and archived practices remain inactive. Other attempts and player accounts are kept. This cannot be undone.`))return;
      const teamId=staffTeamId();
      coachResultsList.inert=true;
      setCoachResultsStatus('Deleting selected attempts…','pending');
      try{
        await diqApiRequest('attempts/delete',{method:'POST',body:JSON.stringify({ids,confirmation:'DELETE'})});
        if(staffTeamId()!==teamId)return;
        allSelectedAttemptIds=null;coachResultsPage=1;coachResultsOptionsTeamId='';
        await loadCoachDatabaseReport();
        setCoachResultsStatus(`${ids.length} ${ids.length===1?'attempt':'attempts'} deleted. Practice progress recalculated.`,'success');
      }catch(error){setCoachResultsStatus(error.message||'Attempts could not be deleted.','error');}
      finally{coachResultsList.inert=false;}
    });
    coachResultsList.querySelectorAll('[data-attempt-index]').forEach(button => {
      button.addEventListener('click', () => {
        const attempt = attempts[Number(button.dataset.attemptIndex)];
        if (attempt) window._diqOpenCoachReview?.(attempt, document.getElementById('fieldImg').src, BASES_NATIVE);
      });
    });
    coachResultsPagination.innerHTML = `
      <span class="training-results-count">${report.total} result${report.total === 1 ? '' : 's'} · Page ${report.page} of ${report.totalPages}</span><button class="btn btn-ghost" type="button" data-page="previous" ${report.hasPrevious ? '' : 'disabled'}>← Previous</button>
      <button class="btn btn-ghost" type="button" data-page="next" ${report.hasNext ? '' : 'disabled'}>Next →</button>`;
    coachResultsPagination.querySelector('[data-page="previous"]')?.addEventListener('click', ()=>{ coachResultsPage -= 1; void loadCoachDatabaseReport({ refreshAggregates:false }); });
    coachResultsPagination.querySelector('[data-page="next"]')?.addEventListener('click', ()=>{ coachResultsPage += 1; void loadCoachDatabaseReport({ refreshAggregates:false }); });
  }

  async function loadCoachDatabaseReport({ refreshAggregates=true }={}){
    const user = DIQ_AUTH_USER || window.__DIQ_AUTH_USER__;
    if(!user || !staffTeamId() || !coachResultsList) return;
    if(coachResultsOptionsTeamId !== staffTeamId()){
      coachResultsOptionsTeamId = '';
      coachResultsAggregateCache = { key:'', summary:null, insights:null };
      populateCoachResultsPlayers(staffTeamId());
      populateCoachResultsSituations();
    }
    const request = ++coachResultsRequest, team = staffTeamId();
    setCoachResultsStatus('Loading saved team results…', 'pending');
    try{
      const query = coachResultsQuery();
      if(coachResultsOptionsTeamId !== staffTeamId()) query.set('includeOptions', '1');
      const aggregateKey = JSON.stringify(coachResultsAppliedFilters);
      const canReuseAggregates = !refreshAggregates
        && coachResultsAggregateCache.key === aggregateKey
        && coachResultsAggregateCache.summary
        && coachResultsAggregateCache.insights;
      if(canReuseAggregates) query.set('includeAggregates', '0');
      const report = await diqApiRequest(`reports/team/${encodeURIComponent(team)}?${query}`, { cache:'no-store' });
      if(request !== coachResultsRequest || team !== staffTeamId() || user.id !== window.__DIQ_AUTH_USER__?.id) return;
      if(report.options){
        applyCoachResultsOptions(report.options);
        coachResultsOptionsTeamId = staffTeamId();
      }
      syncCoachFilterControls();
      if(report.summary && report.insights){
        coachResultsAggregateCache = {
          key:aggregateKey,
          summary:report.summary,
          insights:report.insights,
        };
      }
      renderCoachResultsPage({
        ...report,
        summary:report.summary || coachResultsAggregateCache.summary || {},
        insights:report.insights || coachResultsAggregateCache.insights || {},
      });
      setCoachResultsStatus('');
    }catch(error){
      if(request === coachResultsRequest && team === staffTeamId()) setCoachResultsStatus(error?.message || 'Unable to load saved team results.', 'error');
    }
  }
  window._diqLoadCoachDatabaseReport = loadCoachDatabaseReport;

  async function exportCoachDatabaseReport(){
    const user = DIQ_AUTH_USER || window.__DIQ_AUTH_USER__;
    if(!staffTeamId()) return;
    setCoachResultsStatus('Preparing CSV export…', 'pending');
    try{
      const query = coachResultsQuery(1);
      query.delete('page');
      const response = await fetch(diqApiUrl(`reports/team/${encodeURIComponent(staffTeamId())}/export?${query}`), {
        credentials:'same-origin',
        headers:{ Accept:'text/csv' },
      });
      if(!response.ok){
        let message = `CSV export failed (${response.status}).`;
        try{
          const body = await response.json();
          if(body?.error) message = body.error;
        }catch(_error){}
        throw new Error(message);
      }
      const disposition = response.headers.get('content-disposition') || '';
      const filename = disposition.match(/filename="([^"]+)"/i)?.[1]
        || 'diamond-defense-results.csv';
      downloadText(filename, await response.text(), 'text/csv;charset=utf-8');
      setCoachResultsStatus('CSV export downloaded.', 'success');
    }catch(error){
      setCoachResultsStatus(error?.message || 'Unable to export saved results.', 'error');
    }
  }

  function setCoachReviewView(view){
    coachReviewView = view === 'attempts' ? 'attempts' : 'overview';
    document.getElementById('coachReviewOverview').hidden = coachReviewView !== 'overview';
    document.getElementById('coachReviewAttempts').hidden = coachReviewView !== 'attempts';
    document.getElementById('coachResultsExportBtn').hidden = coachReviewView !== 'attempts';
    const showField=document.getElementById('coachAttemptView')?.closest('label');if(showField)showField.hidden=coachReviewView!=='attempts';
    document.querySelectorAll('[data-review-view]').forEach(button=>{
      const active = button.dataset.reviewView === coachReviewView;
      button.setAttribute('aria-pressed', String(active));
      button.className = active ? 'btn-green' : 'btn btn-ghost';
      button.tabIndex=active?0:-1;
    });
    if(document.body.classList.contains('training-redesign-open')){
      requestAnimationFrame(()=>{const rail=document.querySelector('.coach-review-views'),selected=rail?.querySelector('[aria-pressed="true"]');if(selected){rail.style.setProperty('--review-tab-left',selected.offsetLeft+'px');rail.style.setProperty('--review-tab-width',selected.offsetWidth+'px');}});
      syncTrainingLocation();
    }
  }
  document.querySelectorAll('[data-review-view]').forEach(button=>button.addEventListener('click', ()=>setCoachReviewView(button.dataset.reviewView)));
  document.querySelector('.coach-review-views')?.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    const tabs=[...document.querySelectorAll('[data-review-view]')],index=tabs.indexOf(event.target);if(index<0)return;
    event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+1)%tabs.length;tabs[next].click();tabs[next].focus();
  });
  setCoachReviewView('overview');

  function coachFilterControls(){
    return {playerId:coachResultsPlayerSelect,seasonId:coachResultsSeasonSelect,assignmentId:coachResultsAssignmentSelect,
      situationKey:coachResultsSituationSelect,difficulty:coachResultsDifficultySelect,categoryId:coachResultsCategorySelect,
      activityType:coachResultsActivitySelect,outcome:coachResultsOutcomeSelect,dateFrom:coachResultsDateFrom,dateTo:coachResultsDateTo};
  }
  function syncCoachFilterControls(){
    Object.entries(coachFilterControls()).forEach(([key,control])=>{
      if(!control)return;
      const value=String(coachResultsAppliedFilters[key]||'');
      if(control.multiple){const ids=new Set(value.split(','));Array.from(control.options).forEach(option=>option.selected=ids.has(option.value));}
      else control.value=value;
    });
    document.getElementById('coachDatePreset').value=coachResultsAppliedFilters.dateFrom||coachResultsAppliedFilters.dateTo?'custom':'';
    document.getElementById('coachCustomDates').hidden=!(coachResultsAppliedFilters.dateFrom||coachResultsAppliedFilters.dateTo);
    renderCoachPlayerChoices();renderCoachActiveFilters();
  }
  function renderCoachActiveFilters(){
    const container = document.getElementById('coachActiveFilters');
    if(!container) return;
    container.replaceChildren();
    const controls = coachFilterControls();
    const entries = Object.entries(controls).filter(([key])=>coachResultsAppliedFilters[key]);
    container.hidden=entries.length===0;
    const heading = document.createElement('strong');
    heading.className = 'coach-active-filter-heading';
    heading.textContent = entries.length ? `Active filters (${entries.length})` : 'No filters applied · All team activity';
    container.appendChild(heading);
    entries.forEach(([key,control])=>{
      const value = coachResultsAppliedFilters[key];
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'coach-filter-chip';
      const label = control.closest('label')?.querySelector('span')?.textContent || '';
      const option = Array.from(control.options || []).find(option=>option.value === value);
      const display = key === 'playerId' ? value.split(',').map(id=>Array.from(control.options).find(option=>option.value===id)?.textContent || id).join(', ') : control.type === 'date' ? new Date(`${value}T12:00:00`).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}) : option?.textContent || value;
      button.textContent = `${label}: ${display} ×`;
      button.setAttribute('aria-label', `Remove ${label} filter`);
      button.addEventListener('click', ()=>{
        delete coachResultsAppliedFilters[key]; control.value='';
        if(key === 'playerId'){Array.from(control.options).forEach(option=>option.selected=false);renderCoachPlayerChoices();}
        if(control.type === 'date'){
          document.getElementById('coachDatePreset').value = coachResultsDateFrom.value || coachResultsDateTo.value ? 'custom' : '';
          document.getElementById('coachCustomDates').hidden = !coachResultsDateFrom.value && !coachResultsDateTo.value;
        }
        coachResultsPage = 1;
        coachResultsAggregateCache = {key:'',summary:null,insights:null};
        renderCoachActiveFilters();
        void loadCoachDatabaseReport();
      });
      container.appendChild(button);
    });
    const extra = entries.filter(([key])=>!['playerId','dateFrom','dateTo'].includes(key)).length;
    document.getElementById('coachExtraFilterCount').textContent = extra ? `· ${extra} active` : '';
    updateCoachFilterPending();
  }
  function updateCoachFilterPending(){
    Object.entries(coachFilterControls()).forEach(([key,control])=>{
      const applied = String(coachResultsAppliedFilters[key] || '');
      control.classList.toggle('is-applied-filter', Boolean(applied) && (key === 'playerId' ? coachPlayerValue() : control.value) === applied);
    });
    const changed = Object.entries(coachFilterControls()).some(([key,control])=>(key === 'playerId' ? coachPlayerValue() : control.value) !== String(coachResultsAppliedFilters[key] || ''));
    document.getElementById('coachFilterPending').hidden = !changed;
    document.getElementById('coachResultsApplyBtn').textContent = changed ? 'Apply changes' : 'Apply';
  }
  document.querySelector('.coach-results-filter')?.addEventListener('change', updateCoachFilterPending);
  document.querySelector('.coach-results-filter')?.addEventListener('input', updateCoachFilterPending);
  renderCoachActiveFilters();

  function applyCoachResultsFilters(){
    const filters = readCoachResultsFilters();
    if(filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo){
      setCoachResultsStatus('The From date must be before the Through date.', 'error');
      return;
    }
    coachResultsAppliedFilters = filters;
    syncTrainingLocation();
    renderCoachActiveFilters();
    coachResultsPage = 1;
    coachResultsAggregateCache = { key:'', summary:null, insights:null };
    void loadCoachDatabaseReport();
  }

  function clearCoachResultsFilters(){
    closeCoachPlayerPicker();
    if(coachResultsPlayerSelect){Array.from(coachResultsPlayerSelect.options).forEach(option=>option.selected=false);renderCoachPlayerChoices();}
    if(coachResultsSeasonSelect) coachResultsSeasonSelect.value = '';
    if(coachResultsAssignmentSelect) coachResultsAssignmentSelect.value = '';
    if(coachResultsSituationSelect) coachResultsSituationSelect.value = '';
    if(coachResultsDifficultySelect) coachResultsDifficultySelect.value = '';
    if(coachResultsCategorySelect) coachResultsCategorySelect.value = '';
    if(coachResultsActivitySelect) coachResultsActivitySelect.value = '';
    if(coachResultsOutcomeSelect) coachResultsOutcomeSelect.value = '';
    if(coachResultsDateFrom) coachResultsDateFrom.value = '';
    if(coachResultsDateTo) coachResultsDateTo.value = '';
    coachResultsAppliedFilters = {};
    document.getElementById('coachDatePreset').value = '';
    document.getElementById('coachCustomDates').hidden = true;
    document.getElementById('coachAttemptView').value = 'all';
    renderCoachActiveFilters();
    coachResultsPage = 1;
    coachResultsAggregateCache = { key:'', summary:null, insights:null };
    void loadCoachDatabaseReport();
  }

  let trainingTeamId = '';
  let trainingUserId = '';
  let trainingScopeTeams = [];
  let trainingScopeHierarchy = [];
  let trainingRecentTeams = [];
  let trainingReadOnly = false;
  let trainingCatalog = [];
  let trainingCatalogTeam = '';
  function canWriteTraining(user, team) {
    return user?.role === 'admin' || user?.coachedTeamIds?.includes(team?.id) ||
      user?.directorScopes?.some(scope => scope.role === 'regional_director' && scope.regionId === team?.parent?.id);
  }
  async function loadTrainingCatalog(teamId) {
    if (!teamId || trainingCatalogTeam === teamId) return;
    const result = await diqApiRequest(`teams/${encodeURIComponent(teamId)}/playbook?includeSituations=true`, { cache: 'no-store' });
    if (staffTeamId() !== teamId) return;
    trainingCatalog = result.situations || [];
    trainingCatalogTeam = teamId;
    renderPracticeFormChoices();
  }
  function staffTeamId(){
    const user=DIQ_AUTH_USER || window.__DIQ_AUTH_USER__;
    if(trainingUserId!==user?.id){trainingUserId=user?.id;trainingTeamId='';trainingScopeTeams=[];trainingCatalog=[];trainingCatalogTeam='';}
    const allowed=trainingScopeTeams.length ? trainingScopeTeams.map(team => team.id)
      : user?.role==='admin' ? (TEAMS.teams||[]).map(team => team.id) : user?.coachedTeamIds || [];
    return allowed.includes(trainingTeamId)?trainingTeamId:allowed.includes(user?.teamId)?user.teamId:allowed[0]||'';
  }
  window._diqStaffTeamId=staffTeamId;
  function refreshTrainingTeamSelector(){
    const user=DIQ_AUTH_USER || window.__DIQ_AUTH_USER__;
    let label=document.getElementById('trainingTeamField');
    if(!label){label=document.createElement('label');label.id='trainingTeamField';label.className='field';label.append('Workspace');const select=document.createElement('select');select.id='trainingTeamSelect';select.setAttribute('aria-label','Workspace');label.append(select);document.querySelector('#coachCard .tools-panel-actions')?.before(label);
      select.onchange=()=>{if(!allowDiscardPracticeEdits()){select.value=staffTeamId();return;}trainingTeamId=select.value;coachResultsAppliedFilters={};resetPracticeForm();coachResultsPage=1;coachPracticePage=1;coachResultsOptionsTeamId='';selectTrainingSection(trainingSection);};
    }
    const previous=staffTeamId();
    const select=label.querySelector('select');
    const available=trainingScopeTeams.length ? trainingScopeTeams : (TEAMS.teams||[]).filter(team => (user?.coachedTeamIds || []).includes(team.id));
    select.replaceChildren(...available.map(team => new Option(team.name, team.id)));
    trainingTeamId=available.some(team=>team.id===previous)?previous:available[0]?.id||'';select.value=trainingTeamId;
    label.hidden=available.length<=1;
    const identity=document.getElementById('coachIdentity');
    if(identity) identity.textContent = user?.role === 'coach' && available.length <= 1
      ? user.teamName || '' : available.find(team => team.id === trainingTeamId)?.name || '';
  }
  function renderTrainingTeamSwitcher(){
    const context=document.getElementById('trainingSidebarContext');
    const select=document.getElementById('trainingTeamSelect');
    if(!context||!select)return;
    const available=[...select.options].map(option=>trainingScopeTeams.find(team=>team.id===option.value)||{id:option.value,name:option.textContent});
    let picker=document.getElementById('trainingTeamSwitcher');
    if(!picker){
      picker=document.createElement('details');picker.id='trainingTeamSwitcher';
      picker.innerHTML='<summary aria-label="Switch training team"><span class="training-switcher-current"></span><span aria-hidden="true">⌄</span></summary><div class="training-switcher-panel"><label class="dd-field">Find a team<input type="search" placeholder="Search team, region or district" aria-label="Search accessible teams"></label><div class="training-switcher-results"></div></div>';
      context.append(picker);
      picker.addEventListener('toggle',()=>{if(picker.open){picker.querySelector('input').value='';picker.refreshTeams?.();picker.querySelector('input').focus();}});
      picker.querySelector('input').addEventListener('input',()=>picker.refreshTeams?.());
      picker.addEventListener('keydown',event=>{
        const buttons=[...picker.querySelectorAll('.training-switcher-results button')];
        if(event.key==='Escape'){picker.open=false;picker.querySelector('summary').focus();}
        if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();const index=buttons.indexOf(document.activeElement);buttons[(index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();}
      });
      document.addEventListener('pointerdown',event=>{if(!picker.contains(event.target))picker.open=false;});
    }
    picker.hidden=available.length<=1||trainingSection==='scope';
    const regionLabel=team=>{
      const region=trainingScopeHierarchy.find(item=>item.id===team.parent?.id);
      const district=trainingScopeHierarchy.find(item=>item.id===region?.parent?.id);
      return [district?.name,region?.name].filter(Boolean).join(' / ');
    };
    const current=available.find(team=>team.id===select.value);
    picker.querySelector('.training-switcher-current').innerHTML=`<strong>${escapeHtml(current?.name||'Choose team')}</strong>${current&&regionLabel(current)?`<small>${escapeHtml(regionLabel(current))}</small>`:''}`;
    function draw(){
      const query=picker.querySelector('input').value.trim().toLowerCase();
      const teams=available.filter(team=>`${team.name} ${regionLabel(team)}`.toLowerCase().includes(query));
      const groups=new Map();
      if(!query){const recent=trainingRecentTeams.map(id=>teams.find(team=>team.id===id)).filter(Boolean);if(recent.length)groups.set('Recent teams',recent);}
      for(const team of teams){const group=regionLabel(team)||'Teams';if(!groups.has(group))groups.set(group,[]);groups.get(group).push(team);}
      const results=picker.querySelector('.training-switcher-results');
      results.innerHTML=[...groups].map(([name,items])=>`<section><h4>${escapeHtml(name)}</h4>${items.map(team=>`<button type="button" data-team-id="${escapeHtml(team.id)}" ${team.id===select.value?'aria-current="true"':''}>${escapeHtml(team.name)}${team.id===select.value?'<span aria-hidden="true">✓</span>':''}</button>`).join('')}</section>`).join('')||'<p role="status">No matching teams.</p>';
      results.querySelectorAll('button').forEach(button=>button.addEventListener('click',()=>{
        if(button.dataset.teamId===select.value){picker.open=false;return;}
        select.value=button.dataset.teamId;select.onchange();
        if(select.value===button.dataset.teamId){trainingRecentTeams=[select.value,...trainingRecentTeams.filter(id=>id!==select.value)].slice(0,4);picker.open=false;picker.querySelector('summary').focus();}
      }));
    }
    picker.refreshTeams=draw;
    draw();
  }
  const trainingOverviewRegion = document.getElementById('trainingOverviewRegion');
  const trainingOverviewStatus = document.getElementById('trainingOverviewStatus');
  const trainingOverviewRows = document.getElementById('trainingOverviewTeams');
  let trainingOverviewRequest = 0;
  const hasTrainingOverview = user => user?.role === 'admin' || Boolean(user?.directorScopes?.length);

  async function loadTrainingOverview() {
    const request = ++trainingOverviewRequest;
    const userId = window.__DIQ_AUTH_USER__?.id;
    const region = trainingOverviewRegion.value;
    trainingOverviewRows.replaceChildren();
    trainingOverviewStatus.textContent = 'Loading team progress…';
    try {
      const result = await diqApiRequest(region
        ? `training/overview?region=${encodeURIComponent(region)}` : 'training/overview', { cache: 'no-store' });
      if (request !== trainingOverviewRequest || userId !== window.__DIQ_AUTH_USER__?.id) return;
      const regions = new Map(result.regions.map(item => [item.id,
        item.organizationName ? `${item.organizationName} / ${item.name}` : item.name]));
      trainingOverviewRegion.replaceChildren(new Option('All regions', ''),
        ...[...regions].map(([id, name]) => new Option(name, id)));
      trainingOverviewRegion.value = region;
      document.getElementById('trainingOverviewRegionField').hidden = regions.size < 2;
      const search=document.getElementById('trainingOverviewSearch').value.trim().toLowerCase();
      const sort=document.getElementById('trainingOverviewSort').value;
      const teams=result.teams.filter(team=>team.name.toLowerCase().includes(search)).sort((a,b)=>{
        const difference=sort==='overdue'?b.overdue-a.overdue:sort==='completion'?(a.assigned?a.completed/a.assigned:Infinity)-(b.assigned?b.completed/b.assigned:Infinity):0;
        return difference||a.name.localeCompare(b.name);
      });
      const showRegion=new Set(result.teams.map(team=>team.regionId)).size>1;
      trainingOverviewRows.closest('table').querySelector('thead th:nth-child(2)').hidden=!showRegion;
      document.getElementById('trainingOverviewRegionContext').textContent=!showRegion&&result.teams.length?(regions.get(result.teams[0].regionId)||'Unassigned region'):'';
      for (const team of teams) {
        const row = trainingOverviewRows.insertRow();
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'training-history-title';
        button.textContent = team.name;
        button.addEventListener('click', () => {
          trainingTeamId = team.id;
          resetPracticeForm();
          coachResultsOptionsTeamId = '';
          coachResultsAppliedFilters={};
          selectTrainingSection('overview');
          document.querySelector('[data-training-section="overview"]')?.focus();
        });
        row.className='training-clickable-row';
        row.addEventListener('click',event=>{if(!event.target.closest('button'))button.click();});
        row.insertCell().append(button);
        const regionCell=row.insertCell();regionCell.textContent=regions.get(team.regionId)||'Unassigned';regionCell.hidden=!showRegion;
        row.insertCell().textContent=team.activeAssignments;
        row.insertCell().textContent=team.assigned?`${team.completed} of ${team.assigned} complete`:'No assigned practice';
        const overdue=row.insertCell();overdue.textContent=team.overdue;if(team.overdue)overdue.className='training-overdue';
        row.insertCell().innerHTML='<span class="training-row-chevron" aria-hidden="true">›</span>';
      }
      trainingOverviewStatus.textContent = teams.length ? `${teams.length} of ${result.teams.length} teams` : 'No teams match this view.';
    } catch (error) {
      if (request === trainingOverviewRequest && userId === window.__DIQ_AUTH_USER__?.id) {
        trainingOverviewStatus.textContent = error.message || 'Unable to load team progress.';
      }
    }
  }
  document.getElementById('trainingOverviewRefresh')?.addEventListener('click',()=>void loadTrainingOverview());
  document.getElementById('trainingOverviewSearch')?.addEventListener('input',()=>void loadTrainingOverview());
  document.getElementById('trainingOverviewSort')?.addEventListener('change',()=>void loadTrainingOverview());
  trainingOverviewRegion?.addEventListener('change', () => void loadTrainingOverview());

  let trainingSection = 'overview';
  let trainingDays = 14;
  const trainingPlayerFilters={search:'',view:'all',sort:'name'};
  let trainingDashboardData = null;
  let trainingDashboardRequest = 0;
  let trainingRestoring = false;
  const trainingSections = {overview:'Overview',players:'Players',practices:'Practices',attempts:'Attempt history',scope:'All teams'};

  function syncTrainingLocation(){
    if(trainingRestoring || !document.body.classList.contains('training-redesign-open')) return;
    const params = new URLSearchParams({section:trainingSection,team:staffTeamId(),days:String(trainingDays)});
    if(trainingSection === 'practices') {
      params.set('view',coachPracticeViewFilter);
      if(practiceSearch?.value) params.set('search',practiceSearch.value);
      if(practiceSort?.value) params.set('sort',practiceSort.value);
    }
    if(trainingSection === 'attempts'){params.set('review',coachReviewView);if(trainingReviewFromPlayers)params.set('from','players');}
    if(trainingSection === 'attempts') for(const [key,value] of Object.entries(coachResultsAppliedFilters)) {
      if(value) params.set(key,String(value));
    }
    window._diqTrainingLocationChanged?.(params.toString());
  }

  function ensureTrainingShell(){
    const workspace = document.getElementById('appWorkspace');
    if(!document.getElementById('trainingSidebar')) {
      const sidebar = document.createElement('aside');
      sidebar.id = 'trainingSidebar'; sidebar.className = 'dd-workspace-sidebar';
      sidebar.setAttribute('aria-label','Training sections');
      const icons = {overview:'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',players:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3a4 4 0 0 1 0 8M22 21v-2a4 4 0 0 0-3-3.87',practices:'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Z',attempts:'M16 2v4 M8 2v4 M3 10h18 M21 12V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7 M23 18a5 5 0 1 1-10 0 5 5 0 0 1 10 0 M18 15v3l2 1',scope:'M17 21a5 5 0 00-10 0 M22 10.5a3.5 3.5 0 00-5.507-2.868 M7.507 7.632A3.5 3.5 0 002 10.5'};
      sidebar.innerHTML = `<div class="dd-workspace-context"><h2>Training</h2></div><div id="trainingSidebarContext"></div><button type="button" class="dd-section-toggle" aria-expanded="false" aria-controls="trainingSectionNavigation">Sections <span aria-hidden="true">⌄</span></button><nav class="dd-workspace-nav" id="trainingSectionNavigation" aria-label="Training navigation">${Object.entries(trainingSections).map(([key,label])=>`<button type="button" data-training-section="${key}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="${icons[key]}"${key==='scope'?' stroke-linecap="round" stroke-linejoin="round"':''}/>${key==='players'?'<circle cx="9" cy="7" r="4"/>':key==='scope'?'<circle cx="12" cy="13" r="3"/><circle cx="18.5" cy="4.5" r="2.5"/><circle cx="5.5" cy="4.5" r="2.5"/>':''}</svg><span>${label}</span></button>`).join('')}</nav>`;
      workspace.prepend(sidebar);
      for(const [id,label] of [['trainingDashboard','Team overview'],['trainingPlayers','Players']]) {
        const panel = document.createElement('section'); panel.id=id;panel.className='training-page hidden';panel.setAttribute('aria-label',label);workspace.append(panel);
      }
      sidebar.addEventListener('click',event=>{
        const toggle=event.target.closest('.dd-section-toggle');
        if(toggle){const open=toggle.getAttribute('aria-expanded')!=='true';toggle.setAttribute('aria-expanded',String(open));sidebar.classList.toggle('is-expanded',open);return;}
        const button=event.target.closest('[data-training-section]');
        if(button){if(button.dataset.trainingSection==='attempts'){trainingReviewFromPlayers=false;coachResultsAppliedFilters={};}selectTrainingSection(button.dataset.trainingSection);}
      });
      workspace.addEventListener('click',event=>{
        if(event.target.closest('#practiceLifecycleTabs button,#practiceApplyFilters'))syncTrainingLocation();
        const button=event.target.closest('[data-training-action]');if(!button)return;
        const action=button.dataset.trainingAction;
        if(action==='new') {selectTrainingSection('practices');document.getElementById('practiceNewAssignment')?.click();}
        if(action==='practices')selectTrainingSection('practices');
        if(action==='attempts')selectTrainingSection('attempts');
        if(action==='players')selectTrainingSection('players');
        if(action==='refresh')void loadTrainingDashboard();
        if(action==='attempt') {const attempt=trainingDashboardData?.recentAttempts?.[Number(button.dataset.index)];if(attempt)window._diqOpenCoachReview?.(attempt,document.getElementById('fieldImg').src,BASES_NATIVE);}
        if(action==='player'||action==='situation') {
          trainingReviewFromPlayers=action==='player';
          coachResultsAppliedFilters=action==='player'?{playerId:button.dataset.id}:{situationKey:button.dataset.id};
          Object.entries(coachFilterControls()).forEach(([key,control])=>{if(!control)return;if(control.multiple)Array.from(control.options).forEach(option=>option.selected=option.value===coachResultsAppliedFilters[key]);else control.value=coachResultsAppliedFilters[key]||'';});
          renderCoachPlayerChoices();renderCoachActiveFilters();selectTrainingSection('attempts');
          if(action==='player'){setCoachReviewView('overview');}
        }
        if(action==='progress') {
          const assignment=trainingDashboardData?.activePractices?.find(item=>item.id===button.dataset.id);
          selectTrainingSection('practices');
          if(assignment)showPracticeProgress(assignment);
        }
      });
      workspace.addEventListener('change',event=>{
        if(['practiceSort','practiceHistoryStatus'].includes(event.target.id))syncTrainingLocation();
        if(['trainingPlayersDateRange','trainingDateRange'].includes(event.target.id)){trainingDays=Number(event.target.value);syncTrainingLocation();void loadTrainingDashboard();}
      });
      workspace.addEventListener('input',event=>{if(event.target.id==='trainingPlayerSearch'){trainingPlayerFilters.search=event.target.value;renderTrainingPlayers(trainingDashboardData);}});
      workspace.addEventListener('change',event=>{if(event.target.id==='trainingPlayerView'||event.target.id==='trainingPlayerSort'){trainingPlayerFilters[event.target.id==='trainingPlayerView'?'view':'sort']=event.target.value;renderTrainingPlayers(trainingDashboardData);}});
    }
    const label=document.getElementById('trainingTeamField');
    if(label){
      document.getElementById('trainingSidebarContext').append(label);
      if(label.firstChild?.nodeType===Node.TEXT_NODE)label.firstChild.textContent='Team';
      const select=label.querySelector('select');
      const singleTeam=select.options.length<=1;
      select.setAttribute('aria-label','Team');select.disabled=singleTeam;
      label.hidden=true;
      let teamName=document.getElementById('trainingSingleTeamName');
      if(!teamName){teamName=document.createElement('p');teamName.id='trainingSingleTeamName';teamName.className='training-team-name';document.getElementById('trainingSidebarContext').append(teamName);}
      teamName.textContent=singleTeam?(select.selectedOptions[0]?.textContent||''):'';
      teamName.hidden=!singleTeam&&trainingSection!=='scope';
      if(trainingSection==='scope')teamName.textContent='All accessible teams';
    }
    renderTrainingTeamSwitcher();
    document.querySelector('[data-training-section="scope"]').hidden=!hasTrainingOverview(window.__DIQ_AUTH_USER__);
    document.querySelector('[data-training-section="practices"]').hidden=trainingReadOnly;
  }

  function applyTrainingLayout(){
    if(!document.querySelector('#coachCard:not(.hidden)'))return;
    document.body.classList.add('training-redesign-open');
    ensureTrainingShell();
    const sidebar=document.getElementById('trainingSidebar');
    sidebar.querySelectorAll('[data-training-section]').forEach(button=>{
      if(button.dataset.trainingSection===trainingSection)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
    });
    document.getElementById('trainingDashboard').classList.toggle('hidden',trainingSection!=='overview');
    document.getElementById('trainingPlayers').classList.toggle('hidden',trainingSection!=='players');
    coachResultsWorkspace.classList.toggle('hidden',trainingSection!=='attempts');
    if(trainingSection==='attempts')setCoachReviewView(trainingRestoring?coachReviewView:'overview');
    document.getElementById('coachResultsTitle').textContent='Attempt history';
    const historyHeader = coachResultsWorkspace.querySelector('.coach-results-header');
    let historyActions = document.getElementById('trainingHistoryHeadingActions');
    if(!historyActions){
      historyActions = document.createElement('div');
      historyActions.id = 'trainingHistoryHeadingActions';
      historyActions.className = 'training-header-actions';
      historyHeader.append(historyActions);
      historyActions.append(document.getElementById('coachResultsRefreshBtn'));
    }
    let historyNew = historyActions.querySelector('[data-training-action="new"]');
    if(!historyNew && !trainingReadOnly){historyActions.insertAdjacentHTML('afterbegin',trainingPrimary());historyNew=historyActions.querySelector('[data-training-action="new"]');}
    if(historyNew)historyNew.hidden=trainingReadOnly;

    const showField=document.getElementById('coachAttemptView')?.closest('label');
    if(showField)coachResultsWorkspace.querySelector('.coach-results-filter').insertBefore(showField,document.getElementById('coachMoreFilters'));

    let backToPlayers=document.getElementById('trainingBackToPlayers');
    if(!backToPlayers){backToPlayers=document.createElement('button');backToPlayers.id='trainingBackToPlayers';backToPlayers.type='button';backToPlayers.className='training-navigation-link';backToPlayers.dataset.trainingAction='players';backToPlayers.textContent='← Back to Players';coachResultsWorkspace.prepend(backToPlayers);}
    backToPlayers.hidden=!trainingReviewFromPlayers;

    renderCoachActiveFilters();
    syncTrainingLocation();
  }

  function selectTrainingSection(section){
    if(!Object.hasOwn(trainingSections,section))return;
    if(section==='scope'&&!hasTrainingOverview(window.__DIQ_AUTH_USER__))section='overview';
    trainingSection=section;
    setCoachWorkspaceMode(section==='practices'?'assignments':section==='scope'?'overview':'reviews');
    if(trainingSection==='overview'||trainingSection==='players')void loadTrainingDashboard();
  }

  function trainingPrimary(){return trainingReadOnly?'': '<button class="dd-button" data-variant="primary" type="button" data-training-action="new">+ New practice</button>';}
  function trainingHeaderActions(){
    return `<div class="training-header-actions">${trainingPrimary()}<button class="dd-button training-refresh-button" type="button" data-training-action="refresh" aria-label="Refresh ${trainingSection==='players'?'players':'activity'}" title="Refresh current page"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8 M3 3v5h5 M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16 M16 16h5v5" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>`;
  }
  function trainingDate(value){return value ? new Date(value).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}) : 'No activity in this period';}
  function trainingLink(action,id,label,navigation=false){
    if(trainingReadOnly&&['progress','practices'].includes(action))return '';
    return `<button class="${navigation?'training-navigation-link':'dd-button training-row-action'}" type="button" data-training-action="${action}" data-id="${escapeHtml(id)}">${escapeHtml(label)}${navigation?' <span aria-hidden="true">→</span>':''}</button>`;
  }
  function renderTrainingDashboard(data){
    const players=data.players||[], active=(data.activePractices||[]).slice(0,3);
    const focus=(data.coachingFocus||[]).slice(0,3);
    const rows=focus.map((item,index)=>`<li class="training-priority training-clickable-row" data-training-action="situation" data-id="${escapeHtml(item.situationKey)}"><span class="training-priority-rank" aria-label="Priority ${index+1}">${index+1}</span><div class="training-priority-copy"><button class="training-row-title" type="button">${escapeHtml(coachSituationName(item))}</button><p>${Number(item.failedPlayers)} ${Number(item.failedPlayers)===1?'player':'players'} may need help <span aria-hidden="true">·</span> ${Number(item.failed)} failed attempts</p></div><span class="training-row-chevron" aria-hidden="true">›</span></li>`).join('');
    const recent=(data.recentAttempts||[]).slice(0,3).map((attempt,index)=>{
      const outcome=attempt.outcome;
      const label=outcome==='passed'?'Passed':outcome==='failed'?'Failed':outcome==='abandoned'?'Not finished':'In progress';
      const tone=outcome==='passed'?'success':outcome==='failed'?'error':outcome==='abandoned'?'neutral':'info';
      return `<tr class="training-clickable-row" data-training-action="attempt" data-index="${index}"><th scope="row">#${escapeHtml(attempt.playerNumber||'—')} ${escapeHtml(attempt.playerName||'Player')}</th><td><button class="training-row-title" type="button" aria-label="${escapeHtml(`Review ${attempt.playerName||'Player'}: ${coachSituationName(attempt)}`)}">${escapeHtml(coachSituationName(attempt))}</button></td><td><span class="training-result" data-tone="${tone}"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">${outcome==='passed'?'<path d="m4 10 4 4 8-8"/>':outcome==='failed'?'<path d="m5 5 10 10M15 5 5 15"/>':outcome==='abandoned'?'<circle cx="10" cy="10" r="6.5"/>':'<circle cx="10" cy="10" r="6.5"/><path d="M10 6v4l3 2"/>'}</svg>${label}</span></td><td class="training-date-cell">${escapeHtml(trainingDate(attempt.completedAt||attempt.startedAt||attempt.createdAt))}</td><td class="training-chevron-cell"><span class="training-row-chevron" aria-hidden="true">›</span></td></tr>`;
    }).join('');
    document.getElementById('trainingDashboard').innerHTML=`
      <div class="training-page-heading"><div><h2>Team overview</h2><p>Spot coaching priorities and track assigned practice.</p></div>${trainingHeaderActions()}</div>
      <div class="training-date-toolbar"><label class="dd-field">Activity period<select class="dd-control" id="trainingDateRange">${[7,14,30].map(days=>`<option value="${days}" ${days===trainingDays?'selected':''}>Last ${days} days</option>`).join('')}</select></label><div class="training-refresh-group"><span role="status">Updated ${escapeHtml(trainingDate(data.updatedAt))}</span></div></div>
      <div class="training-summary" aria-label="Team summary"><span><strong>${players.filter(player=>Number(player.attempts)>0).length} of ${players.length}</strong> players active in this period</span><span><strong>${Number(data.activePracticeCount)}</strong> active practices now</span><span><strong>${players.filter(player=>Number(player.overdue)>0).length}</strong> players with overdue work now</span></div>
      <div class="training-overview-grid"><section class="dd-task-card training-summary-panel training-coaching-focus"><div class="training-section-heading"><div><h3>Coaching focus</h3><p>Identify situations where players may need help.</p></div>${trainingLink('attempts','','View all',true)}</div><ol class="training-priority-list">${rows||'<li class="training-summary-empty">No repeated failed attempts in this period.</li>'}</ol></section>
      <section class="dd-task-card training-summary-panel training-practice-progress"><div class="training-section-heading"><div><h3>Practice progress</h3><p>Track completion and upcoming deadlines.</p></div>${trainingLink('practices','',`View all (${Number(data.activePracticeCount)})`,true)}</div><ul class="training-summary-list">${active.map(assignment=>{
        const total=Math.max(0,Number(assignment.recipientCount)||0);
        const completed=Math.min(total,Math.max(0,Number(assignment.completedRecipientCount)||0));
        const percent=total?Math.round(completed/total*100):0;
        return `<li class="training-completion-item training-ring-row ${trainingReadOnly?'':'training-clickable-row'}" ${trainingReadOnly?'':`data-training-action="progress" data-id="${escapeHtml(assignment.id)}"`}><svg class="training-progress-ring" viewBox="0 0 40 40" role="progressbar" aria-label="${escapeHtml(assignment.title)} completion" aria-valuemin="0" aria-valuemax="${total||1}" aria-valuenow="${completed}" aria-valuetext="${completed} of ${total} complete"><circle class="training-ring-track" cx="20" cy="20" r="16"/><circle class="training-ring-value" cx="20" cy="20" r="16" pathLength="100" stroke-dasharray="${percent} 100" transform="rotate(-90 20 20)"/></svg><div class="training-ring-copy">${trainingReadOnly?`<strong>${escapeHtml(assignment.title)}</strong>`:`<button class="training-row-title" type="button">${escapeHtml(assignment.title)}</button>`}<span>${completed} of ${total} complete</span></div>${practiceDeadlineBadge(assignment,total>0&&completed>=total)}${trainingReadOnly?'':'<span class="training-row-chevron" aria-hidden="true">›</span>'}</li>`;
      }).join('')||'<li class="training-summary-empty">No active practices for this team.</li>'}</ul></section></div>
      <section class="dd-task-card training-recent"><div class="training-section-heading"><div><h3>Recent activity</h3><p>Review the latest player attempts.</p></div>${trainingLink('attempts','','View all',true)}</div><div class="training-table-wrap"><table class="training-table"><caption class="training-sr-only">Recent player attempts</caption><thead><tr><th scope="col">Player</th><th scope="col">Situation</th><th scope="col">Result</th><th scope="col" class="training-date-cell">When</th><th scope="col" class="training-chevron-cell"><span class="training-sr-only">Open review</span></th></tr></thead><tbody>${recent||'<tr><td colspan="5">No recorded activity in this period.</td></tr>'}</tbody></table></div></section>`;
  }

  function renderTrainingPlayers(data){
    if(!data)return;
    const panel=document.getElementById('trainingPlayers');
    if(!panel.querySelector('#trainingPlayerSearch')){
      panel.innerHTML=`<div class="training-page-heading"><div><h2>Players</h2><p>Review practice completion and player performance.</p></div>${trainingHeaderActions()}</div><div class="training-players-toolbar"><label class="dd-field">Search players<input class="dd-control" id="trainingPlayerSearch" type="search" placeholder="Name or number"></label><label class="dd-field">Activity period<select class="dd-control" id="trainingPlayersDateRange">${[7,14,30].map(days=>`<option value="${days}" ${days===trainingDays?'selected':''}>Last ${days} days</option>`).join('')}</select></label><label class="dd-field">Show<select class="dd-control" id="trainingPlayerView"><option value="all">All players</option><option value="overdue">Overdue</option><option value="inactive">No recent activity</option></select></label><label class="dd-field">Sort by<select class="dd-control" id="trainingPlayerSort"><option value="name">Name</option><option value="completion">Completion · lowest first</option><option value="accuracy">Accuracy · lowest first</option><option value="activity">Last activity · newest first</option></select></label></div><p class="training-player-count" role="status"></p><div class="training-table-wrap"><table class="training-table training-players-table"><caption class="training-sr-only">Current player training summary</caption><thead><tr><th scope="col">Player</th><th scope="col">Assigned practice</th><th scope="col" class="training-number-cell">Positioning accuracy</th><th scope="col" class="training-date-cell">Last activity</th><th scope="col" class="training-chevron-cell"><span class="training-sr-only">Open player summary</span></th></tr></thead><tbody></tbody></table></div><p class="training-metric-note">Accuracy is the average recorded positioning score across completed attempts in the selected period. Assigned practice reflects current work.</p>`;
      panel.querySelector('#trainingPlayerSearch').value=trainingPlayerFilters.search;
      panel.querySelector('#trainingPlayerView').value=trainingPlayerFilters.view;
      panel.querySelector('#trainingPlayerSort').value=trainingPlayerFilters.sort;
    }
    const ratio=player=>Number(player.completed)/(Number(player.completed)+Number(player.pending)||1);
    const filtered=(data.players||[]).filter(player=>`${player.name} ${player.number}`.toLowerCase().includes(trainingPlayerFilters.search.trim().toLowerCase())&&(trainingPlayerFilters.view!=='overdue'||Number(player.overdue)>0)&&(trainingPlayerFilters.view!=='inactive'||!Number(player.attempts)));
    filtered.sort((a,b)=>{
      let order=0;
      if(trainingPlayerFilters.sort==='completion')order=ratio(a)-ratio(b);
      else if(trainingPlayerFilters.sort==='accuracy')order=(a.positioningAccuracy??Infinity)-(b.positioningAccuracy??Infinity);
      else if(trainingPlayerFilters.sort==='activity')order=(Date.parse(b.lastActivity)||0)-(Date.parse(a.lastActivity)||0);
      return (Number.isNaN(order)?0:order)||a.name.localeCompare(b.name,undefined,{numeric:true});
    });
    panel.querySelector('.training-player-count').textContent=`${filtered.length} of ${(data.players||[]).length} players`;
    panel.querySelector('tbody').innerHTML=filtered.map(player=>{
      const completed=Number(player.completed)||0,total=completed+(Number(player.pending)||0),percent=total?completed/total*100:0;
      return `<tr class="training-clickable-row" data-training-action="player" data-id="${escapeHtml(player.id)}"><th scope="row"><button class="training-row-title" type="button" aria-label="${escapeHtml(`Review #${player.number||'—'} ${player.name}`)}">#${escapeHtml(player.number||'—')} ${escapeHtml(player.name)}</button></th><td><div class="training-player-completion"><div><span class="training-player-assignment-count" data-assigned="${total>0}">${total?`${completed} of ${total} complete`:'No assigned practice'}</span>${Number(player.overdue)?`<small class="training-overdue">${Number(player.overdue)} overdue</small>`:''}</div></div></td><td class="training-number-cell">${player.positioningAccuracy==null?'—':`${Math.round(Number(player.positioningAccuracy))}%`}<small>${player.positioningAccuracy==null?'No completed attempts':`${Number(player.completedPlays)} completed attempts`}</small></td><td class="training-date-cell">${player.lastActivity?escapeHtml(trainingDate(player.lastActivity)):'No recent activity'}</td><td class="training-chevron-cell"><span class="training-row-chevron" aria-hidden="true">›</span></td></tr>`;
    }).join('')||'<tr><td colspan="5">No players match these filters.</td></tr>';
  }

  async function loadTrainingDashboard(){
    const request=++trainingDashboardRequest,team=staffTeamId(),userId=window.__DIQ_AUTH_USER__?.id;
    const panel=document.getElementById(trainingSection==='players'?'trainingPlayers':'trainingDashboard');
    if(!panel)return;
    panel.innerHTML='<p role="status">Loading team activity…</p>';
    try {
      const data=await diqApiRequest(`training/${encodeURIComponent(team)}/dashboard?days=${trainingDays}`,{cache:'no-store'});
      if(request!==trainingDashboardRequest||team!==staffTeamId()||userId!==window.__DIQ_AUTH_USER__?.id)return;
      trainingDashboardData=data;
      document.getElementById('trainingPlayers').replaceChildren();
      renderTrainingDashboard(data);renderTrainingPlayers(data);
    }catch(error){if(request===trainingDashboardRequest)panel.innerHTML=`<div class="dd-task-card"><p role="alert">${escapeHtml(error.message||'Unable to load team activity.')}</p><button class="dd-button" type="button" data-training-action="refresh">Retry</button></div>`;}
  }

  window._diqRestoreTrainingLocation = (entry = window.location.href) => {
    const url=new URL(entry);
    const requestedTeam=url.searchParams.get('team');
    if(requestedTeam&&trainingScopeTeams.some(team=>team.id===requestedTeam))trainingTeamId=requestedTeam;
    const section=url.searchParams.get('section');
    trainingReviewFromPlayers=url.searchParams.get('from')==='players';
    coachReviewView=url.searchParams.get('review')==='attempts'?'attempts':'overview';
    const view=url.searchParams.get('view');
    coachPracticeViewFilter=['active','draft','completed','closed','archived'].includes(view)?view:'active';
    trainingDays=[7,14,30].includes(Number(url.searchParams.get('days')))?Number(url.searchParams.get('days')):14;
    if(practiceSearch)practiceSearch.value=url.searchParams.get('search')||'';
    if(practiceSort)practiceSort.value=['newest','oldest','due','title'].includes(url.searchParams.get('sort'))?url.searchParams.get('sort'):'due';
    coachResultsAppliedFilters={};
    for(const key of Object.keys(coachFilterControls()))if(url.searchParams.get(key))coachResultsAppliedFilters[key]=url.searchParams.get(key);
    trainingRestoring=true;
    try{selectTrainingSection(Object.hasOwn(trainingSections,section)?section:hasTrainingOverview(window.__DIQ_AUTH_USER__)?'scope':'overview');}
    finally{trainingRestoring=false;}
  };

  function setCoachWorkspaceMode(mode){
    if (!trainingRestoring) {
      if(mode==='assignments')trainingSection='practices';
      else if(mode==='overview')trainingSection='scope';
      else if(mode==='reviews' && !['overview','players','attempts'].includes(trainingSection))trainingSection='attempts';
    }
    refreshTrainingTeamSelector();
    const teamId = staffTeamId();
    const user = window.__DIQ_AUTH_USER__;
    const team = trainingScopeTeams.find(item => item.id === teamId) || { id: teamId };
    trainingReadOnly = !canWriteTraining(user, team);
    document.querySelector('[data-coach-tab="assignments"]')?.classList.toggle('hidden', trainingReadOnly);
    if (trainingReadOnly && mode === 'assignments') {mode = 'reviews';trainingSection='overview';}
    if (mode === 'assignments') void loadTrainingCatalog(teamId).catch(error => reportDatabaseWriteError('Unable to load the Team Situation Library.', error));
    const overviewActive = mode === 'overview' && hasTrainingOverview(user);
    document.querySelector('[data-coach-tab="overview"]')?.classList.toggle('hidden', !hasTrainingOverview(user));
    document.querySelector('[data-coach-view="overview"]')?.classList.toggle('hidden', !overviewActive);
    const reviewsActive = mode === 'reviews';
    const assignmentsActive = mode === 'assignments';
    const proposalsActive = mode === 'proposals';
    const playbookActive = mode === 'playbook';
    document.body.classList.toggle('coach-team-playbook-open',playbookActive);
    if(!proposalsActive)document.body.classList.remove('situation-library-open','situation-editing-open');
    document.getElementById('coachTeamPlaybook')?.classList.toggle('hidden',!playbookActive);
    document.querySelectorAll('[data-coach-tab]').forEach(button=>{
      const active = button.getAttribute('data-coach-tab') === mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    });
    document.querySelector('[data-coach-view="reviews"]')?.classList.toggle('hidden', !reviewsActive);
    document.querySelector('[data-coach-view="assignments"]')?.classList.toggle('hidden', !assignmentsActive);
    document.getElementById('coachSituationEditorMount')?.classList.toggle('hidden', !proposalsActive);
    document.querySelector('.field-card')?.classList.toggle('hidden', overviewActive || reviewsActive || assignmentsActive || playbookActive);
    coachResultsWorkspace?.classList.toggle('hidden', !reviewsActive);
    practiceWorkspace?.classList.toggle('hidden', !assignmentsActive);
    if(overviewActive){
      void loadTrainingOverview();
    }else if(reviewsActive){
      coachResultsPage = 1;
      void loadCoachDatabaseReport();
    }else if(playbookActive){
      window._diqOpenCoachTeamPlaybook?.();
    }else if(assignmentsActive){
      openPracticeWorkspace('coach');
    }else{
      window._diqSituationEditorOpened?.('coach');
      window.dispatchEvent(new Event('resize'));
    }
    applyTrainingLayout();
  }
  window._diqSetCoachWorkspaceMode = setCoachWorkspaceMode;
  window._diqOpenTrainingFromHeader = async (isCurrent = () => true) => {
    const user = window.__DIQ_AUTH_USER__;
    if (user?.mustChangePassword || !['coach','admin'].includes(user?.role)) return;
    try {
      staffTeamId();
      const result = await diqApiRequest('training/scopes', { cache: 'no-store' });
      if (!isCurrent() || window.__DIQ_AUTH_USER__?.id !== user.id) return;
      trainingScopeHierarchy = result.workspaces;
      trainingScopeTeams = result.workspaces.filter(scope => scope.type === 'team');
      if (!trainingScopeTeams.length && !hasTrainingOverview(user)) {
        if (typeof toast === 'function') toast('No teams are available in your training scope.');
        return;
      }
      // Read the destination after the shell updates history, before legacy mode setup writes its default section.
      const requestedLocation = window.location.href;
      document.querySelector('#coachCard .tools-panel-header strong').textContent = 'Training';
      setCoachMode(true, { role:'coach' });
      trainingOverviewRegion.value = '';
      window._diqRestoreTrainingLocation(requestedLocation);
    } catch (error) {
      reportDatabaseWriteError('Unable to open Training.', error);
    }
  };


  document.querySelectorAll('[data-coach-tab]').forEach(button=>{
    button.addEventListener('click', ()=>setCoachWorkspaceMode(button.getAttribute('data-coach-tab')));
  });
  coachResultsPlayerSelect?.addEventListener('change', ()=>{
    applyCoachResultsFilters();
  });
  document.getElementById('coachResultsRefreshBtn')?.addEventListener('click', ()=>void loadCoachDatabaseReport());
  document.getElementById('coachResultsApplyBtn')?.addEventListener('click', ()=>{closeCoachPlayerPicker();const panel=document.getElementById('coachExtraFiltersPanel');if(panel)panel.hidden=true;document.getElementById('coachMoreFilters')?.setAttribute('aria-expanded','false');applyCoachResultsFilters();});
  document.getElementById('coachAttemptView')?.addEventListener('change', applyCoachResultsFilters);
  document.getElementById('coachDatePreset')?.addEventListener('change', event=>{
    const value = event.target.value;
    document.getElementById('coachCustomDates').hidden = value !== 'custom';
    if(value === 'custom') return;
    const date = new Date();
    const localDate = value=>`${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`;
    coachResultsDateTo.value = value ? localDate(date) : '';
    if(value) date.setDate(date.getDate() - Number(value) + 1);
    coachResultsDateFrom.value = value ? localDate(date) : '';
    applyCoachResultsFilters();
  });
  coachDevelopmentContent?.addEventListener('click', event=>{
    const row=event.target.closest('.training-focus-history-row');if(row&&!event.target.closest('button')){row.querySelector('button').click();return;}
    const button = event.target.closest('[data-attention-key]');
    if(!button?.dataset.attentionKey) return;
    coachResultsSituationSelect.value = button.dataset.attentionKey;
    document.getElementById('coachAttemptView').value = 'all';
    setCoachReviewView('attempts');
    applyCoachResultsFilters();
    document.getElementById('coachAttemptsTitle')?.scrollIntoView({block:'start',behavior:'smooth'});
  });

  document.getElementById('coachResultsClearBtn')?.addEventListener('click', clearCoachResultsFilters);
  document.getElementById('coachMoreFilters')?.addEventListener('click', event => {
    const button = event.currentTarget;
    const panel = document.getElementById('coachExtraFiltersPanel');
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', String(!panel.hidden));
  });
  document.getElementById('coachResultsExportBtn')?.addEventListener('click', ()=>void exportCoachDatabaseReport());

  const coachCollapseAllBtn = document.getElementById("coachCollapseAllBtn");
  const coachExpandAllBtn = document.getElementById("coachExpandAllBtn");

  const coachRosterSelect = document.getElementById("coachRosterSelect");
  const coachPlayerName = document.getElementById("coachPlayerName");
  const coachPlayerNumber = document.getElementById("coachPlayerNumber");
  const coachPlayerPass = document.getElementById("coachPlayerPass");
  const coachGenPassBtn = document.getElementById("coachGenPassBtn");
  const coachPlayerIdPreview = document.getElementById("coachPlayerIdPreview");
  const coachPlayerAddBtn = document.getElementById("coachPlayerAddBtn");
  const coachPlayerUpdateBtn = document.getElementById("coachPlayerUpdateBtn");
  const coachPlayerRemoveBtn = document.getElementById("coachPlayerRemoveBtn");


  const teamsCsvFile = document.getElementById("teamsCsvFile");
  const teamsCsvUploadBtn = document.getElementById("teamsCsvUploadBtn");

  const teamsCsvExportBtn = document.getElementById("teamsCsvExportBtn");
function setRosterControlsEnabled(enabled){
    if(coachRosterSelect) coachRosterSelect.disabled = !enabled;
    if(coachPlayerName) coachPlayerName.disabled = !enabled;
    if(coachPlayerNumber) coachPlayerNumber.disabled = !enabled;
    if(coachPlayerPass) coachPlayerPass.disabled = !enabled;
    if(coachGenPassBtn) coachGenPassBtn.disabled = !enabled;
    if(coachPlayerAddBtn) coachPlayerAddBtn.disabled = !enabled;
    if(coachPlayerUpdateBtn) coachPlayerUpdateBtn.disabled = !enabled;
    if(coachPlayerRemoveBtn) coachPlayerRemoveBtn.disabled = !enabled;
  }

  function refreshCoachTeamSelect(){
    if(!coachTeamSelect) return;
    const prev = coachTeamSelect.value;
    coachTeamSelect.innerHTML = "";
    const opt0 = document.createElement("option");
    opt0.value = "";
    opt0.textContent = "— Select team —";
    coachTeamSelect.appendChild(opt0);

    (TEAMS.teams || []).forEach(t=>{
      const o = document.createElement("option");
      o.value = t.id;
      o.textContent = t.displayName || t.name || t.id;
      coachTeamSelect.appendChild(o);
    });

    if(prev && findTeam(prev)) coachTeamSelect.value = prev;
  }

  function refreshCoachRosterSelect(){
    if(!coachRosterSelect) return;

    const teamId = coachTeamSelect ? coachTeamSelect.value : "";
    const t = teamId ? findTeam(teamId) : null;

    coachRosterSelect.innerHTML = "";
    const opt0 = document.createElement("option");
    opt0.value = "";
    opt0.textContent = "— Select player —";
    coachRosterSelect.appendChild(opt0);

    if(!t){
      setRosterControlsEnabled(false);
      if(coachPlayerIdPreview) coachPlayerIdPreview.textContent = "";
      return;
    }

    setRosterControlsEnabled(true);

    (t.roster || []).forEach(p=>{
      const o = document.createElement("option");
      const pid = (p && p.playerId) ? String(p.playerId) : slugifyLoose(`${(t && t.id) ? t.id : teamId}-${p && p.number ? p.number : ''}-${p && p.name ? p.name : ''}`);
      o.value = pid;
      o.textContent = `${p.number ? "#"+p.number+" " : ""}${p.name}`;
      coachRosterSelect.appendChild(o);
    });

    coachRosterSelect.value = "";
    if(coachPlayerName) coachPlayerName.value = "";
    if(coachPlayerNumber) coachPlayerNumber.value = "";
    if(coachPlayerPass) coachPlayerPass.value = "";
    if(coachPlayerIdPreview) coachPlayerIdPreview.textContent = "";
  }


  function setCoachTeamFieldsFromSelection(){
    if(!coachTeamSelect) return;

    const teamId = coachTeamSelect.value;
    const t = teamId ? findTeam(teamId) : null;

    if(coachTeamName) coachTeamName.value = t ? (t.name || "") : "";
    // Only refresh roster controls if those elements exist (coach tools may omit them)
    if(coachRosterSelect) refreshCoachRosterSelect();

    refreshPlayerTeamDropdown(); // keep player UI in sync
    refreshPlayerLoginUI();
  }

  function setCoachPlayerFieldsFromSelection(){
    if(!coachTeamSelect || !coachRosterSelect) return;

    const teamId = coachTeamSelect.value;
    const playerId = coachRosterSelect.value;
    const p = (teamId && playerId) ? findPlayer(teamId, playerId) : null;

    if(coachPlayerName) coachPlayerName.value = p ? (p.name || "") : "";
    if(coachPlayerNumber) coachPlayerNumber.value = p ? (p.number || "") : "";
    if(coachPlayerPass) coachPlayerPass.value = p ? (p.password || "") : "";

    if(coachPlayerIdPreview) coachPlayerIdPreview.textContent = p ? `Player ID: ${p.playerId}` : "";
  }

  function buildPlayerIdForTeam(teamName, playerName, playerNumber, baseId){
    // Deterministic, coach-friendly ID (no random prefix): <team>-<name>-<number>
    // baseId is kept only for backward compatibility in callers (results storage uses baseId separately).
    const teamSlug = slugifyLoose(teamName) || "team";
    const nameSlug = slugifyLoose(playerName) || "player";
    const num = String(playerNumber || "").trim().replace(/\s+/g,"");
    const numSafe = num ? num.replace(/[^0-9a-zA-Z-]/g,"") : "0";
    return `${teamSlug}-${nameSlug}-${numSafe}`;
  }

  function genSimplePassword(length=12){
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    const size = Math.max(8, Number(length) || 12);
    const values = new Uint32Array(size);
    crypto.getRandomValues(values);
    return Array.from(values, value=>chars[value % chars.length]).join('');
  }

  function randomId(len){
    const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    let out = "";
    for(let i=0;i<len;i++) out += chars[Math.floor(Math.random()*chars.length)];
    return out;
  }


  function upsertTeam(name){
    const teamName = String(name || "").trim();
    if(!teamName) return null;
    const id = slugifyLoose(teamName) || "team";

    let t = findTeam(id);
    if(!t){
      t = { id, name: teamName, revision:0, active:true, roster: [] };
      TEAMS.teams.push(t);
    }else{
      t.name = teamName;
    }
    TEAMS.teams = TEAMS.teams.sort((a,b)=> (a.name||"").localeCompare(b.name||""));
    saveTeamsToLocal(t.id);
    return t;
  }

  function removeTeam(teamId){
    const team = findTeam(teamId);
    if(team && Number(team.revision) > 0){
      diqApiRequest(`admin/teams/${encodeURIComponent(teamId)}`, {
        method:'DELETE',
        headers:{ 'If-Match':String(team.revision) }
      }).catch(error=>reportDatabaseWriteError('Team archive failed', error));
    }
    TEAMS.teams = (TEAMS.teams || []).filter(t => t.id !== teamId);
  }

  function upsertPlayer(teamId, playerName, playerNumber, password){
    const t = findTeam(teamId);
    if(!t) return null;

    const name = String(playerName||"").trim();
    const number = String(playerNumber??"").trim();
    const pass = String(password||"").trim();

    if(!name || !number || !pass) return null;

    // stable baseId per player
    let existing = (t.roster || []).find(p => slugifyLoose(p.name)===slugifyLoose(name) && String(p.number)===String(number));
    if(existing){
      existing.name = name;
      existing.number = number;
      existing.password = pass;
    }
    else{
      const baseId = randomId(8);
      const playerId = buildPlayerIdForTeam(t.name, name, number, baseId);
      existing = { name, number, password: pass, baseId, playerId, role:'player', revision:0, userRevision:0, active:true };
      t.roster.push(existing);
    }

    t.roster = (t.roster || []).sort((a,b)=> (a.number||"").localeCompare(b.number||"") || (a.name||"").localeCompare(b.name||""));
    saveTeamsToLocal(teamId, existing.playerId);
    return existing;
  }

  function removePlayer(teamId, playerId){
    const t = findTeam(teamId);
    if(!t) return;
    const member = (t.roster || []).find(p=>p.playerId === playerId);
    if(member && Number(member.revision) > 0){
      diqApiRequest(`admin/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(playerId)}`, {
        method:'DELETE',
        headers:{ 'If-Match':String(member.revision) }
      }).catch(error=>reportDatabaseWriteError('Player archive failed', error));
    }
    t.roster = (t.roster || []).filter(p => p.playerId !== playerId);
  }

  function downloadText(filename, text, mime='text/plain'){
    const blob = new Blob([String(text ?? '')], { type: mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  // Lightweight toast (non-blocking). Falls back to alert if DOM not ready.
  let _toastEl = null;
  let _toastTimer = null;
  function toast(msg, ms=1800){
    try{
      if(!_toastEl){
        _toastEl = document.createElement('div');
        _toastEl.id = 'diqToast';
        _toastEl.className = 'fixed left-1/2 top-4 -translate-x-1/2 z-[9999] px-4 py-2 rounded-xl border border-slate-200 bg-white shadow-lg text-sm font-semibold text-slate-800 hidden';
        document.body.appendChild(_toastEl);
      }
      _toastEl.textContent = String(msg ?? '');
      _toastEl.classList.remove('hidden');
      if(_toastTimer) clearTimeout(_toastTimer);
      _toastTimer = setTimeout(()=>{ try{ _toastEl.classList.add('hidden'); }catch(e){} }, Math.max(800, ms||0));
    }catch(e){
      // last resort
      try{ alert(String(msg ?? '')); }catch(_){}
    }
  }



  function copyTextToClipboard(text){
    return navigator.clipboard.writeText(text);
  }

  if(coachTeamSelect){
    coachTeamSelect.addEventListener("change", setCoachTeamFieldsFromSelection);
  }
  if(coachRosterSelect){
    coachRosterSelect.addEventListener("change", setCoachPlayerFieldsFromSelection);
  }

  if(coachTeamAddBtn){
    coachTeamAddBtn.addEventListener("click", ()=>{
      const t = upsertTeam(coachTeamName.value);
      refreshCoachTeamSelect();
      if(t) coachTeamSelect.value = t.id;
      setCoachTeamFieldsFromSelection();
    });
  }
  if(coachTeamUpdateBtn){
    coachTeamUpdateBtn.addEventListener("click", ()=>{
      const teamId = coachTeamSelect.value;
      if(!teamId) return alert("Select a team to update.");
      // allow rename by updating via current name (will slugify)
      // if slug changes, migrate roster
      const old = findTeam(teamId);
      if(!old) return;
      const newName = String(coachTeamName.value||"").trim();
      old.name = newName || old.name;

      TEAMS.teams = TEAMS.teams.sort((a,b)=> (a.name||"").localeCompare(b.name||""));
      saveTeamsToLocal(teamId);
      refreshCoachTeamSelect();
      coachTeamSelect.value = teamId;
      setCoachTeamFieldsFromSelection();
    });
  }
  if(coachTeamRemoveBtn){
    coachTeamRemoveBtn.addEventListener("click", ()=>{
      const teamId = coachTeamSelect.value;
      if(!teamId) return alert("Select a team to remove.");
      if(!confirm("Archive this team? Historical results will be preserved.")) return;
      removeTeam(teamId);
      refreshCoachTeamSelect();
      coachTeamSelect.value = "";
      setCoachTeamFieldsFromSelection();
    });
  }

  if(coachGenPassBtn){
    coachGenPassBtn.addEventListener("click", ()=>{
      coachPlayerPass.value = genSimplePassword();
      // update preview
      const t = findTeam(coachTeamSelect.value);
coachPlayerIdPreview.textContent = `Player ID preview: ${buildPlayerIdForTeam(t ? t.name : coachTeamName.value, coachPlayerName.value, coachPlayerNumber.value, baseId)}`;
    });
  }

  function refreshCoachPlayerIdPreview(){
    const teamId = coachTeamSelect.value;
    const t = teamId ? findTeam(teamId) : null;
    if(!t){
      coachPlayerIdPreview.textContent = "";
      return;
    }
const preview = buildPlayerIdForTeam(t.name, coachPlayerName.value, coachPlayerNumber.value, baseId);
    coachPlayerIdPreview.textContent = `Player ID preview: ${preview}`;
  }

  ["input","change"].forEach(ev=>{
    if(coachPlayerName) coachPlayerName.addEventListener(ev, refreshCoachPlayerIdPreview);
    if(coachPlayerNumber) coachPlayerNumber.addEventListener(ev, refreshCoachPlayerIdPreview);
    if(coachTeamName) coachTeamName.addEventListener(ev, ()=>{
      // if team name is being edited, preview updates, but actual ids rebuild on update
      refreshCoachPlayerIdPreview();
    });
  });

  if(coachPlayerAddBtn){
    coachPlayerAddBtn.addEventListener("click", ()=>{
      const teamId = coachTeamSelect.value;
      if(!teamId) return alert("Select a team first.");
      const pass = coachPlayerPass.value || genSimplePassword();
      coachPlayerPass.value = pass;
      const p = upsertPlayer(teamId, coachPlayerName.value, coachPlayerNumber.value, pass);
      if(!p) return alert("Enter player name, number, and password.");
      refreshCoachRosterSelect();
      coachRosterSelect.value = p.playerId;
      setCoachPlayerFieldsFromSelection();
      refreshPlayerTeamDropdown();
      refreshPlayerLoginUI();
    });
  }
  if(coachPlayerUpdateBtn){
    coachPlayerUpdateBtn.addEventListener("click", ()=>{
      const teamId = coachTeamSelect.value;
      const selectedPlayerId = coachRosterSelect.value;
      if(!teamId || !selectedPlayerId) return alert("Select a player to update.");
      const t = findTeam(teamId);
      const old = findPlayer(teamId, selectedPlayerId);
      if(!t || !old) return;

      // Update the record in-place (keep baseId)
      old.name = String(coachPlayerName.value||"").trim();
      old.number = String(coachPlayerNumber.value||"").trim();
      old.password = String(coachPlayerPass.value||"").trim();
      t.roster = (t.roster || []).sort((a,b)=> (a.number||"").localeCompare(b.number||"") || (a.name||"").localeCompare(b.name||""));
      saveTeamsToLocal(teamId, old.playerId);
      refreshCoachRosterSelect();
      coachRosterSelect.value = old.playerId;
      setCoachPlayerFieldsFromSelection();
      refreshPlayerTeamDropdown();
      refreshPlayerLoginUI();
    });
  }
  if(coachPlayerRemoveBtn){
    coachPlayerRemoveBtn.addEventListener("click", ()=>{
      const teamId = coachTeamSelect.value;
      const playerId = coachRosterSelect.value;
      if(!teamId || !playerId) return alert("Select a player to remove.");
      if(!confirm("Archive this player? Historical results will be preserved.")) return;
      removePlayer(teamId, playerId);
      refreshCoachRosterSelect();
      refreshPlayerTeamDropdown();
      refreshPlayerLoginUI();
    });
  }

  // Teams CSV upload (Excel-friendly)
  if(teamsCsvUploadBtn && teamsCsvFile){
    teamsCsvUploadBtn.addEventListener("click", ()=> teamsCsvFile.click());
    teamsCsvFile.addEventListener("change", ()=>{
      const f = teamsCsvFile.files && teamsCsvFile.files[0];
      if(!f) return;
      const name = String(f.name||'').toLowerCase();
      if(name.endsWith(".xlsx")){
        alert("Please export your Excel file as CSV first (File → Save As → CSV), then upload the CSV.");
        teamsCsvFile.value = "";
        return;
      }
      const reader = new FileReader();
      reader.onload = ()=>{
        try{
          const text = String(reader.result || "");
          const parsed = parseDelimited(text);
          const res = applyTeamsRosterRows(parsed.rows, parsed.headers);
          toast(`Roster import complete. Added/updated: ${res.players}. Removed players: ${res.removedPlayers||0}. Removed teams: ${res.removedTeams||0}.`);
        }catch(e){
          alert("Could not import CSV: " + (e && e.message ? e.message : e));
        }finally{
          teamsCsvFile.value = "";
        }
      };
      reader.onerror = ()=>{
        alert("Could not read file.");
        teamsCsvFile.value = "";
      };
      reader.readAsText(f);
    });
  }
  if(teamsCsvExportBtn){
    teamsCsvExportBtn.addEventListener("click", ()=>{
      downloadTeamsCsvExport();
    });
  }


  function refreshTeamsUIAll(){
    // Coach Teams UI may be intentionally minimal/absent; guard calls accordingly
    if(coachTeamSelect){
      refreshCoachTeamSelect();
      setCoachTeamFieldsFromSelection();
    }
    refreshPlayerTeamDropdown();
    refreshPlayerLoginUI();
  }

  // --- Player login UI wiring ---
  const playerBtn = document.getElementById("playerBtn");
  const playerModalOverlay = document.getElementById("playerModalOverlay");
  const playerModalCloseX = document.getElementById("playerModalCloseX");
  const playerTeamSelect = document.getElementById("playerTeamSelect");
  const playerNameSelect = document.getElementById("playerNameSelect");
  const playerPassInput = document.getElementById("playerPass");
  const playerLoginBtn = document.getElementById("playerLoginBtn");
  const playerIdLine = document.getElementById("playerIdLine");
  const playerIdText = document.getElementById("playerIdText");
  const authRoleTabs = Array.from(document.querySelectorAll('[data-auth-role]'));
  const authRoleViews = Array.from(document.querySelectorAll('[data-auth-view]'));
  const authPlayerView = document.getElementById('authPlayerView');
  const useLegacySignIn = new URLSearchParams(window.location.search).get('signin') === 'legacy';
  const usernameSignInForm = document.getElementById('usernameSignInForm');
  const signInUsername = document.getElementById('signInUsername');
  const signInPassword = document.getElementById('signInPassword');
  const signInStatus = document.getElementById('signInStatus');
  usernameSignInForm?.classList.toggle('hidden', useLegacySignIn);
  document.getElementById('legacySignInControls')?.classList.toggle('hidden', !useLegacySignIn);
  playerModalCloseX?.classList.toggle('hidden', !useLegacySignIn);

  const accountSecurityOverlay = document.getElementById('accountSecurityOverlay');
  const accountSecurityClose = document.getElementById('accountSecurityClose');
  const accountSecurityIdentity = document.getElementById('accountSecurityIdentity');
  const temporaryPasswordNotice = document.getElementById('temporaryPasswordNotice');
  const accountPasswordForm = document.getElementById('accountPasswordForm');
  const accountCurrentPassword = document.getElementById('accountCurrentPassword');
  const accountNewPassword = document.getElementById('accountNewPassword');
  const accountConfirmPassword = document.getElementById('accountConfirmPassword');
  const accountChangePassword = document.getElementById('accountChangePassword');
  const accountSecurityStatus = document.getElementById('accountSecurityStatus');
  const accountLogoutAll = document.getElementById('accountLogoutAll');

  function setAuthRole(role, { focusForm = true } = {}){
    const safeRole = ['player','coach','admin'].includes(role) ? role : 'player';
    authRoleTabs.forEach(tab=>{
      const selected = tab.dataset.authRole === safeRole;
      tab.classList.toggle('is-active', selected);
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    authRoleViews.forEach(view=>{
      view.classList.toggle('hidden', view.dataset.authView !== safeRole);
    });
    const title = document.getElementById('playerModalTitle');
    if(title) title.textContent = 'Log in';
    const playerPassword = document.getElementById('playerPass');
    const coachPassword = document.getElementById('pwInput');
    const adminPassword = document.getElementById('adminPwInput');
    if(safeRole === 'coach') void window._diqPrepareCoachLogin?.();
    queueMicrotask(()=>{
      const focusTarget = safeRole === 'player'
        ? (playerTeamSelect?.value ? playerPassword : playerTeamSelect)
        : safeRole === 'coach'
          ? document.getElementById('coachLoginTeamSelect')
          : adminPassword;
      if(focusForm) focusTarget?.focus?.();
    });
    if(safeRole !== 'player' && playerPassword) playerPassword.value = '';
    if(safeRole !== 'coach' && coachPassword) coachPassword.value = '';
    if(safeRole !== 'admin' && adminPassword) adminPassword.value = '';
  }

  function getCurrentPlayerFromMeta(){
    // The server session is authoritative; PLAYER_META is an in-memory UI projection.
    const m = (PLAYER_META && typeof PLAYER_META === 'object') ? PLAYER_META : {team:"", name:"", number:""};
    const teamId = slugifyLoose(m.team || "");
    if(!teamId) return null;
    const team = findTeam(teamId);
    if(!team) return null;
    const num = String(m.number || "").trim();
    const name = String(m.name || "").trim();
    const p = (team.roster || []).find(x => String(x.number).trim()===num && slugifyLoose(x.name)===slugifyLoose(name)) || null;
    if(!p) return null;
    return { team, player: p };
  }

  function refreshPlayerTeamDropdown(){
    if(!playerTeamSelect) return;
    const prev = playerTeamSelect.value;
    playerTeamSelect.innerHTML = "";
    const o0 = document.createElement("option");
    o0.value = "";
    o0.textContent = "— Select team —";
    playerTeamSelect.appendChild(o0);

    (TEAMS.teams || []).forEach(t=>{
      const o = document.createElement("option");
      o.value = t.id;
      o.textContent = t.name || t.id;
      playerTeamSelect.appendChild(o);
    });

    if(prev && findTeam(prev)) playerTeamSelect.value = prev;
  }

  function refreshPlayerNameDropdown(){
    if(!playerNameSelect) return;
    const teamId = playerTeamSelect.value;
    const t = teamId ? findTeam(teamId) : null;

    playerNameSelect.innerHTML = "";
    const o0 = document.createElement("option");
    o0.value = "";
    o0.textContent = "— Select player —";
    playerNameSelect.appendChild(o0);

    if(!t){
      playerNameSelect.disabled = true;
      return;
    }

    (t.roster || []).forEach(p=>{
      const o = document.createElement("option");
      const pid = (p && p.playerId) ? String(p.playerId) : slugifyLoose(`${(t && t.id) ? t.id : teamId}-${p && p.number ? p.number : ''}-${p && p.name ? p.name : ''}`);
      o.value = pid;
      o.textContent = `${p.number ? "#"+p.number+" " : ""}${p.name}`;
      playerNameSelect.appendChild(o);
    });

    playerNameSelect.disabled = false;
  }

  function setPlayerUIForLoggedIn(){
    const cur = getCurrentPlayerFromMeta();
    if(cur){
      const _ps = document.getElementById('playerSidebarStatus'); if(_ps) _ps.textContent = 'logged in';
      playerIdLine.style.display = "block";
      playerIdText.textContent = cur.player.playerId;

      playerLoginBtn.style.display = "none";

// set selects to match meta
      const teamId = cur.team.id;
      playerTeamSelect.value = teamId;
      refreshPlayerNameDropdown();
      playerNameSelect.value = cur.player.playerId;

    }else{
      const _ps = document.getElementById('playerSidebarStatus'); if(_ps) _ps.textContent = 'not logged in';
      playerIdLine.style.display = "none";
      playerIdText.textContent = "";

      playerLoginBtn.style.display = "inline-flex";

    }
  }

  function refreshPlayerLoginUI(){
    // Preserve current UI selections (don't clobber player pick while logged out)
    const prevTeam = playerTeamSelect && playerTeamSelect.value ? String(playerTeamSelect.value) : "";
    const prevPlayer = playerNameSelect && playerNameSelect.value ? String(playerNameSelect.value) : "";

    // Rebuild team dropdown from TEAMS
    refreshPlayerTeamDropdown();

    // Determine desired team
    const cur = getCurrentPlayerFromMeta();
    let desiredTeam = "";
    if(cur && cur.team && cur.team.id){
      desiredTeam = String(cur.team.id);
    }else if(prevTeam){
      desiredTeam = prevTeam;
    }else{
      const metaTeamId = slugifyLoose(((PLAYER_META && typeof PLAYER_META==='object') ? PLAYER_META.team : '') || "");
      if(metaTeamId && findTeam(metaTeamId)) desiredTeam = metaTeamId;
    }
    if(desiredTeam && findTeam(desiredTeam)){
      playerTeamSelect.value = desiredTeam;
    }

    // Rebuild player dropdown for chosen team
    refreshPlayerNameDropdown();

    // Determine desired player
    if(cur && cur.player && cur.player.playerId){
      playerNameSelect.value = String(cur.player.playerId);
    }else if(prevPlayer){
      const exists = Array.from(playerNameSelect.options || []).some(o => o && o.value === prevPlayer);
      if(exists) playerNameSelect.value = prevPlayer;
    }

    // Do NOT clear password here; only clear on successful login / explicit actions.
    setPlayerUIForLoggedIn();

    // keep header Player Login button state in sync (no refresh needed)
    updatePlayerHeaderButton();

  }

  let playerModalLastFocus = null;

  function mountPlayerModal(){
    const card = document.getElementById("playerSidebarCard");
    const body = authPlayerView;
    if(!card || !body || !playerModalOverlay) return;

    // Reuse the established player controls inside the modal without duplicating IDs.
    const legacyHeader = card.querySelector(".cardTitleRow");
    if(legacyHeader) legacyHeader.remove();
    while(card.firstChild){
      body.appendChild(card.firstChild);
    }
    card.remove();

    playerModalOverlay.setAttribute("role", "dialog");
    playerModalOverlay.setAttribute("aria-modal", "true");
    playerModalOverlay.setAttribute("aria-labelledby", "playerModalTitle");
    playerModalOverlay.setAttribute("aria-hidden", "true");
    playerModalOverlay.style.display = "none";
    playerModalOverlay.classList.add("hidden");

    if(playerModalCloseX){
      playerModalCloseX.addEventListener("click", closePlayerModal);
    }
    authRoleTabs.forEach(tab=>{
      tab.setAttribute('aria-controls', authRoleViews.find(view=>view.dataset.authView === tab.dataset.authRole)?.id || '');
      tab.addEventListener('click', ()=>setAuthRole(tab.dataset.authRole || 'player'));
      tab.addEventListener('keydown', event=>{
        if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        event.preventDefault();
        const index = authRoleTabs.indexOf(tab);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? authRoleTabs.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + authRoleTabs.length) % authRoleTabs.length;
        setAuthRole(authRoleTabs[next].dataset.authRole, { focusForm:false });
        authRoleTabs[next].focus();
      });
    });
    playerModalOverlay.addEventListener("click", event=>{
      if(useLegacySignIn && event.target === playerModalOverlay) closePlayerModal();
    });
    document.addEventListener("keydown", event=>{
      if(event.key === 'Tab' && !playerModalOverlay.classList.contains('hidden')){
        const controls = Array.from(playerModalOverlay.querySelectorAll('button, input, select, [tabindex]'))
          .filter(el=>!el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
        const first = controls[0], last = controls[controls.length - 1];
        if(first && (event.shiftKey ? document.activeElement === first : document.activeElement === last)){
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
      if(useLegacySignIn && event.key === "Escape" && !playerModalOverlay.classList.contains("hidden")){
        closePlayerModal();
      }
    });

    updatePlayerHeaderButton();
  }

function isPlayerLoggedInNow(){
  const cur = getCurrentPlayerFromMeta();
  return !!(cur && cur.player && cur.team);
}
  // expose for header button logic (avoids scoping quirks)
  window.isPlayerLoggedInNow = isPlayerLoggedInNow;

function updatePlayerHeaderButton(){
    window._diqUpdateAuthNavigation?.();
  }

  function openPlayerModal(role='player'){
    if (!playerModalOverlay || (!useLegacySignIn && !playerModalOverlay.classList.contains('hidden'))) return;
    window._diqClosePlaybookBrowser?.();
    refreshPlayerLoginUI();
    if(useLegacySignIn)setAuthRole(role);
    else signInStatus.textContent='';
    playerModalLastFocus = document.activeElement;
    playerModalOverlay.classList.remove("hidden");
    playerModalOverlay.style.display = "flex";
    playerModalOverlay.setAttribute("aria-hidden", "false");
    document.body.classList.add("player-modal-open");
    queueMicrotask(()=>{
      if(!useLegacySignIn){signInUsername.focus();return;}
      const activeView = document.querySelector(`[data-auth-view="${role}"]`);
      const focusTarget = activeView?.querySelector('select:not(:disabled), input:not(:disabled), button:not(:disabled)');
      focusTarget?.focus?.();
    });
  }

  function closePlayerModal(){
    if(!playerModalOverlay) return;
    playerModalOverlay.classList.add("hidden");
    playerModalOverlay.style.display = "none";
    playerModalOverlay.setAttribute("aria-hidden", "true");
    document.body.classList.remove("player-modal-open");
    if(signInPassword){signInPassword.value='';signInPassword.type='password';}
    const revealButton = document.getElementById('signInPasswordToggle');
    if(revealButton){revealButton.textContent='Show';revealButton.setAttribute('aria-label','Show password');revealButton.setAttribute('aria-pressed','false');}
    if(playerModalLastFocus && typeof playerModalLastFocus.focus === "function"){
      playerModalLastFocus.focus();
    }
    playerModalLastFocus = null;
  }

  function authButtonLabel(user){
    if(!user) return 'Log in';
    if(user.role === 'player'){
      const number = String(user.jerseyNumber || '').trim();
      return `${number ? `#${number} ` : ''}${user.displayName}`;
    }
    if(user.role === 'coach') return user.displayName || 'Coach';
    return 'Administrator';
  }

  function authMenuMeta(user){
    if(!user) return '';
    const role = user.role === 'admin' ? 'Administrator' : user.role === 'coach' ? 'Coach' : 'Player';
    const details = [];
    if(user.role === 'player' && user.jerseyNumber) details.push(`#${user.jerseyNumber}`);
    if(user.teamName) details.push(user.teamName);
    return [role, ...details].join(' · ');
  }

  function closeAccountMenu({ returnFocus = false } = {}){
    const menu = document.getElementById('accountMenu');
    const trigger = document.getElementById('sharedAccountTrigger') || document.getElementById('playerBtn');
    if(!menu) return;
    menu.classList.add('hidden');
    menu.setAttribute('aria-hidden', 'true');
    trigger?.setAttribute('aria-expanded', 'false');
    if(returnFocus) trigger?.focus?.();
  }

  function openAccountMenu(){
    const user = DIQ_AUTH_USER || window.__DIQ_AUTH_USER__ || null;
    const menu = document.getElementById('accountMenu');
    const trigger = document.getElementById('sharedAccountTrigger') || document.getElementById('playerBtn');
    if(!user || !menu || !trigger) return;
    if(user.mustChangePassword){
      openAccountSecurity({ required:true });
      return;
    }
    closeAccountSecurity();
    window._diqClosePlaybookBrowser?.();
    menu.classList.remove('hidden');
    menu.setAttribute('aria-hidden', 'false');
    trigger.setAttribute('aria-expanded', 'true');
  }

  function toggleAccountMenu(){
    const menu = document.getElementById('accountMenu');
    if(!menu || menu.classList.contains('hidden')) openAccountMenu();
    else closeAccountMenu();
  }

  function updateWorkspaceNavigation() {
    const primary = document.getElementById('staffToolsBtn');
    const org = document.getElementById('orgWorkspaceBtn');
    const training = document.getElementById('trainingWorkspaceBtn');
    const platformAdmin = window.__DIQ_AUTH_USER__?.role === 'admin';
    const coachOpen = document.querySelector('#coachCard:not(.hidden)') !== null;
    document.body.classList.toggle('training-redesign-open',coachOpen);
    const adminPanel = document.querySelector('#adminCard:not(.hidden)');
    const designOpen = document.body.classList.contains('design-workspace-open') || adminPanel?.dataset.workspace === 'global-tools';
    const orgOpen = Boolean(adminPanel) && !designOpen;
    const design = document.getElementById('designWorkspaceBtn');
    const controls = document.querySelector('.situation-controls');
    const fieldToolbar = document.getElementById('fieldToolbar');
    let workspaceToolbar = document.getElementById('workspaceSituationToolbar');
    if (!workspaceToolbar) {
      workspaceToolbar = document.createElement('div'); workspaceToolbar.id = 'workspaceSituationToolbar';
      document.getElementById('appWorkspace')?.before(workspaceToolbar);
    }
    // A local toolbar keeps staff Situation Library access clear of the account menu.
    const destination = coachOpen || adminPanel || designOpen ? workspaceToolbar : fieldToolbar;
    if (controls && destination && controls.parentElement !== destination) destination.append(controls);
    if (destination === fieldToolbar) {
      requestAnimationFrame(() => window._diqPlacePracticeControls?.());
    }
    const fieldButton = document.getElementById('fieldNavigationButton');
    if (coachOpen || adminPanel || designOpen) fieldButton?.removeAttribute('aria-current');
    else fieldButton?.setAttribute('aria-current','page');
    for (const [button, active] of [[primary, platformAdmin ? orgOpen : coachOpen && !orgOpen],
      [org, orgOpen], [training, coachOpen && !orgOpen], [design, designOpen]]) {
      button?.classList.toggle('workspace-active', active);
      if (active) button?.setAttribute('aria-current', 'true');
      else button?.removeAttribute('aria-current');
    }
  }
  window._diqUpdateWorkspaceNavigation = updateWorkspaceNavigation;

  function updateAuthNavigation(){
    const user = DIQ_AUTH_USER || window.__DIQ_AUTH_USER__ || null;
    const btn = document.getElementById('playerBtn');
    const btnLabel = document.getElementById('accountMenuTriggerLabel');
    const menu = document.getElementById('accountMenu');
    const menuName = document.getElementById('accountMenuName');
    const menuMeta = document.getElementById('accountMenuMeta');
    const tools = document.getElementById('staffToolsBtn');
    const practice = document.getElementById('practiceToggle');
    const account = document.getElementById('accountSecurityBtn');
    const staff = !user?.mustChangePassword && (user?.role === 'admin' ||
      (user?.role === 'coach' && Boolean(user.coachedTeamIds?.length || user.teamId)));
    const org = document.getElementById('orgWorkspaceBtn');
    const design = document.getElementById('designWorkspaceBtn');
    design?.classList.toggle('hidden', Boolean(user?.mustChangePassword || !(user?.role === 'admin' || user?.canAccessDesign === true)));
    const training = document.getElementById('trainingWorkspaceBtn');
    const extraTraining = !user?.mustChangePassword && (user?.role === 'admin' ||
      (user?.directorScopes?.length && !user?.coachedTeamIds?.length));
    training?.classList.toggle('hidden', !extraTraining);
    const showOrg = !user?.mustChangePassword && Boolean(user?.directorScopes?.length);
    org?.classList.toggle('hidden', !showOrg);
    org?.setAttribute('aria-hidden', String(!showOrg));
    if(btn){
      if(btnLabel) btnLabel.textContent = authButtonLabel(user);
      else btn.textContent = authButtonLabel(user);
      btn.classList.remove('btn-orange','btn-yellow','btn-green');
      btn.classList.add(user ? 'btn-green' : 'btn-orange');
      btn.dataset.authState = user ? 'logged-in' : 'logged-out';
      btn.title = user ? `Open account menu for ${user.displayName || user.role}` : 'Log in';
      btn.setAttribute('aria-haspopup', user ? 'menu' : 'dialog');
      btn.setAttribute('aria-controls', user ? 'accountMenu' : 'playerModalOverlay');
      if(!user) btn.setAttribute('aria-expanded', 'false');
    }
    if(menu && !user){
      menu.classList.add('hidden');
      menu.setAttribute('aria-hidden', 'true');
    }
    const avatar = document.getElementById('accountAvatar');
    const roleLabel = document.getElementById('accountTriggerRole');
    if(avatar){
      avatar.classList.toggle('hidden', !user);
      const name = String(user?.displayName || user?.role || '').trim();
      avatar.textContent = name.split(/\s+/).filter(Boolean).slice(0, 2).map(part=>Array.from(part)[0]).join('').toUpperCase();
    }
    if(roleLabel){
      roleLabel.classList.toggle('hidden', !user);
      roleLabel.textContent = user ? (user.role === 'admin' ? 'Admin' : user.role === 'coach' ? (user.directorScopes?.length && !user.coachedTeamIds?.length ? 'Director' : 'Coach') : 'Player') : '';
    }
    if(menuName) menuName.textContent = user?.displayName || '';
    if(menuMeta) menuMeta.textContent = authMenuMeta(user);
    if(!user) closeAccountMenu();
    if(tools){
      const fullLabel = tools.querySelector('.staff-tools-label-full');
      const shortLabel = tools.querySelector('.staff-tools-label-short');
      const fullText = user?.role === 'coach' ? 'Training' : user?.role === 'admin' ? 'Organization' : 'Workspace';
      const shortText = user?.role === 'coach' ? 'Coach' : user?.role === 'admin' ? 'Admin' : 'Tools';
      if(fullLabel) fullLabel.textContent = fullText;
      if(shortLabel) shortLabel.textContent = shortText;
      tools.setAttribute('aria-label', fullText);
    }
    if(practice){
      const visible = Boolean(user?.role === 'player' && !user?.mustChangePassword);
      practice.classList.toggle('hidden', !visible);
      practice.setAttribute('aria-hidden', String(!visible));
      practice.removeAttribute('title');
    }
    if(tools){
      tools.classList.toggle('hidden', !staff);
      tools.setAttribute('aria-hidden', String(!staff));
      tools.title = user?.role === 'coach' ? 'Open Coach Tools' : user?.role === 'admin' ? 'Open Organization' : '';
    }
    if(account){
      account.classList.toggle('hidden', !user);
      account.setAttribute('aria-hidden', String(!user));
      account.classList.toggle('account-action-required', Boolean(user?.mustChangePassword));
      account.textContent = user?.mustChangePassword ? 'Change password' : 'Account';
    }
    window._diqRefreshHeaderDestinations?.();
    updateWorkspaceNavigation();
    window._diqApplyGameAccess?.();
    updatePracticeNavigation();
    window._diqRefreshPlayerPresentation?.();
    window._diqStaffSessionChanged?.(user);
  }

  function setAccountSecurityStatus(message='', state=''){
    if(!accountSecurityStatus) return;
    accountSecurityStatus.textContent = message;
    accountSecurityStatus.className = `operation-status${state ? ` is-${state}` : ''}`;
  }

  function clearAccountPasswordFields(){
    if(accountCurrentPassword) accountCurrentPassword.value = '';
    if(accountNewPassword) accountNewPassword.value = '';
    if(accountConfirmPassword) accountConfirmPassword.value = '';
  }

  function openAccountSecurity(options={}){
    const user = DIQ_AUTH_USER || window.__DIQ_AUTH_USER__ || null;
    if(!user || !accountSecurityOverlay) return;
    if (document.body.classList.contains('design-workspace-open')) window._diqNavigateWorkspace?.('field');
    const required = options.required === true || user.mustChangePassword === true;
    if(accountSecurityIdentity){
      const role = String(user.role || 'account');
      accountSecurityIdentity.textContent = `${user.displayName || user.id} · ${role.charAt(0).toUpperCase()}${role.slice(1)}`;
    }
    temporaryPasswordNotice?.classList.toggle('hidden', !required);
    document.body.classList.toggle('account-security-required', required);
    closeAccountMenu();
    document.querySelector('#coachCard:not(.hidden) #coachCardCloseBtn')?.click();
    document.querySelector('#adminCard:not(.hidden) #adminCardCloseBtn')?.click();
    document.getElementById('playbookClose')?.click();
    window._diqClosePlaybookBrowser?.();
    clearAccountPasswordFields();
    setAccountSecurityStatus();
    accountSecurityOverlay.classList.remove('hidden');
    accountSecurityOverlay.style.display = 'flex';
    accountSecurityOverlay.setAttribute('aria-hidden', 'false');
    document.getElementById('accountSecurityBtn')?.setAttribute('aria-expanded', 'true');
    queueMicrotask(()=>accountCurrentPassword?.focus());
  }

  function closeAccountSecurity(force=false){
    const user = DIQ_AUTH_USER || window.__DIQ_AUTH_USER__ || null;
    if(!force && user?.mustChangePassword) return;
    if(!accountSecurityOverlay) return;
    accountSecurityOverlay.classList.add('hidden');
    accountSecurityOverlay.style.display = 'none';
    accountSecurityOverlay.setAttribute('aria-hidden', 'true');
    document.getElementById('accountSecurityBtn')?.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('account-security-required');
    clearAccountPasswordFields();
    setAccountSecurityStatus();
  }

  async function clearAuthenticatedClientState(){
    window._diqSituationEditorClosed?.('coach');
    window._diqSetEditorMode?.(null);
    window._diqSetAdminMode?.(false);
    DIQ_AUTH_USER = null;
    window.__DIQ_AUTH_USER__ = null;
    DIQ_ACTIVE_PRACTICE_ASSIGNMENT_ID = '';
    DIQ_PRACTICE_NOTICE_SIGNATURE = '';
    applyPracticeState(null);
    hidePracticeAdvance();
    PLAYER_META = { team:'', name:'', number:'' };
    PLAYER_BASE_ID = 'anonymous';
    RESULTS = emptyResults();
    closeAccountMenu();
    closePlayerModal();
    closeAccountSecurity(true);
    practiceWorkspace?.classList.add('hidden');
    document.querySelector('.field-card')?.classList.remove('hidden');
    refreshPlayerLoginUI();
    updateCoachHeaderButton();
    updateAuthNavigation();
  }

  function returnToLogin(){
    // A new document discards role-specific DOM, drafts, and pending callbacks.
    const url=new URL(window.location.href);
    url.searchParams.set('login','1');url.hash='';
    window.location.replace(url.toString());
  }

  async function logoutCurrentAccount(){
    if((DIQ_AUTH_USER || window.__DIQ_AUTH_USER__)?.role === 'player'){
      await abandonCurrentPlayAttempt('logout');
    }
    try{ await diqApiRequest('auth/logout', { method:'POST' }); }
    catch(error){ reportDatabaseWriteError('Logout failed', error); return false; }
    try{ await clearAuthenticatedClientState(); }
    finally{ returnToLogin(); }
    return true;
  }

  async function changeCurrentPassword(event){
    event?.preventDefault?.();
    const currentPassword = String(accountCurrentPassword?.value || '');
    const newPassword = String(accountNewPassword?.value || '');
    const confirmation = String(accountConfirmPassword?.value || '');
    if(!currentPassword) return setAccountSecurityStatus('Enter your current password.', 'error');
    if(newPassword.length < 8) return setAccountSecurityStatus('The new password must contain at least 8 characters.', 'error');
    if(newPassword !== confirmation) return setAccountSecurityStatus('The new passwords do not match.', 'error');
    if(accountChangePassword) accountChangePassword.disabled = true;
    const completingRequiredReset=Boolean((DIQ_AUTH_USER || window.__DIQ_AUTH_USER__)?.mustChangePassword);
    setAccountSecurityStatus('Changing password…', 'pending');
    try{
      const result = await diqApiRequest('auth/password', {
        method:'PUT',
        body:JSON.stringify({ currentPassword, newPassword })
      });
      DIQ_AUTH_USER = result?.user || DIQ_AUTH_USER;
      window.__DIQ_AUTH_USER__ = DIQ_AUTH_USER;
    await window._diqRefreshSituationAccess?.();
      temporaryPasswordNotice?.classList.add('hidden');
      document.body.classList.remove('account-security-required');
      clearAccountPasswordFields();
      updateAuthNavigation();
      setAccountSecurityStatus(result?.message || 'Password changed. Other signed-in devices were logged out.', 'success');
      if(completingRequiredReset) {
        closeAccountSecurity();
        if (!window.location.pathname.startsWith('/workspace/') && DIQ_AUTH_USER?.directorScopes?.length && !DIQ_AUTH_USER.coachedTeamIds?.length) {
          window._diqNavigateWorkspace?.('org');
        }
      }
      if(DIQ_AUTH_USER?.role === 'player'){
        try{
          await loadCurrentPlayerResults();
          await refreshPlayerPracticeState({ notify:true });
        }catch(error){reportDatabaseWriteError('Password changed, but player data could not be loaded. Reload to try again.',error);}
      }
    }catch(error){
      const message = error?.status === 401
        ? 'The current password is incorrect.'
        : error?.message || 'The password could not be changed. Try again.';
      setAccountSecurityStatus(message, 'error');
    }finally{
      if(accountChangePassword) accountChangePassword.disabled = false;
    }
  }

  async function logoutEverywhere(){
    if(accountLogoutAll) accountLogoutAll.disabled = true;
    setAccountSecurityStatus('Signing out all sessions…', 'pending');
    try{
      await diqApiRequest('auth/logout-all', { method:'POST' });
      try{ await clearAuthenticatedClientState(); }
      finally{ returnToLogin(); }
    }catch(error){
      setAccountSecurityStatus(error?.message || 'Sessions could not be signed out.', 'error');
      if(accountLogoutAll) accountLogoutAll.disabled = false;
    }
  }

  accountSecurityClose?.addEventListener('click', ()=>closeAccountSecurity());
  accountSecurityOverlay?.addEventListener('click', event=>{
    if(event.target === accountSecurityOverlay) closeAccountSecurity();
  });
  accountPasswordForm?.addEventListener('submit', changeCurrentPassword);
  accountLogoutAll?.addEventListener('click', logoutEverywhere);
  document.addEventListener('keydown', event=>{
    if(event.key === 'Escape' && !accountSecurityOverlay?.classList.contains('hidden')) closeAccountSecurity();
  });

  window._diqOpenAuthModal = openPlayerModal;
  window._diqCloseAuthModal = closePlayerModal;
  window._diqSetAuthRole = setAuthRole;
  window._diqUpdateAuthNavigation = updateAuthNavigation;
  window._diqLogoutCurrentAccount = logoutCurrentAccount;
  window._diqOpenAccountMenu = openAccountMenu;
  window._diqCloseAccountMenu = closeAccountMenu;
  window._diqOpenAccountSecurity = openAccountSecurity;
  window._diqCloseAccountSecurity = closeAccountSecurity;

  if(playerBtn) playerBtn.addEventListener("click", ()=>{
    if(DIQ_AUTH_USER || window.__DIQ_AUTH_USER__){
      toggleAccountMenu();
      return;
    }
    if(playerModalOverlay && !playerModalOverlay.classList.contains("hidden")) closePlayerModal();
    else openPlayerModal('player');
  });

  document.addEventListener('click', event=>{
    const menu = document.getElementById('accountMenu');
    const actions = event.target instanceof Element ? event.target.closest('.account-actions') : null;
    if(menu?.classList.contains('hidden') || actions) return;
    closeAccountMenu();
  });

  document.addEventListener('keydown', event=>{
    const menu = document.getElementById('accountMenu');
    if(event.key === 'Escape' && menu && !menu.classList.contains('hidden')){
      event.preventDefault();
      closeAccountMenu({ returnFocus:true });
    }
  });

  if(playerTeamSelect){
    playerTeamSelect.addEventListener("change", ()=>{
      refreshPlayerNameDropdown();
    });
  }

  async function doPlayerLogin(){
    const teamId = playerTeamSelect.value;
    const playerId = playerNameSelect.value;
    const pass = String(playerPassInput.value || "").trim();

    if(!teamId) return alert("Select a team.");
    if(!playerId) return alert("Select a player.");
    const t = findTeam(teamId);
    const p = findPlayer(teamId, playerId);
    if(!t || !p) return alert("Invalid team/player selection.");
    if(!pass) return alert("Enter your password.");
    try{
      const result = await diqApiRequest('auth/login', {
        method:'POST',
        body:JSON.stringify({ role:'player', teamId, playerId, password:pass })
      });
      DIQ_AUTH_USER = result && result.user ? result.user : null;
      window.__DIQ_AUTH_USER__ = DIQ_AUTH_USER;
    await window._diqRefreshSituationAccess?.();
      DIQ_LAST_AUTH_ERROR = '';
    }catch(error){
      const message = rememberAuthenticationError('Player login failed', error);
      return alert(message);
    }

    // Keep a UI projection of the authenticated database user for this page.
    PLAYER_META = { team: t.name, name: p.name, number: p.number };
    PLAYER_BASE_ID = p.playerId;
    try{
      await loadCurrentPlayerResults();
      await refreshPlayerPracticeState({ notify:true });
    }catch(error){
      reportDatabaseWriteError('Signed in, but player data could not be loaded. Reload to try again.',error);
    }

    refreshPlayerLoginUI();
    updatePlayerHeaderButton();
    closePlayerModal();
    if(DIQ_AUTH_USER?.mustChangePassword) queueMicrotask(()=>openAccountSecurity({ required:true }));
    else if (interactive && DIQ_AUTH_USER?.directorScopes?.length && !DIQ_AUTH_USER.coachedTeamIds?.length) {
      queueMicrotask(() => { if (!window.location.pathname.startsWith('/workspace/')) window._diqNavigateWorkspace?.('org'); });
    }
  
  // Ensure dropdowns are populated once the sidebar is mounted
  try{ refreshTeamsUIAll(); }catch(_e){}
}

  async function doPlayerLogout(){
    await logoutCurrentAccount();
  }

  if(playerLoginBtn) playerLoginBtn.addEventListener("click", doPlayerLogin);
  if(playerPassInput) playerPassInput.addEventListener("keydown", event=>{
    if(event.key === "Enter") void doPlayerLogin();
  });

  const passwordToggle = document.getElementById('signInPasswordToggle');
  passwordToggle?.addEventListener('click',()=>{
    const reveal = signInPassword.type === 'password';
    signInPassword.type = reveal ? 'text' : 'password';
    passwordToggle.textContent = reveal ? 'Hide' : 'Show';
    passwordToggle.setAttribute('aria-label',reveal ? 'Hide password' : 'Show password');
    passwordToggle.setAttribute('aria-pressed',String(reveal));
  });

  usernameSignInForm?.addEventListener('submit', async event=>{
    event.preventDefault();
    const submit=usernameSignInForm.querySelector('button[type=submit]');
    if(submit.disabled)return;
    submit.disabled=true;
    submit.textContent='Logging in…';
    usernameSignInForm.setAttribute('aria-busy','true');
    signInStatus.textContent='';
    try{
      const {user}=await diqApiRequest('auth/login',{
        method:'POST',
        body:JSON.stringify({username:signInUsername.value.trim(),password:signInPassword.value})
      });
      closePlayerModal();
      DIQ_LAST_AUTH_ERROR='';
      try{
        await loadDatabaseSession(user);
      }catch(error){
        reportDatabaseWriteError('Signed in, but workspace data could not be loaded. Reload to try again.',error);
      }
    }catch(error){
      signInStatus.textContent=rememberAuthenticationError('Sign-in failed',error);
    }finally{
      submit.disabled=false;
      submit.textContent='Log in';
      usernameSignInForm.removeAttribute('aria-busy');
    }
  });

  mountPlayerModal();

  function emptyResults(){
    return { playerBaseId: PLAYER_BASE_ID, playerId: getPlayerId(), log: [], bySituation: {} };
  }

  async function loadCurrentPlayerResults(){
    if(!DIQ_AUTH_USER || DIQ_AUTH_USER.role !== 'player' || DIQ_AUTH_USER.mustChangePassword){
      RESULTS = emptyResults();
      return;
    }
    const remote = await diqApiRequest('results/me', { cache:'no-store' });
    RESULTS = {
      playerBaseId:DIQ_AUTH_USER.id,
      playerId:remote.playerId || DIQ_AUTH_USER.id,
      log:Array.isArray(remote.log) ? remote.log : [],
      bySituation:(remote.bySituation && typeof remote.bySituation === 'object') ? remote.bySituation : {}
    };
  }

  async function loadDatabaseSession(user){
    const interactive = user !== undefined;
    if(user===undefined)user=(await diqApiRequest('auth/session',{cache:'no-store'}))?.user;
    DIQ_AUTH_USER = user || null;
    window.__DIQ_AUTH_USER__ = DIQ_AUTH_USER;
    await window._diqRefreshSituationAccess?.();
    if(DIQ_AUTH_USER && DIQ_AUTH_USER.role === 'player'){
      const team = findTeam(DIQ_AUTH_USER.teamId);
      const player = team && (team.roster || []).find(p=>p.playerId === DIQ_AUTH_USER.id);
      if(team && player){
        PLAYER_BASE_ID = player.playerId;
        PLAYER_META = { team:team.name, name:player.name, number:player.number };
      }
      if(!DIQ_AUTH_USER.mustChangePassword){
        await loadCurrentPlayerResults();
        await refreshPlayerPracticeState({ notify:true });
      }
    }else{
      PLAYER_BASE_ID = 'anonymous';
      PLAYER_META = { team:"", name:"", number:"" };
      RESULTS = emptyResults();
      applyPracticeState(null);
    }
    updateCoachHeaderButton();
    window._diqUpdateAuthNavigation?.();
    if(DIQ_AUTH_USER?.mustChangePassword) queueMicrotask(()=>openAccountSecurity({ required:true }));
  }


let RESULTS = emptyResults();

let _activePlayAttempt = null;
let completedAttemptSummary=null;
function renderCompletionSummary(){
  let panel=document.getElementById('playerCompletionSummary');
  const instructions=document.getElementById('playerStepMessage');
  if(!panel&&instructions){panel=document.createElement('section');panel.id='playerCompletionSummary';panel.className='player-completion-summary';panel.setAttribute('aria-label','Attempt summary');instructions.after(panel);}
  if(!panel)return;
  const record=completedAttemptSummary;
  panel.hidden=!canRecordPlayerAttempt()||!record||record.playerId!==DIQ_AUTH_USER?.id||record.situationKey!==currentSituation?.key||!_roundHasStarted||Boolean(_activePlayAttempt);
  document.getElementById('trainingPanel')?.classList.toggle('has-completion-summary',!panel.hidden);
  if(panel.hidden)return;
  const label=document.getElementById('playerStepLabel');
  if(label&&label.nextElementSibling!==panel)label.after(panel);
  const list=document.createElement('dl');
  const row=(label,value)=>{const term=document.createElement('dt'),detail=document.createElement('dd');term.textContent=label;detail.textContent=value;list.append(term,detail);};
  if(record.phase1)row('Positioning',`${record.phase1.scoreCorrect}/${record.phase1.scoreTotal} correct`);
  const stages=record.sequenceStages||[];
  if(stages.length){for(const stage of stages)row(stages.length>1?`Throw sequence ${stage.stage}`:'Throw sequence',stage.success?'Passed':'Not passed');}
  else row('Throw sequence','Not required');
  panel.replaceChildren(list);
}
window._diqRenderCompletionSummary=renderCompletionSummary;
const pendingResultSaves = new Map();
function renderResultSaveStatus(){
  renderCompletionSummary();
  let panel=document.getElementById('resultSaveStatus');
  const footer=document.getElementById('trainingPanelFooter');
  if(!panel&&footer){
    panel=document.createElement('div');panel.id='resultSaveStatus';panel.className='result-save-status';
    const text=document.createElement('p');text.setAttribute('role','status');text.setAttribute('aria-live','polite');panel.append(text);
    const retry=document.createElement('button');retry.type='button';retry.className='btn btn-ghost';retry.textContent='Retry saving';
    retry.addEventListener('click',()=>{
      for(const item of pendingResultSaves.values())if(item.userId===DIQ_AUTH_USER?.id&&item.state==='failed')void sendAttemptResult(item).catch(()=>{});
    });panel.append(retry);footer.append(panel);
  }
  if(!panel)return;
  const items=[...pendingResultSaves.values()].filter(item=>item.userId===DIQ_AUTH_USER?.id&&(item.state!=='saved'||!item.dismissSaved));
  const failed=items.filter(item=>item.state==='failed'),saving=items.filter(item=>item.state==='saving');
  panel.hidden=!canRecordPlayerAttempt()||!items.length;
  panel.dataset.state=failed.length?'failed':saving.length?'saving':'saved';
  panel.querySelector('p').textContent=failed.length?`${failed.length===1?'Result save failed.':`${failed.length} results could not be saved.`} Retry saving before leaving or refreshing this page.`:saving.length?'Saving result…':'Result saved';
  panel.querySelector('button').hidden=!failed.length;
}
window._diqRenderResultSaveStatus=renderResultSaveStatus;
window._diqClearSavedResultStatus=()=>{
  completedAttemptSummary=null;
  for(const [id,item] of pendingResultSaves){
    if(item.userId!==DIQ_AUTH_USER?.id)continue;
    if(item.state==='saved')pendingResultSaves.delete(id);
    else item.dismissSaved=true;
  }
  renderResultSaveStatus();
};
async function sendAttemptResult(item){
  if(item.state==='saving'||item.userId!==DIQ_AUTH_USER?.id)return;
  item.state='saving';renderResultSaveStatus();
  try{
    const response=await diqApiRequest('attempts',{method:'POST',body:JSON.stringify(item.entry),keepalive:item.options.keepalive===true});
    item.state='saved';
    if(item.userId===DIQ_AUTH_USER?.id){
      if(response?.practice)applyPracticeState(response.practice);
      if(item.entry.assignmentId&&response?.lifecycleStatus!=='incomplete'){
        if(response.practiceProgressed || (response.created===false&&response.changed===false))showPracticeAdvance(DIQ_PRACTICE_STATE,{interrupted:item.entry.outcome==='abandoned'});
        else{
          hidePracticeAdvance();
          if(typeof toast==='function'&&!item.options.quiet)toast('Your result was saved. Assigned practice availability has been updated.');
        }
      }
    }
    return response;
  }catch(error){item.state='failed';console.error('[Database] Attempt save failed:',error);throw error;}
  finally{renderResultSaveStatus();refreshGuideText();}
}

function newAttemptRunId(){
  try{ return crypto.randomUUID(); }
  catch(_error){ return `run-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
}

function copyAttemptValue(value){
  try{ return JSON.parse(JSON.stringify(value)); }
  catch(_error){ return value; }
}

function currentAttemptPositions(){
  try{
    return typeof getOnscreenStarts === 'function'
      ? copyAttemptValue(getOnscreenStarts())
      : {};
  }catch(_error){ return {}; }
}

function canRecordPlayerAttempt(){
  return DIQ_AUTH_USER?.role === 'player'
    && !document.body.classList.contains('situation-player-preview');
}

function recordAttempt(entry, options={}){
  if(!canRecordPlayerAttempt()) return Promise.resolve(null);
  if(!DIQ_AUTH_USER || DIQ_AUTH_USER.role !== 'player'){
    if(typeof toast === 'function' && !options.quiet) toast('Log in before saving a result.');
    return Promise.resolve(null);
  }
  const e = Object.assign({ playerId:getPlayerId(), ts:new Date().toISOString() }, entry || {});
  RESULTS.log.push(e);

  const key = e.situationKey;
  if(key){
    const prev = RESULTS.bySituation[key] || {};
    const next = Object.assign({}, prev);
    next.key = key;
    next.title = e.situationTitle || prev.title || '';
    next.attempts = (prev.attempts || 0) + 1;
    next.lastTs = e.ts;

    const phaseOne = e.phase1 || (e.phase === 1 ? {
      scoreCorrect:e.score,
      scoreTotal:e.total,
      triesUsed:e.triesUsed,
      elapsed:e.timeElapsed,
    } : null);
    if(phaseOne && Number.isFinite(Number(phaseOne.scoreCorrect)) && Number.isFinite(Number(phaseOne.scoreTotal))){
      const best = prev.bestPhase1 || null;
      const cand = {
        score:Number(phaseOne.scoreCorrect),
        total:Number(phaseOne.scoreTotal),
        triesUsed:Number(phaseOne.triesUsed || 0),
        timeElapsed:Number(phaseOne.elapsed || 0),
        ts:e.ts,
      };
      if(!best || cand.score > best.score || (cand.score === best.score && cand.triesUsed < best.triesUsed)){
        next.bestPhase1 = cand;
      }else next.bestPhase1 = best;
    }

    const stages = Array.isArray(e.sequenceStages) ? e.sequenceStages : [];
    stages.forEach(stage=>{
      if(stage.stage !== 1 && stage.stage !== 2) return;
      next[stage.stage === 2 ? 'lastPhase2Stage2' : 'lastPhase2Stage1'] = {
        success:!!stage.success,
        triesUsed:stage.triesUsed,
        timeElapsed:stage.timeElapsed,
        picked:stage.picked || [],
        ts:e.ts,
      };
    });
    RESULTS.bySituation[key] = next;
  }

  for(const [id,item] of pendingResultSaves)if(item.state==='saved')pendingResultSaves.delete(id);
  const item={entry:e,options,userId:DIQ_AUTH_USER.id,state:'pending'};
  pendingResultSaves.set(`${item.userId}:${e.runId}`,item);
  const request=sendAttemptResult(item);
  request.catch(()=>{});
  return request;
}

function persistAttemptStart(active){
  if(!canRecordPlayerAttempt()) return Promise.resolve(null);
  const entry = {
    formatVersion:2,
    runId:active.runId,
    assignmentId:active.assignmentId,
    startedAt:active.startedAt,
    situationKey:active.situationKey,
    situationTitle:active.situationTitle,
    situationRevision:active.situationRevision,
    situationSnapshot:copyAttemptValue(active.situationSnapshot),
    resolvedOutcome:copyAttemptValue(active.resolvedOutcome),
    initialPositions:copyAttemptValue(active.initialPositions),
    phase:1,
  };
  const request = diqApiRequest('attempts', {
    method:'POST',
    body:JSON.stringify(entry),
  });
  request.then(response=>{
    if(response?.practice) applyPracticeState(response.practice);
  }).catch(()=>{});
  request.catch(error=>reportDatabaseWriteError('Attempt start save failed', error));
  return request;
}

function beginPlayAttempt(situation){
  if(!canRecordPlayerAttempt()) return null;
  completedAttemptSummary=null;
  if(_activePlayAttempt && !_activePlayAttempt.finalized){
    void abandonCurrentPlayAttempt('new_attempt_started');
  }
  const startedAt = new Date().toISOString();
  const resolvedOutcome = typeof resolveSituationOutcome === 'function'
    ? resolveSituationOutcome(situation)
    : null;
  _activePlayAttempt = {
    formatVersion:2,
    runId:newAttemptRunId(),
    assignmentId:DIQ_ACTIVE_PRACTICE_ASSIGNMENT_ID || undefined,
    startedAt,
    situationKey:String(situation?.key || ''),
    situationTitle:String(situation?.title || ''),
    situationRevision:Number.isInteger(Number(situation?.revision)) ? Number(situation.revision) : null,
    resolvedOutcome:copyAttemptValue(resolvedOutcome),
    situationSnapshot:{
      key:String(situation?.key || ''),
      title:String(situation?.title || ''),
      description:String(situation?.desc || ''),
      revision:Number.isInteger(Number(situation?.revision)) ? Number(situation.revision) : null,
      outs:situation?.outs ?? null,
      runnersOn:copyAttemptValue(situation?.runnersOn || null),
      targets:copyAttemptValue(situation?.targets || {}),
      hit:copyAttemptValue(situation?.hit || null),
      hitType:situation?.hitType || null,
      playOutcome:copyAttemptValue(situation?.playOutcome || null),
      runnerOutcomes:copyAttemptValue(situation?.runnerOutcomes || []),
      playSeq:copyAttemptValue(situation?.playSeq || []),
      playSeq2:copyAttemptValue(situation?.playSeq2 || []),
    },
    initialPositions:currentAttemptPositions(),
    phase1Checks:[],
    sequenceChecks:[],
    sequenceStages:[],
    phase1:null,
    finalized:false,
  };
  _activePlayAttempt.startSave = persistAttemptStart(_activePlayAttempt);
  return _activePlayAttempt.runId;
}

function trackPhaseOneCheck(check){
  if(!_activePlayAttempt || _activePlayAttempt.finalized) return;
  _activePlayAttempt.phase1Checks.push({
    checkedAt:new Date().toISOString(),
    scoreCorrect:Number(check?.scoreCorrect || 0),
    scoreTotal:Number(check?.scoreTotal || POS_IDS.length),
    triesUsed:Number(check?.triesUsed || 0),
    remainingTries:Number(check?.remainingTries || 0),
    positions:currentAttemptPositions(),
  });
}

function completePhaseOneAttempt(summary, hasSequence){
  if(!_activePlayAttempt || _activePlayAttempt.finalized || !summary) return Promise.resolve(null);
  _activePlayAttempt.phase1 = {
    ok:summary.ok === true,
    scoreCorrect:Number(summary.scoreCorrect || 0),
    scoreTotal:Number(summary.scoreTotal || POS_IDS.length),
    triesUsed:Number(summary.triesUsed || 0),
    elapsed:Number.isFinite(Number(summary.elapsed)) ? Number(summary.elapsed) : null,
    completedAt:new Date().toISOString(),
  };
  if(hasSequence) return Promise.resolve(null);
  return finalizePlayAttempt(summary.ok ? 'passed' : 'failed', 'positioning_complete');
}

function trackSequenceCheck(check){
  if(!_activePlayAttempt || _activePlayAttempt.finalized) return;
  _activePlayAttempt.sequenceChecks.push({
    checkedAt:new Date().toISOString(),
    stage:Number(check?.stage || 1),
    picked:copyAttemptValue(check?.picked || []),
    expected:copyAttemptValue(check?.expected || []),
    success:check?.success === true,
    triesUsed:Number(check?.triesUsed || 0),
  });
}

function completeSequenceStage(stage){
  if(!_activePlayAttempt || _activePlayAttempt.finalized) return;
  _activePlayAttempt.sequenceStages.push({
    stage:Number(stage?.stage || 1),
    success:stage?.success === true,
    triesUsed:Number(stage?.triesUsed || 0),
    timeElapsed:Number.isFinite(Number(stage?.timeElapsed)) ? Number(stage.timeElapsed) : null,
    picked:copyAttemptValue(stage?.picked || []),
    expected:copyAttemptValue(stage?.expected || []),
    completedAt:new Date().toISOString(),
  });
}

function finalizePlayAttempt(outcome, reason='', options={}){
  const active = _activePlayAttempt;
  if(!active || active.finalized) return Promise.resolve(null);
  active.finalized = true;
  _activePlayAttempt = null;
  _completedFreePlay = outcome !== 'abandoned' && !active.assignmentId;
  window._diqRefreshPlayerPresentation?.();

  const completedAt = new Date().toISOString();
  const stages = copyAttemptValue(active.sequenceStages || []);
  const lastStage = stages[stages.length - 1] || null;
  const phaseOne = copyAttemptValue(active.phase1);
  const record = {
    formatVersion:2,
    runId:active.runId,
    assignmentId:active.assignmentId,
    outcome,
    abandonReason:outcome === 'abandoned' ? String(reason || 'interrupted') : null,
    startedAt:active.startedAt,
    completedAt,
    ts:completedAt,
    situationKey:active.situationKey,
    situationTitle:active.situationTitle,
    situationRevision:active.situationRevision,
    situationSnapshot:copyAttemptValue(active.situationSnapshot),
    resolvedOutcome:copyAttemptValue(active.resolvedOutcome),
    initialPositions:copyAttemptValue(active.initialPositions),
    finalPositions:currentAttemptPositions(),
    phase:lastStage ? 2 : 1,
    stage:lastStage?.stage,
    score:phaseOne?.scoreCorrect,
    total:phaseOne?.scoreTotal,
    success:outcome === 'passed',
    triesUsed:lastStage ? lastStage.triesUsed : (phaseOne?.triesUsed || 0),
    timeElapsed:lastStage ? lastStage.timeElapsed : (phaseOne?.elapsed || 0),
    phase1:phaseOne,
    phase1Ok:phaseOne?.ok ?? null,
    phase1TriesUsed:phaseOne?.triesUsed ?? null,
    phase1Elapsed:phaseOne?.elapsed ?? null,
    phase1ScoreCorrect:phaseOne?.scoreCorrect ?? null,
    phase1ScoreTotal:phaseOne?.scoreTotal ?? null,
    phase1Checks:copyAttemptValue(active.phase1Checks || []),
    sequenceChecks:copyAttemptValue(active.sequenceChecks || []),
    sequenceStages:stages,
    sequenceSuccess:lastStage?.success ?? null,
    picked:copyAttemptValue(lastStage?.picked || []),
  };
  if(outcome!=='abandoned')completedAttemptSummary={...copyAttemptValue(record),playerId:DIQ_AUTH_USER?.id};
  return recordAttempt(record, options);
}

function abandonCurrentPlayAttempt(reason='interrupted', options={}){
  return finalizePlayAttempt('abandoned', reason, options);
}

window._diqBeginPlayAttempt = beginPlayAttempt;
window._diqTrackPhaseOneCheck = trackPhaseOneCheck;
window._diqCompletePhaseOneAttempt = completePhaseOneAttempt;
window._diqTrackSequenceCheck = trackSequenceCheck;
window._diqCompleteSequenceStage = completeSequenceStage;
window._diqFinalizePlayAttempt = finalizePlayAttempt;
window._diqAbandonCurrentPlayAttempt = abandonCurrentPlayAttempt;
window._diqHasActivePlayAttempt = () => Boolean(_activePlayAttempt && !_activePlayAttempt.finalized);
window.addEventListener('pagehide', ()=>{
  void abandonCurrentPlayAttempt('page_closed', { keepalive:true, quiet:true });
});
// --- end results ---

const Fcopy = o => JSON.parse(JSON.stringify(o));
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const clampInt=(v,min,max)=>{v=Math.floor(Number(v)); if(Number.isNaN(v)) v=min; return clamp(v,min,max);};
// --- Guard to ignore programmatic changes in input handlers
let _muteCoachInputs = false;
function withInputMute(fn){
  _muteCoachInputs = true;
  try { fn(); } finally { _muteCoachInputs = false; }
}

function safeSetText(el, text){ if (el) el.textContent = String(text ?? ''); }
function safeSetValue(el, val){ if (el) el.value = String(val ?? ''); }

const lerp=(a,b,t)=>a+(b-a)*t;
function quadBezier(p0,p1,p2,t){return {x:(1-t)*(1-t)*p0.x+2*(1-t)*t*p1.x+t*t*p2.x,y:(1-t)*(1-t)*p0.y+2*(1-t)*t*p1.y+t*t*p2.y};}

// Guide follows current screen and play state instead of retaining the previous phase.
const howToDetails = document.getElementById('howToDetails');
const howToBody = document.querySelector('#howToCard .howto-body');
function setHowToPhase(){ refreshGuideText(); }
function refreshGuideText(){
  if(!howToBody) return;
  const practice = document.getElementById('practiceWorkspace');
  const beforeStart = !gameActive && !phase2Active && !startBtn?.disabled;
  const completed = !beforeStart && _phase2Ended && !phase2Active && allowSeqPanel && Boolean(_phase1Summary);
  const solution = Boolean(_solutionReview?.watched);
  const hasSequence = Boolean(currentSituation?.playSeq?.length);
  const advancePanel=document.getElementById('practiceAdvancePanel');
  const advanceVisible=advancePanel&&!advancePanel.classList.contains('hidden');
  const assignedPractice=DIQ_AUTH_USER?.role==='player'&&Boolean(DIQ_ACTIVE_PRACTICE_ASSIGNMENT_ID||playerHasPendingPractice()||advanceVisible);
  const failedAssignedSave=[...pendingResultSaves.values()].some(item=>item.userId===DIQ_AUTH_USER?.id&&item.entry.assignmentId&&item.state==='failed');
  const nextPracticeStep=failedAssignedSave?'Select Retry saving to save your result before continuing.':advanceVisible
    ? DIQ_PRACTICE_ADVANCE_ACTION?.type==='continue'?'Select Next assigned situation to continue your practice.':'Select Back to Assignments to review your remaining assignments or completed practice.'
    :'Wait for your result to save. The next assigned-practice action will appear when it is ready.';
  let stage, steps;
  if(practice && !practice.classList.contains('hidden')){
    stage = 'Assignments';
    steps = ['Choose an available assignment to start or continue your practice.', 'If no practice is assigned, your coach’s assignments will appear here.', 'Select Play in the top navigation to return to the situation. Situation Library and Random are available when required practice is complete.'];
  } else if(completed){
    stage = 'Situation complete';
    steps = ['Review the result and the expected throwing order in Play Review.', ...(assignedPractice?[nextPracticeStep,'Reset, Situation Library, and Random are unavailable while assigned practice is pending.']:['Use Reset to try this situation again, or choose another available situation.'])];
  } else if(phase2Active){
    stage = 'Choose the throw sequence';
    steps = ['Select the blue fielders in throwing order.', 'Select an unlocked chip again to remove it from your picks. Correct picks remain locked.', 'Select Verify Sequence to check your picks. Checks left and Time left show what remains.'];
  } else if(wrap?.dataset.solutionState === 'animating'){
    stage = 'Watching the solution';
    steps = ['Close Guide to resume the solution animation.', 'When it finishes, select a target ring or its position label for coaching notes.'];
  } else if(solution){
    stage = hasSequence ? 'Review positions' : 'Positioning complete';
    steps = ['Select a target ring or its position label to read coaching notes.', 'Dashed red ghosts mark incorrect submitted positions. Ivory rings show the solution.', hasSequence ? 'Select Continue to Throw Sequence when you are ready.' : assignedPractice ? `This situation has no throw sequence. ${nextPracticeStep}` : 'This situation has no throw sequence. Use Reset to retry or choose another available situation.'];
  } else if(!beforeStart && _phase1Summary){
    stage = 'Review positions';
    steps = ['Your positioning check is finished. The Result shows your recorded score.', 'Select Watch Solution to see the correct defensive positions.', 'Coaching notes become available after the solution finishes.'];
  } else if(!beforeStart && gameActive){
    stage = 'Position the defense';
    steps = ['Drag the nine blue fielders into position. Gold runners are not draggable.', 'Select Check Positions to check your placement.', 'Use the remaining checks to adjust your fielders. The timer and animation pause while Guide is open.'];
  } else {
    stage = 'Getting started';
    steps = assignedPractice?['Continue your assigned practice from Assignments. Complete all required practice to unlock Situation Library and Random.','Review the assigned situation title, Runners and Outs in the situation panel.','Select Start Situation, then position the defense.']:['Log in, then open Situation Library to choose a situation, use Random, or open Assignments for assigned work.', 'Review the situation title, Runners and Outs in the situation panel.', 'Select Start Situation, then position the defense.'];
  }
  const html = `<p><strong>${stage}</strong></p><ol>${steps.map(text=>`<li>${text}</li>`).join('')}</ol>`;
  if(howToBody.innerHTML !== html) howToBody.innerHTML = html;
  document.body.classList.toggle('guide-play-paused', Boolean(_timerId || playFrames.size));
}

function getSituationByKey(key){ return (SITUATIONS || []).find(s => s.key === key) || null; }

function setTargetNotes(sKey, id, text){
  const s = currentSituation?.key === sKey ? currentSituation : SITUATIONS.find(x => x.key === sKey); if (!s) return;
  if (!s.targets) s.targets = {};
  const prev = s.targets[id] || {};
  s.targets[id] = { ...prev, notes: String(text || '') };
  if(currentSituation && currentSituation.key === sKey && typeof queueCurrentSituationDatabaseSync === 'function') queueCurrentSituationDatabaseSync();
}

function getTargetNotes(sKey, id){
  const s = currentSituation?.key === sKey ? currentSituation : SITUATIONS.find(x => x.key === sKey);
  return s?.targets?.[id]?.notes || '';
}

// Add this helper near your other small helpers
function isPostRound(){
  // Only between Phase 1 end and Phase 2 start — not after Phase 2 has ended
  return (
    !coachUnlocked &&
    _roundHasStarted === true &&
    !phase2Active &&
    !_phase2Ended &&
    ( _allTargetsCorrect || (!gameActive && remainingTries === 0) )
  );
}

function snapChipsToTargets(){
  if (!currentSituation || !currentSituation.targets) return;
  POS_IDS.forEach(id=>{
    const t = currentSituation.targets[id];
    if (!t) return;
    const rec = tokens.get(id);
    if (!rec) return;
    rec.pos = { x: Math.round(t.x), y: Math.round(t.y) };
    placeToken(id);
  });
}

function getSeqForCurrent(){
  // Returns sanitized sequence array or empty if disabled
  const raw = (currentSituation && Array.isArray(currentSituation.playSeq))
    ? currentSituation.playSeq
    : [];
  return raw
    .map(s => String(s||'').toUpperCase().trim())
    .filter(s => POS_IDS.includes(s));
}

function getSeq2ForCurrent(){
  // Optional Stage-2 sequence
  const raw = (currentSituation && Array.isArray(currentSituation.playSeq2)) ? currentSituation.playSeq2 : [];
  return raw.map(s => String(s||'').trim()).filter(Boolean);
}

function showSeqPanel(textHTML){
  if (!seqPanel || !seqBody) return;

  // Build note (if any) from the current situation
  const note = (currentSituation && typeof currentSituation.seqNote === 'string' && currentSituation.seqNote.trim())
    ? `<details class="sequence-coach-note" open>
         <summary>Coach Note</summary>
         <div style="white-space:pre-wrap">${currentSituation.seqNote.trim().replace(/[<>&]/g, s => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[s]))}</div>
       </details>`
    : '';

  seqPanel.classList.remove('hidden');
  seqBody.innerHTML = (textHTML || '') + note;
}

function hideSeqPanel(){
  if (!seqPanel) return;
  seqPanel.classList.add('hidden');
  if (seqBody) seqBody.innerHTML = '';
}

function setChipsSelectable(on){
  tokens.forEach(({el}, id)=>{
    if (!el) return;
    if (on){
      el.classList.add('selectableChip');
      el.style.pointerEvents = 'auto';            // allow clicking chips in Phase 2
    } else {
      el.classList.remove('selectableChip','correctPulse','wrongShake');
      el.style.pointerEvents = '';                // ← remove any inline override
      // Dragging is still governed by canDrag() inside makeChipDraggable()
    }
  });
}

function phase2UpdateHud(){
  // Only show panel if Phase 2 is active AND we allow showing it
  if (!phase2Active || !allowSeqPanel){
    hideSeqPanel();
    return;
  }

  if (!seqOrder.length){
    hideSeqPanel(); // nothing to do if no sequence
    return;
  }

  const next  = seqOrder[seqIndex];
  const done  = seqIndex;
  const total = seqOrder.length;

  const path = seqOrder.map((p,i)=>
    i < done
      ? `<span style="opacity:.5;text-decoration:line-through">${p}</span>`
      : (i === done ? `<b>${p}</b>` : p)
  ).join(' → ');

  showSeqPanel(
    `<div>Step ${Math.min(done+1,total)} of ${total}: select <b>${next || '—'}</b></div>
     <div style="margin-top:6px">Sequence: ${path}</div>`
  );
}

/// @diq:begin Play Sequence Builder (Coach)
/** Ensures array is valid POS_IDS only, uppercased */
function sanitizeSeq(arr){
  return (arr || [])
    .map(s => String(s||'').toUpperCase().trim())
    .filter(s => POS_IDS.includes(s))
    .filter((id, index, sequence) => sequence.indexOf(id) === index);
}

/** Write to model + repaint builder */
function setPlaySeq(next){
  if (!currentSituation) return;
  currentSituation.playSeq = sanitizeSeq(next);
  renderSeqBuilder();
  if(typeof queueCurrentSituationDatabaseSync === 'function') queueCurrentSituationDatabaseSync();
}
window._diqSetPlaySequence = (next)=>setPlaySeq(next);
window._diqPreviewSequence = ()=>{
  const sequence = sanitizeSeq(currentSituation?.playSeq || []);
  if(sequence.length < 2) return false;
  void animateSequenceThrows(sequence);
  return true;
};





/** Clickable grid for adding steps */
function buildSeqPosGrid(){
  if (!seqPosGrid) return;
  seqPosGrid.innerHTML = '';
  POS_IDS.forEach(id=>{
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pos-btn';
    btn.textContent = id;
    const group = (['P','C'].includes(id) ? 'Battery' : (['1B','2B','SS','3B'].includes(id) ? 'Infield' : 'Outfield'));
    btn.dataset.group = group;
    btn.disabled = sanitizeSeq(currentSituation?.playSeq || []).includes(id);
    if(btn.disabled) btn.title = `${id} is already in the sequence`;
    btn.addEventListener('click', ()=>{
      const next = (currentSituation.playSeq || []).slice();
      next.push(id);
      setPlaySeq(next);
    });
    seqPosGrid.appendChild(btn);
  });
}

/** Draggable list item (no per-item dragover/drop — handled at list level) */
function makeSeqItem(id, index){
  const li = document.createElement('div');
  li.className = 'seq-item';
  li.draggable = true;
  li.dataset.index = String(index);

  const num = document.createElement('div');
  num.className = 'seq-num';
  num.textContent = String(index + 1);

  const tag = document.createElement('div');
  tag.className = 'seq-tag';
  tag.textContent = id;

  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'seq-remove';
  del.textContent = '×';
  del.title = 'Remove this step';
  del.addEventListener('click', ()=>{
    const next = (currentSituation.playSeq || []).slice();
    next.splice(index, 1);
    setPlaySeq(next);
  });

  li.appendChild(num);
  li.appendChild(tag);
  [-1,1].forEach(direction=>{
    const move=document.createElement('button');move.type='button';move.className='btn btn-ghost seq-move';move.textContent=direction<0?'↑':'↓';move.setAttribute('aria-label',`Move ${id} ${direction<0?'up':'down'}`);move.disabled=index+direction<0||index+direction>=(currentSituation.playSeq||[]).length;
    move.onclick=()=>{const next=[...(currentSituation.playSeq||[])];[next[index],next[index+direction]]=[next[index+direction],next[index]];setPlaySeq(next);};li.appendChild(move);
  });
  li.appendChild(del);

  // Only start/end here; list container handles positioning
  li.addEventListener('dragstart', ()=>{
    li.classList.add('dragging');
  });
  li.addEventListener('dragend', ()=>{
    li.classList.remove('dragging');
  });

  return li;
}

/** Re-render the sequence list and count */
function renderSeqBuilder(){
  if (!seqList || !currentSituation) return;
  const seq = sanitizeSeq(currentSituation.playSeq);
  const challengeToggle=document.getElementById('sequenceChallengeEnabled');
  if(challengeToggle) challengeToggle.checked=seq.length>0 || challengeToggle.dataset.enabling===currentSituation.key;
  seqList.innerHTML = '';
  seq.forEach((id, i)=> seqList.appendChild(makeSeqItem(id, i)));
  if (seqCountHud) seqCountHud.textContent = String(seq.length);
  if (seqPosGrid) {
    seqPosGrid.querySelectorAll('.pos-btn').forEach((button) => {
      const used = seq.includes(String(button.textContent || '').trim());
      button.disabled = used;
      button.title = used ? `${button.textContent} is already in the sequence` : '';
    });
  }

  // Keep Phase 2 HUD in sync
  if (typeof updateHud === 'function'){
    if (phase2Active){
      updateHud();
    } else {
      updateHud(Number(scoreVal?.textContent) || 0);
    }
  }
}

/** Enable drag-reorder at the LIST level (robust across browsers) */
function wireSeqListDnDOnce(){
  if (!seqList || seqList._dndWired) return;
  seqList._dndWired = true;

  let ghost = null;

  function ensureGhost(){
    if (!ghost){
      ghost = document.createElement('div');
      ghost.className = 'seq-ghost';
    }
    return ghost;
  }

  function getAfterElement(container, y){
    const items = [...container.querySelectorAll('.seq-item:not(.dragging)')];
    let closest = { offset: Number.NEGATIVE_INFINITY, element: null };
    for (const el of items){
      const rect = el.getBoundingClientRect();
      const offset = y - (rect.top + rect.height / 2);
      if (offset < 0 && offset > closest.offset){
        closest = { offset, element: el };
      }
    }
    return closest.element; // null means append at end
  }

  seqList.addEventListener('dragover', (e)=>{
    e.preventDefault();
    const g = ensureGhost();
    const after = getAfterElement(seqList, e.clientY);
    if (after) seqList.insertBefore(g, after);
    else seqList.appendChild(g);
  });

  seqList.addEventListener('drop', (e)=>{
    e.preventDefault();
    const dragging = seqList.querySelector('.seq-item.dragging');
    if (!dragging) return;

    // Compute new index from ghost position
    const children = [...seqList.children];
    const newIndex = children.indexOf(ghost);
    const oldIndex = Number(dragging.dataset.index);

    // Clean up early so renderSeqBuilder paints a clean list
    if (ghost && ghost.parentNode) ghost.remove();

    if (Number.isInteger(oldIndex) && newIndex >= 0 && oldIndex !== newIndex){
      const next = (currentSituation.playSeq || []).slice();
      const [moved] = next.splice(oldIndex, 1);
      next.splice(newIndex, 0, moved);
      setPlaySeq(next); // re-renders list and renumbers
    } else {
      // No change — just re-render to refresh indices
      renderSeqBuilder();
    }
  });

  seqList.addEventListener('dragend', ()=>{
    if (ghost && ghost.parentNode) ghost.remove();
  });
}

/** Templates */
function applySeqTemplate(val){
  if (!val) return;
  const arr = String(val).split(',').map(s=>s.trim());
  setPlaySeq(arr);
}

/** Wire up builder controls once */
function wireSeqBuilderOnce(){
  if (!seqSubsec) return;
  if (seqSubsec._wired) return;
  seqSubsec._wired = true;

  buildSeqPosGrid();
  renderSeqBuilder();
  wireSeqListDnDOnce();

  if (seqTemplateSel){
    seqTemplateSel.addEventListener('change', ()=>{
      applySeqTemplate(seqTemplateSel.value);
      // reset to placeholder
      seqTemplateSel.value = '';
    });
  }
  document.getElementById('sequenceChallengeEnabled')?.addEventListener('change', event=>{
    event.target.dataset.enabling=event.target.checked?currentSituation.key:'';
    if(!event.target.checked) setPlaySeq([]);
  });
  if (seqClearBtn){
    seqClearBtn.addEventListener('click', ()=>{
      setPlaySeq([]);
    });
  }

  // Keep the existing overall note behavior
  if (seqNoteInput){
    const syncSeqNote = () => {
      if (!currentSituation) return;
      currentSituation.seqNote = String(seqNoteInput.value || '');
      if(typeof queueCurrentSituationDatabaseSync === 'function') queueCurrentSituationDatabaseSync();
    };
    seqNoteInput.addEventListener('input',  syncSeqNote);
    seqNoteInput.addEventListener('change', syncSeqNote);
  }



}

// Stop phase-two playback and clear its temporary highlights.
function cleanupSeqThrowViz(){
  if(!_sharedSequencePlayback)return;
  _sharedSequencePlayback.dispose();
  _sharedSequencePlayback=null;
  ballEl?.classList.remove('is-thrown');
  window._diqTokenPresentation.renderRelayCue(tokens,null);
}

function formatSecs(s){
  // Show mm:ss if you'd like; spec only asks for seconds, but this reads nicer.
  const m = Math.floor(s/60), sec = s%60;
  return `${m}:${String(sec).padStart(2,'0')}`;
}

function updateTimerHud(){
  if (!timerVal || !timerBadge) return;
  // Display as seconds with an "s" OR as mm:ss — choose one line below

  // Option A: plain seconds with trailing 's' (matches your HTML shell)
  timerVal.textContent = String(_timerSecs);

  // Option B: mm:ss (then also change the HTML shell to not append 's'):
  // timerVal.textContent = formatSecs(_timerSecs);

  // Visual warning under 10s
  if (_timerSecs <= 10) timerBadge.classList.add('low');
  else timerBadge.classList.remove('low');
}

function stopTimer(){
  if (_timerId){ clearInterval(_timerId); _timerId = null; }
}

function startTimer(seconds = TIMER_START_SECS){
  stopTimer();
  _timerSecs = Math.max(0, seconds|0);
  updateTimerHud();
  _timerId = setInterval(()=>{
    if(guidePausedAt !== null) return;
    _timerSecs = Math.max(0, _timerSecs - 1);
    updateTimerHud();
    if (_timerSecs === 0){
      // Time's up → behave like tries are exhausted
      if (!coachUnlocked && _roundHasStarted){
        if (phase2Active){
          try{
            // Phase 2: out of time = out of tries → show fail card + animate sequence
            phase2TriesLeft = 0;
            endPhase2(false);
          }catch{}
        } else if (gameActive){
          try{
            // Phase 1: force a final check so rings reveal and round ends
            remainingTries = 1; // makes isFinalTry true inside checkPositions()
            checkPositions();   // will decrement to 0 and run end-of-round logic
          }catch{}
        }
      }
      stopTimer();
    }
  }, 1000);
}


function resetTimer(seconds = TIMER_START_SECS){
  startTimer(seconds);
}

/** Exact match: same length and each pick equals expected in order */
function isExactSequenceMatch(picks, order){
  if (!Array.isArray(picks) || !Array.isArray(order)) return false;
  if (picks.length !== order.length) return false;
  for (let i = 0; i < order.length; i++){
    if (picks[i] !== order[i]) return false;
  }
  return true;
}

function wipePhase2StateUI(){
  // model
  phase2Active    = false;
  allowSeqPanel   = false;
  seqIndex        = 0;
  phase2TriesLeft = PHASE2_MAX_TRIES;
  phase2Picks     = [];
  phase2Locked    = new Set();

  // UI (chips)
  tokens.forEach(({el})=>{
    if (!el) return;
    el.classList.remove('seq-locked','selectableChip','correctPulse','wrongShake');
    el.style.pointerEvents = '';        // restore default clickability
    // remove any pick/index badges and attrs, regardless of variant
    clearChipPickMarker?.(el);          // uses your consolidated remover
    // belt-and-suspenders if you keep older helpers around:
    el.removeAttribute('data-pick-index');
    el.removeAttribute('data-pick-idx');
  });

  // UI (controls/panels/animations)
  hideSeqPanel?.();
  verifySeqBtn?.classList.add('hidden');
  setChipsSelectable?.(false);
  cleanupSeqThrowViz?.();               // remove seq ball + trail, if present
  hideFieldNotice?.();

  // HUD
  updateHud?.(0);
}

// NEW: count how many picks are correct in order, consecutively from the start
function getPhase2ConsecutiveCorrect(){
  if (!phase2Active || !Array.isArray(seqOrder) || !seqOrder.length) return 0;
  let i = 0;
  while (i < phase2Picks.length && i < seqOrder.length && phase2Picks[i] === seqOrder[i]) i++;
  return i; // number of correct-in-order picks from the beginning
}

// ----- Phase 2 hygiene: clear all UI + state -----
function phase2ClearAllUI(){
  // data
  phase2Picks = [];
  phase2Locked = new Set();

  // chip visuals (numbers + highlight)
  tokens.forEach(({el})=>{
    if (!el) return;
    clearChipPickMarker(el);     // remove any sequence badge/attr
    el.classList.remove('seq-locked','correctPulse','wrongShake');
  });

  // controls / panel
  if (verifySeqBtn) verifySeqBtn.classList.add('hidden');
  setChipsSelectable(false);
  hideSeqPanel();

  // state flags
  phase2Active = false;
  allowSeqPanel = false;

  // ensure HUD reflects non-phase-2 state (score visible again)
  updateHud(Number(scoreVal?.textContent) || 0);
}

// ===== Sequence marker helpers (consolidated – single source of truth) =====

/** Remove any/all visual sequence markers from one chip element. */
function clearChipPickMarker(el){
  if (!el) return;
  // Remove known attrs
  el.removeAttribute('data-pick');
  el.removeAttribute('data-pick-idx');
  el.removeAttribute('data-pick-index');
  el.removeAttribute('data-seq');
  // Remove known badge nodes
  el.querySelectorAll('.seq-badge, .seqBadge, .pick-badge, .chip-index, [data-role="seq-badge"]').forEach(n => n.remove());
}


/** Add/update a small numeric badge at top-right of chip (1-based). */
function setChipPickIndex(el, n){
  if (!el) return;
  // Start clean
  clearChipPickMarker(el);
  if (!Number.isFinite(n) || n <= 0) return;

  const badge = window._diqTokenPresentation.createSequenceBadge(n);
  badge.setAttribute('data-role', 'seq-badge');
  el.appendChild(badge);
  el.setAttribute('data-pick-idx', String(n));
}



/** Full re-render: wipe all markers, then number 1..N from phase2Picks */
function rerenderPickMarkers(){
  tokens.forEach(({el}) => clearChipPickMarker(el));
  (phase2Picks || []).forEach((pid, i)=>{
    const rec = tokens.get(pid);
    if (rec?.el) setChipPickIndex(rec.el, i + 1);
  });
}



/** Clear the model & visuals of all picks. */
function clearAllPicks(){
  phase2Picks = [];
  tokens.forEach(({el})=>{
    if (!el) return;
    clearChipPickMarker(el);
    el.classList.remove('correctPulse','wrongShake');
  });
}



/// @diq:begin [Phase 2: End & Result Panels]
function endPhase2(success = true) {
  stopTimer();

  // Mark Phase 2 as finished and ensure rings/panel don't reappear
  _phase2Ended = true;
  disableTargetSelection?.();
  hideTargetPanel?.();

  // If Phase 2 was never actually started, just clear & return
  if (!phase2Active) {
    phase2Active = false;
    allowSeqPanel = false;
    hideSeqPanel?.();
    if (verifySeqBtn) verifySeqBtn.classList.add('hidden');
    setChipsSelectable?.(false);
    phase2Locked = new Set();
    phase2Picks  = [];
    tokens.forEach(({el})=>{
      if (!el) return;
      clearChipPickMarker?.(el);
      el.classList.remove('seq-locked','correctPulse','wrongShake');
      el.style.pointerEvents = '';
    });
    cleanupSeqThrowViz?.();
    return;
  }

  // Preserve each sequence stage inside the one play-attempt record.
  try{
    completeSequenceStage({
      stage: phase2Stage,
      success: !!success,
      triesUsed: (typeof phase2TriesLeft === 'number') ? (PHASE2_MAX_TRIES - phase2TriesLeft) : null,
      timeElapsed: (typeof _timerSecs === 'number') ? Math.max(0, TIMER_START_SECS - _timerSecs) : null,
      picked: Array.isArray(phase2Picks) ? phase2Picks.slice() : [],
      expected: Array.isArray(seqOrder) ? seqOrder.slice() : [],
    });
  }catch(e){}

  // If Stage 1 succeeded and this situation has a Stage 2 sequence, immediately run Stage 2
  if (success && phase2Stage === 1){
    const seq2 = getSeq2ForCurrent();
    if (Array.isArray(seq2) && seq2.length){
      phase2Stage = 2;

      // Reset Phase 2 state for Stage 2 (do NOT end Phase 2)
      seqOrder = seq2.slice();
      seqIndex = 0;
      phase2TriesLeft = PHASE2_MAX_TRIES;
      if (phase2TriesLeftEl) phase2TriesLeftEl.textContent = phase2TriesLeft;
      phase2Locked = new Set();
      phase2Picks = [];
      clearAllPicks();
      updatePhase2Hud();

      // Make sure the UI is in "sequence picking" mode
      allowSeqPanel = false;
      hideSeqPanel();
      if (continueBtn) continueBtn.classList.add('hidden');

  // Situation Builder undo/redo availability follows coach lock + current situation
  try{ sbEnsureKey(); sbUpdateButtons(); }catch(e){}
      if (verifySeqBtn) verifySeqBtn.classList.remove('hidden');

      // Keep chips clickable for the next pick
      phase2Active = true;
      setChipsSelectable(true);
      resetTimer(TIMER_START_SECS);
      startTimer();

      return;
    }
  }

  const attemptPassed = !!success && (!_phase1Summary || _phase1Summary.ok === true);
  void finalizePlayAttempt(
    attemptPassed ? 'passed' : 'failed',
    success ? 'sequence_complete' : 'sequence_failed',
  );

// Stop interaction for a real Phase 2 end
  phase2Active = false;
  phase2Stage = 1;
  setChipsSelectable(false);

  if (continueBtn) continueBtn.classList.add('hidden');
  if (verifySeqBtn) verifySeqBtn.classList.add('hidden');

  // Now allow the sequence panel to appear with result info
  allowSeqPanel = true;

  if (success) {
    showSeqSuccessPanel?.();
  } else {
    phase2TriesLeft = 0;
    showSeqFailPanel?.();
  }

  // Chips that were locked-in as correct remain highlighted & marked.
  // Everything else should not be clickable anymore.
  tokens.forEach(({el}, id)=>{
    if (!el) return;
    const locked = phase2Locked.has(id);
    if (!locked){
      clearChipPickMarker?.(el);
      el.classList.remove('seq-locked');
      el.style.pointerEvents = '';
    } else {
      el.style.pointerEvents = 'none';
    }
  });

  // === Teaching moment: animate the intended relay path ===
  if (Array.isArray(seqOrder) && seqOrder.length >= 2) {
    playDelay(() => {
      try { animateSequenceThrows(seqOrder); } catch {}
    }, 350);
  }
}

// Treat any badge/attr as "marked"
function chipIsMarked(el){
  return !!(el && (el.hasAttribute('data-pick') || el.querySelector('.seq-badge')));
}

function sizeOverlays(){
  if (!wrap) return;

  // 1) Snapshot new container rect
  const r = wrap.getBoundingClientRect();
  imgRect = { width:r.width, height:r.height, left:r.left, top:r.top };

  // 2) Scale chip size + fonts and scale markers (ball/runner/hit marker)
  updateChipScale();

  // 3) Re-position all chips from native coords
  POS_IDS.forEach(id => placeToken(id));
  if(typeof positionSolutionGhosts === 'function') positionSolutionGhosts();

  // 4) Reposition + resize target rings from model
  if (currentSituation && currentSituation.targets){
    getAllRings().forEach(el => {
      const id  = el.dataset.id;
      const tgt = currentSituation.targets[id];
      if (!tgt) return;
      const css = unitToCss(tgt);
      el.style.left = css.left + 'px';
      el.style.top  = css.top  + 'px';
      const dpx = tolToCssDiameter(Number(tgt.tol) || DEFAULT_TOL, /*allowTiny*/ coachUnlocked);
      el.style.width  = dpx + 'px';
      el.style.height = dpx + 'px';
    });
  }

  // 5) Ball graphics: reset and rebuild SVG to match new viewBox
  if (animReq){ cancelPlayFrame(animReq); animReq = null; }
  buildBallGraphics(); // also calls syncBallToHit()
  if (ballEl) ballEl.style.scale = '1';

  // 6) Reposition coach hit marker (if visible)
  if (hitMarker && currentSituation && currentSituation.hit){
    const css = unitToCss(currentSituation.hit);
    hitMarker.style.left = css.left + 'px';
    hitMarker.style.top  = css.top  + 'px';
  }

  // 7) Repaint static base-runner dots and snap animated runner to base
  renderBaseRunners();
  if (runnerEl && runnerEl.style.display !== 'none'){
    placeRunnerAtBase(runnerLastBase);
  }

  scaleMarkers();

  // Clear any in-progress Phase 2 throw animation after a resize/layout change
  cleanupSeqThrowViz();

  if (phase2Active && ballEl){
    ballEl.style.display = 'block';
    ballEl.style.zIndex = '10';
  }

}

/** Get CSS-space point for a position id, using target (snap) locations */
/** Get CSS-space point for a position id, using the chip’s actual DOM left/top if present. */
function getCssPointForPosId(posId){
  const rec = tokens.get(posId);
  if (rec?.el){
    const x = parseFloat(rec.el.style.left)  || 0;
    const y = parseFloat(rec.el.style.top)   || 0;
    return { x, y };
  }
  // Fallback to target location if the chip isn't built yet
  const tgt = currentSituation?.targets?.[posId];
  return tgt ? nativeToCssPoint({ x: tgt.x, y: tgt.y }) : null;
}

/** Animate the verified relay using the same cues as Watch Solution. */
async function animateSequenceThrows(order){
  cleanupSeqThrowViz();
  const board=window._diqNewBoard();
  board.playSeq=(order||[]).filter(id=>POS_IDS.includes(id));
  if(board.playSeq.length<2)return;
  for(const id of POS_IDS)board.defenders[id]={...tokens.get(id)?.pos||DEFAULT_STARTS[id]};
  if(currentSituation?.boardAnimation?.timingProfile)board.timingProfile=currentSituation.boardAnimation.timingProfile;
  if(currentSituation?.boardAnimation?.throwTimings)board.throwTimings=structuredClone(currentSituation.boardAnimation.throwTimings);
  const play=window._diqPlayAnimation.compilePlay(board);
  if(ballEl){const p=nativeToCssPoint(board.defenders[board.playSeq[0]]);ballEl.style.display='block';ballEl.style.left=p.x+'px';ballEl.style.top=p.y+'px';}
  const playback=window._diqPlayAnimation.createPlayback(play,frame=>{
    if(frame.ball&&ballEl){ballEl.classList.toggle('is-thrown',!!frame.ballThrow);const p=renderedBallPoint(frame);ballEl.style.left=p.x+'px';ballEl.style.top=p.y+'px';}
    window._diqTokenPresentation.renderRelayCue(tokens,frame);
  },()=>{}, {
    now:playNow,requestFrame:requestPlayFrame,cancelFrame:cancelPlayFrame,
    reducedMotion:getPlayAnimationDuration()===0,
    rate:board.throwTimings||board.timingProfile?window._diqPlayAnimation.TEACHING_PLAYBACK_RATE:1,
    onComplete:()=>playDelay(()=>{
      if(_sharedSequencePlayback===playback)cleanupSeqThrowViz();
    },300),
  });
  _sharedSequencePlayback=playback;
  playback.play();
}


/** Show a simple "success" message inside the Play Sequence card */
function showSeqSuccessPanel(){
  // Prefer the active order; fall back to the situation's playSeq
  const seqArr = (Array.isArray(seqOrder) && seqOrder.length)
    ? seqOrder
    : (currentSituation && Array.isArray(currentSituation.playSeq) ? currentSituation.playSeq : []);
  const seqStr = seqArr.length ? seqArr.join(' \u2192 ') : '—';

  showSeqPanel(`
    <div class="training-feedback is-success"><span class="sequence-result-icon" aria-hidden="true">✓</span>Correct sequence!</div>
    <div class="hint" style="margin-top:6px">Expected: <b>${seqStr}</b></div>
  `);
}


/** Show a "failure" message inside the Play Sequence card */
function showSeqFailPanel() {
  const seqStr = seqOrder.join(' → ') || '—';
  showSeqPanel(`
    <div class="training-feedback is-error"><span class="sequence-result-icon" aria-hidden="true">×</span>Incorrect sequence</div>
    <div class="hint" style="margin-top:6px">Expected: <b>${seqStr}</b></div>
  `);
}

function wireOnce(){
  if (_wired) return;
  _wired = true;

  // Coach tools collapsible sections
  initCoachToolsCollapsibles();
  if(coachCollapseAllBtn) coachCollapseAllBtn.addEventListener('click', ()=> setAllCoachSubsecsCollapsed(true));
  if(coachExpandAllBtn) coachExpandAllBtn.addEventListener('click', ()=> setAllCoachSubsecsCollapsed(false));

  // --- everything from your “/* Wiring */” block goes here ---
  if (randomSitBtn) randomSitBtn.addEventListener('click', pickRandomSituation);
  if (playbookBrowserToggle) playbookBrowserToggle.addEventListener('click', openPlaybookBrowser);
  if (resetBtn)  resetBtn.addEventListener('click', ()=>resetPlayers('reset'));
  if (checkBtn)  checkBtn.addEventListener('click', checkPositions);
  if (watchSolutionBtn) watchSolutionBtn.addEventListener('click', ()=>window._diqWatchSolution?.());

  if (startBtn)  startBtn.addEventListener('click', async ()=>{
    if (!currentSituation) return;
    if((DIQ_AUTH_USER || window.__DIQ_AUTH_USER__)?.role === 'player'){
      try{ await refreshPlayerPracticeState(); }
      catch(error){
        if(typeof toast === 'function') toast(error?.message || 'Practice status could not be verified. Try again.');
        return;
      }
    }
    if(typeof canPlayCurrentSituation === 'function' && !canPlayCurrentSituation()){
      if(typeof playerHasPendingPractice === 'function' && playerHasPendingPractice()){
        openPracticeWorkspace('player');
      }
      return;
    }

    startBtn.disabled = true;
    const attemptRunId = beginPlayAttempt(currentSituation);
    const attemptStartSave = _activePlayAttempt?.runId === attemptRunId
      ? _activePlayAttempt.startSave
      : null;
    if(attemptStartSave){
      try{
        await attemptStartSave;
      }catch(_error){
        if(_activePlayAttempt?.runId === attemptRunId){
          _activePlayAttempt.finalized = true;
          _activePlayAttempt = null;
        }
        await refreshPlayerPracticeState().catch(()=>null);
        startBtn.disabled = typeof canPlayCurrentSituation === 'function'
          ? !canPlayCurrentSituation()
          : false;
        return;
      }
    }
    _roundHasStarted = true;
    _phase2Ended = false;
    allowSeqPanel = false;

    // --- Set game state up front ---
    gameActive = true;
    resetTimer(TIMER_START_SECS);
    _phase1Summary = null;
    remainingTries = MAX_TRIES;
    updateHud(0);
    _allTargetsCorrect = false;

    wipePhase2StateUI();
    window._diqClearSolutionReview?.();
    if (continueBtn) continueBtn.classList.add('hidden');

    // --- Reset round UI ---
    disableTargetSelection();
    hideTargetPanel();
    if (!coachUnlocked) getAllRings().forEach(el=> el.style.display='none');
    startBtn.disabled = true;
    if (resetBtn) resetBtn.disabled = typeof playerHasPendingPractice === 'function' && playerHasPendingPractice();
    if (checkBtn) checkBtn.disabled = false;
    if (checkBtn){ checkBtn.classList.remove('hidden'); }
    setChipsLocked(false);
    syncBallToHit();

    // --- Animate hit + runners ---
    const ht = (currentSituation.hitType) || (hitTypeSel && hitTypeSel.value) || 'line';
    const animationDuration = getPlayAnimationDuration();
    const animationOptions = { duration:animationDuration };
    animateHit(ht, { ...animationOptions, useAuthoredType:true });
    // No-contact opening already animates runners and applies its shared-clock outcome.
    if(currentSituation.playKind==='no_contact')return;

    const resolvedOutcome = resolveSituationOutcome(currentSituation);
    liveRunners = { ...resolvedOutcome.initialRunners };

    let existingDone = false, batterDone = false;

    animateExistingRunnersByOutcome(resolvedOutcome, ()=>{
      existingDone = true;
      maybeFinish();
    }, animationOptions);

    animateBatterOutcome(resolvedOutcome.batterResult, ()=>{
      batterDone = true;
      maybeFinish();
    }, animationOptions);

    function maybeFinish(){
      if (!existingDone || !batterDone) return;
      applyResolvedSituationOutcome(resolvedOutcome);
    }
  });

  // --- Create a Verify Sequence button in the header row (once) ---
  const actionsRow = document.querySelector('.game-controls') || document.querySelector('.header-actions');
  if (!verifySeqBtn){
    verifySeqBtn = document.getElementById('verifySeqBtn');
    if (!verifySeqBtn){
      verifySeqBtn = document.createElement('button');
      verifySeqBtn.id = 'verifySeqBtn';
      verifySeqBtn.className = 'btn-green hidden';
      verifySeqBtn.textContent = 'Verify Sequence';
      if (actionsRow) actionsRow.appendChild(verifySeqBtn);
    }
  }

// ===== Small helpers (add once anywhere in <script>) =====
function getCorrectPrefixLen(picks, order){
  const n = Math.min(picks.length, order.length);
  let k = 0;
  for (; k < n; k++){
    if (picks[k] !== order[k]) break;
  }
  return k; // number of leading chips correct & in order
}

// Replace the old lockCorrectPrefix with this:
function lockCorrectPrefix(k){
  // Never reduce already-locked count
  const prev = phase2Locked.size || 0;
  const want = Math.max(prev, Math.max(0, Math.min(k, seqOrder.length)));

  const lockIds = seqOrder.slice(0, want);       // ← lock by the expected order only
  phase2Locked = new Set(lockIds);

  // Update visuals for ALL chips
  tokens.forEach(({el}, id)=>{
    if (!el) return;
    const locked = phase2Locked.has(id);
    clearChipPickMarker(el);
    el.classList.remove('seq-locked','correctPulse','wrongShake');

    if (locked){
      setChipPickIndex(el, lockIds.indexOf(id) + 1);
      el.classList.add('seq-locked');
      el.classList.remove('selectableChip');
      el.style.pointerEvents = 'none';
    } else {
      el.style.pointerEvents = ''; // keep them clickable
    }
  });

  // Keep the model picks trimmed to the locked prefix (helps re-numbering)
  phase2Picks = lockIds.slice();
  rerenderPickMarkers();

wireSeqBuilderOnce();
}

  // --- Verify Sequence (Phase 2) ---
  verifySeqBtn.addEventListener('click', ()=>{
    if (!phase2Active || !seqOrder.length) return;

    const tooMany  = phase2Picks.length > seqOrder.length;
    const kAttempt = getCorrectPrefixLen(phase2Picks, seqOrder); // how many from the start were correct
    const kPrev    = phase2Locked.size || 0;

    // ✅ Always lock the longest correct prefix (never regress),
    // even if the player over-selected chips this attempt.
    const newK = Math.max(kPrev, kAttempt);
    lockCorrectPrefix(newK);

    // Visual feedback for any extra, unnecessary picks
    if (tooMany){
      phase2Picks.slice(seqOrder.length).forEach(id=>{
        const el = tokens.get(id)?.el;
        if (el){
          el.classList.add('wrongShake');
          setTimeout(()=> el.classList.remove('wrongShake'), 220);
        }
      });
    }

    // Success requires exact match: same length AND same ordered picks.
    const exact = !tooMany && isExactSequenceMatch(phase2Picks, seqOrder);
    trackSequenceCheck({
      stage:phase2Stage,
      picked:phase2Picks.slice(),
      expected:seqOrder.slice(),
      success:exact,
      triesUsed:Math.min(PHASE2_MAX_TRIES, PHASE2_MAX_TRIES - phase2TriesLeft + (exact ? 0 : 1)),
    });
    if (exact){
      endPhase2(true);
      return;
    }

    // Not exact → consume a try (keep the panel hidden during attempts)
    phase2TriesLeft = Math.max(0, phase2TriesLeft - 1);
    updateHud();
    hideSeqPanel();

    if (phase2TriesLeft === 0){
      endPhase2(false);
    }
  });

  // --- CONTINUE button: start Phase 2, snap chips, hide rings/target panel, hide Check Positions ---
  if (continueBtn) continueBtn.addEventListener('click', ()=>{
    if (!isPostRound()) return;
    _phase2Ended = false;
    hideFieldNotice?.();
    window._diqClearSolutionReview?.();
    clearBallHitPath();

    phase2Locked = new Set();
    phase2Picks  = [];
    tokens.forEach(({el})=>{
      if (!el) return;
      clearChipPickMarker(el);
      el.classList.remove('seq-locked','correctPulse','wrongShake','selectableChip');
      el.style.pointerEvents = '';
    });

    const seq = getSeqForCurrent();
    if (!seq.length){
      // No play sequence configured → never run Phase 2; hide the button and panel
      continueBtn.classList.add('hidden');
      hideSeqPanel();
      return;
    }

    // Phase 2 setup
    hideTargetPanel();             // hide Selected Target card immediately
    disableTargetSelection();      // stop ring selection in post-round view
    allowSeqPanel = false;         // keep the Play Sequence card hidden during attempts

    // Move chips to their correct targets, then hide the rings (non-coach)
    snapChipsToTargets();
    if (!coachUnlocked) getAllRings().forEach(el => el.style.display = 'none');

    // Hide "Check Positions" during Phase 2
    if (checkBtn){
      checkBtn.classList.add('hidden');
      checkBtn.disabled = true;
    }

    // Start Phase 2 state
  phase2Stage = 1;
    seqOrder = seq;
    seqIndex = 0; // not used in the new "pick then verify" flow, kept for compatibility
    phase2TriesLeft = PHASE2_MAX_TRIES;
    clearAllPicks();     // start fresh
    updateHud();         // show 0/<seq length> in the score HUD
    phase2Active = true;
    resetTimer(TIMER_START_SECS);

    // Always keep the regular ball visible in Phase 2
    if (ballEl){
      ballEl.style.display = 'block';
      ballEl.style.zIndex = '10';
    }

    setChipsSelectable(true);
    updateHud();

    // Show Verify button; keep Play Sequence panel hidden until success/exhaustion
    verifySeqBtn.classList.remove('hidden');
    hideSeqPanel();

    continueBtn.classList.add('hidden');
  });

  if (seqInput){
    const syncSeq = () => {
      if (!currentSituation) return;
      currentSituation.playSeq = String(seqInput.value || '')
        .split(',')
        .map(s => s.toUpperCase().trim())
        .filter(s => POS_IDS.includes(s));
      if(typeof queueCurrentSituationDatabaseSync === 'function') queueCurrentSituationDatabaseSync();
    };
    seqInput.addEventListener('input',  syncSeq);
    seqInput.addEventListener('change', syncSeq);
  }

  if (seqNoteInput){
    const syncSeqNote = () => {
      if (!currentSituation) return;
      currentSituation.seqNote = String(seqNoteInput.value || '');
      if(typeof queueCurrentSituationDatabaseSync === 'function') queueCurrentSituationDatabaseSync();
    };
    seqNoteInput.addEventListener('input',  syncSeqNote);
    seqNoteInput.addEventListener('change', syncSeqNote);
  }

  if (coachBtn) coachBtn.addEventListener('click', ()=>{
    closeGuideRail?.();
    const toolsMenu = coachBtn.closest('details');
    if (toolsMenu) toolsMenu.open = false;
    // Always reset the situation when the Coach Tools button is clicked
    resetPlayers();

    if (coachUnlocked){
      window._diqSituationEditorClosed?.('coach');
      document.querySelector('.field-card')?.classList.remove('hidden');
      coachResultsWorkspace?.classList.add('hidden');
      practiceWorkspace?.classList.add('hidden');
      setCoachMode(false);
      coachCard.classList.add('hidden');
      setChipsLocked(!gameActive||remainingTries===0);
      getAllRings().forEach(el=>el.style.display='none');
      syncBallToHit();
    } else if(window.__DIQ_AUTH_USER__?.role === 'coach'){
      setCoachMode(true, { role:'coach' });
      trainingOverviewRegion.value = '';
      selectTrainingSection(hasTrainingOverview(window.__DIQ_AUTH_USER__) ? 'scope' : 'overview');
    } else {
      openPwModal();
    }
  });


  // Close button on Coach Tools card (does not reset situation)
  const coachCardCloseBtn = document.getElementById('coachCardCloseBtn');
  if (coachCardCloseBtn) coachCardCloseBtn.addEventListener('click', ()=>{
    if (coachUnlocked){
      window._diqSituationEditorClosed?.('coach');
      document.querySelector('.field-card')?.classList.remove('hidden');
      coachResultsWorkspace?.classList.add('hidden');
      practiceWorkspace?.classList.add('hidden');
      setCoachMode(false);
      if (coachCard) coachCard.classList.add('hidden');
      setChipsLocked(!gameActive||remainingTries===0);
      getAllRings().forEach(el=>el.style.display='none');
      syncBallToHit();
    } else {
      if (coachCard) coachCard.classList.add('hidden');
    }
    window._diqWorkspaceClosed?.('training');
  });

  const coachLogoutBtn = document.getElementById('coachLogoutBtn');
  if(coachLogoutBtn) coachLogoutBtn.addEventListener('click', async ()=>{
    window._diqSituationEditorClosed?.('coach');
    document.querySelector('.field-card')?.classList.remove('hidden');
    coachResultsWorkspace?.classList.add('hidden');
    practiceWorkspace?.classList.add('hidden');
    setCoachMode(false);
    await window._diqLogoutCurrentAccount?.();
  });


  // --- Admin button / modal (separate password) ---
  const adminBtn = document.getElementById('adminBtn');
  const adminCard = document.getElementById('adminCard');
  const adminStatus = document.getElementById('adminStatus');

  const adminPwModal = document.getElementById('adminPwModal');
  const adminPwInput = document.getElementById('adminPwInput');
  const adminPwOk = document.getElementById('adminPwOk');
  const adminPwCancel = document.getElementById('adminPwCancel');
  const adminPwMsg = document.getElementById('adminPwMsg');

  let adminUnlocked = false;

  function openAdminPwModal(){
    if (!adminPwModal) return;
    adminPwMsg.textContent = '';
    adminPwInput.value = '';
    window._diqOpenAuthModal?.('admin');
    setTimeout(()=>adminPwInput.focus(), 0);
  }
  function closeAdminPwModal(){
    window._diqCloseAuthModal?.();
  }
  function setAdminMode(on, entry = 'org'){
    adminUnlocked = !!on;
    if (adminUnlocked){
      closeGuideRail?.();
      if (typeof setCoachMode === 'function' && coachUnlocked) setCoachMode(false);
    }
    if (adminCard) {
      adminCard.dataset.workspace = adminUnlocked && window.__DIQ_AUTH_USER__?.role === 'admin' && entry === 'global-tools'
        ? 'global-tools' : 'org';
      adminCard.classList.toggle('hidden', !adminUnlocked);
    }
    if (adminStatus) adminStatus.textContent = adminUnlocked ? 'unlocked' : 'locked';
    if(adminUnlocked) void window._diqAdminPanelOpened?.(entry);
    else window._diqAdminPanelClosed?.();
    updateWorkspaceNavigation();
  }
  window._diqSetAdminMode = setAdminMode;
  async function tryUnlockAdmin(){
    if (!adminPwInput) return;
    const valid = await authenticateStaff('admin', adminPwInput.value);
    if (valid === null){
      adminPwMsg.textContent = window._diqLastAuthenticationError?.() || 'Login service is temporarily unavailable. Please try again.';
      return;
    }
    if (valid){
      closeAdminPwModal();
      window._diqUpdateAuthNavigation?.();
    } else {
      adminPwMsg.textContent = window._diqLastAuthenticationError?.() || 'The selected account or password is incorrect.';
    }
  }

  if (adminPwCancel) adminPwCancel.addEventListener('click', closeAdminPwModal);
  if (adminPwOk) adminPwOk.addEventListener('click', ()=>{ void tryUnlockAdmin(); });
  if (adminPwInput) adminPwInput.addEventListener('keydown', e=>{ if(e.key==='Enter') void tryUnlockAdmin(); });

  if (adminBtn) adminBtn.addEventListener('click', ()=>{
    closeGuideRail?.();
    if (adminUnlocked && adminCard?.dataset.workspace === 'global-tools') {
      setAdminMode(true);
    } else if (adminUnlocked){
      setAdminMode(false);
      if (adminCard) adminCard.classList.add('hidden');
    } else if(window.__DIQ_AUTH_USER__?.role === 'admin' || window.__DIQ_AUTH_USER__?.directorScopes?.length){
      setAdminMode(true);
    } else {
      openAdminPwModal();
    }
  });

  // Close button on Admin Tools card
  const adminCardCloseBtn = document.getElementById('adminCardCloseBtn');
  if (adminCardCloseBtn) adminCardCloseBtn.addEventListener('click', ()=>{
    if (adminUnlocked){
      setAdminMode(false);
      if (adminCard) adminCard.classList.add('hidden');
    } else {
      if (adminCard) adminCard.classList.add('hidden');
    }
    window._diqWorkspaceClosed?.('org');
  });


  // When the target dropdown changes, sync tolerance + notes
  if (tolTargetSel) {
    tolTargetSel.addEventListener('change', () => {
      syncTolInputsFromModel(tolTargetSel.value);      // existing
      syncTolNotesFromModel(tolTargetSel.value);       // NEW
    });
  }

  // Notes typing -> save to model and re-render if same target is displayed
  if (tolNotes) {
    tolNotes.addEventListener('input', () => {
      if (!currentSituation || _muteCoachInputs) return;
      const id = tolTargetSel?.value || POS_IDS[0];
      setTargetNotes(currentSituation.key, id, tolNotes.value);
      if (_currentSelectedTargetId === id) renderTargetPanel(id);
    });
  }

  if (pwCancel) pwCancel.addEventListener('click', closePwModal);
  if (pwOk)     pwOk.addEventListener('click', tryUnlock);
  if (pwInput)  pwInput.addEventListener('keydown', e=>{ if(e.key==='Enter') tryUnlock(); });

  if (hitTypeSel)  hitTypeSel.addEventListener('change', ()=>{
    if (!currentSituation) return;
    currentSituation.hitType = hitTypeSel.value || 'line';
    if (currentSituation.batterAdvance == null) advanceSel.value = String(mapHitTypeToAdvance(currentSituation.hitType));
    queueCurrentSituationDatabaseSync();
  });
  if(playResultSel) playResultSel.addEventListener('change',()=>{if(_muteCoachInputs||!currentSituation)return;applyRecommendedSituationOutcomes();});
  if (advanceSel)  advanceSel.addEventListener('change', ()=>{
    if(_muteCoachInputs||!currentSituation)return;
    ensureSituationOutcomeModel(currentSituation);
    currentSituation.batterAdvance=clampInt(advanceSel.value,0,4);
    currentSituation.playOutcome.batterResult=outcomeBatterFromAdvance(currentSituation.batterAdvance);
    if(currentSituation.playOutcome.batterResult==='out'){
      currentSituation.playOutcome.batterOutType=batterOutTypeSel?.value||'batter_first';
      currentSituation.playOutcome.batterOutOrder=clampInt(batterOutOrderSel?.value||1,1,3);
    }else{
      delete currentSituation.playOutcome.batterOutType;
      delete currentSituation.playOutcome.batterOutOrder;
    }
    currentSituation.playOutcome.reviewStatus='ready';renderOutcomeReview();queueCurrentSituationDatabaseSync();
  });
  if(outsRecordedSel) outsRecordedSel.addEventListener('change',()=>{
    if(_muteCoachInputs||!currentSituation)return;
    ensureSituationOutcomeModel(currentSituation);
    currentSituation.playOutcome.outsRecorded=clampInt(outsRecordedSel.value,0,3);
    currentSituation.playOutcome.reviewStatus='ready';renderOutcomeReview();queueCurrentSituationDatabaseSync();
  });
  if(batterOutTypeSel) batterOutTypeSel.addEventListener('change',()=>{
    if(_muteCoachInputs||!currentSituation)return;
    currentSituation.playOutcome.batterOutType=batterOutTypeSel.value;
    currentSituation.playOutcome.reviewStatus='ready';queueCurrentSituationDatabaseSync();
  });
  if(batterOutOrderSel) batterOutOrderSel.addEventListener('change',()=>{
    if(_muteCoachInputs||!currentSituation)return;
    currentSituation.playOutcome.batterOutOrder=clampInt(batterOutOrderSel.value,1,3);
    currentSituation.playOutcome.reviewStatus='ready';queueCurrentSituationDatabaseSync();
  });
  if(applyOutcomeDefaultsBtn) applyOutcomeDefaultsBtn.addEventListener('click',applyRecommendedSituationOutcomes);
  if(confirmOutcomeReviewBtn) confirmOutcomeReviewBtn.addEventListener('click',confirmConvertedSituationOutcomes);
  if (testHitBtn)  testHitBtn.addEventListener('click', ()=> animateHit());

  if (run1B) run1B.addEventListener('change', ()=> setRunnersOn(null, {quiet:false}));
  if (run2B) run2B.addEventListener('change', ()=> setRunnersOn(null, {quiet:false}));
  if (run3B) run3B.addEventListener('change', ()=> setRunnersOn(null, {quiet:false}));

  if (tolNum)        tolNum.addEventListener('input',   () => setTolLive(tolTargetSel.value, tolNum.value));
  if (tolRange)      tolRange.addEventListener('input', () => setTolLive(tolTargetSel.value, tolRange.value));

  if (newSituationBtn)  newSituationBtn.addEventListener('click', () => addNewSituation());
  if (saveSituationBtn) saveSituationBtn.addEventListener('click', ()=>{
    // Refresh = re-apply the currently selected situation to the field/UI (no saving).
    if (!currentSituation) return;
    const k = currentSituation.key;
    restoreSituationFromOrig(k);
    setSituation(k);
    if (situationMsg){
      situationMsg.textContent='Situation refreshed.';
      setTimeout(()=> situationMsg.textContent='', 1400);
    }
  });
  if (deleteSituationBtn && typeof deleteCurrentSituation === 'function') deleteSituationBtn.addEventListener('click', deleteCurrentSituation);
  if (resetStartsBtn)   resetStartsBtn.addEventListener('click', resetStartsToDefaults);

  if (sbUndoBtn) sbUndoBtn.addEventListener('click', sbUndo);
  if (sbRedoBtn) sbRedoBtn.addEventListener('click', sbRedo);

  // Snapshot/commit history for tolerance + notes edits (avoid one entry per keystroke)
  const sbCommitTol = ()=>{ if(_sbTolStartSnap){ sbPushUndo(_sbTolStartSnap); _sbTolStartSnap=null; } };
  const sbCommitNotes = ()=>{ if(_sbNotesStartSnap){ sbPushUndo(_sbNotesStartSnap); _sbNotesStartSnap=null; } };

  if (tolNum){
    tolNum.addEventListener('focus', ()=>{ if(coachUnlocked) _sbTolStartSnap = sbSnapshot(); });
    tolNum.addEventListener('change', sbCommitTol);
    tolNum.addEventListener('blur', sbCommitTol);
  }
  if (tolRange){
    tolRange.addEventListener('pointerdown', ()=>{ if(coachUnlocked) _sbTolStartSnap = sbSnapshot(); });
    tolRange.addEventListener('pointerup', sbCommitTol);
    tolRange.addEventListener('change', sbCommitTol);
    tolRange.addEventListener('blur', sbCommitTol);
  }
  if (tolNotes){
    tolNotes.addEventListener('focus', ()=>{ if(coachUnlocked) _sbNotesStartSnap = sbSnapshot(); });
    tolNotes.addEventListener('change', sbCommitNotes);
    tolNotes.addEventListener('blur', sbCommitNotes);
  }

  if (outsSelSituation) outsSelSituation.addEventListener('change', e=> setOuts(e.target.value, {quiet:false}));

  if (newTitleInput) {
    newTitleInput.addEventListener('input', () => {
      if (_muteCoachInputs || !currentSituation) return;
      currentSituation.title = newTitleInput.value.trim();
      updateCurrentOptionLabel();
      if(typeof queueCurrentSituationDatabaseSync === 'function') queueCurrentSituationDatabaseSync();
    });
  }

  if (newDescInput) {
    newDescInput.addEventListener('input', () => {
      if (_muteCoachInputs || !currentSituation) return;
      currentSituation.desc = newDescInput.value;
      if (typeof updateDescriptionHudText === 'function') updateDescriptionHudText();
      if(typeof queueCurrentSituationDatabaseSync === 'function') queueCurrentSituationDatabaseSync();
    });
  }

  if (situationCategoryInput) {
    situationCategoryInput.addEventListener('change', () => {
      if (_muteCoachInputs || !currentSituation) return;
      currentSituation.category = situationCategoryInput.value.trim();
      queueCurrentSituationDatabaseSync();
    });
  }

  if (situationDifficultySelect) {
    situationDifficultySelect.addEventListener('change', () => {
      if (_muteCoachInputs || !currentSituation) return;
      currentSituation.difficulty = situationDifficultySelect.value;
      queueCurrentSituationDatabaseSync();
    });
  }

  if (situationPrimaryCategorySelect) {
    situationPrimaryCategorySelect.addEventListener('change', () => {
      if (_muteCoachInputs || !currentSituation) return;
      currentSituation.primaryCategory = situationPrimaryCategorySelect.value;
      currentSituation.relatedCategories = (currentSituation.relatedCategories || [])
        .filter(category=>category !== currentSituation.primaryCategory);
      populateSituationTeachingCategoryControls();
      queueCurrentSituationDatabaseSync();
    });
  }

  if (situationRelatedCategories) {
    situationRelatedCategories.addEventListener('click', (event) => {
      if (_muteCoachInputs || !currentSituation) return;
      const button = event.target.closest('button[data-category]');
      if (!button || !situationRelatedCategories.contains(button)) return;
      button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
      currentSituation.relatedCategories = [...situationRelatedCategories.querySelectorAll('button[data-category][aria-pressed="true"]')]
        .map(categoryButton=>categoryButton.dataset.category);
      queueCurrentSituationDatabaseSync();
    });
  }

      // Results export buttons (avoid relying on id->window globals)
  const copyResultsBtn = document.getElementById('copyResultsBtn');
  const downloadResultsBtn = document.getElementById('downloadResultsBtn');
  const copyResultsTopBtn = document.getElementById('copyResultsTopBtn'); // optional

  if (copyResultsBtn)      copyResultsBtn.addEventListener('click', async ()=>{ try{ await copyResults(); }catch{} });
  if (downloadResultsBtn)  downloadResultsBtn.addEventListener('click', ()=>{ downloadResults(); });
  if (copyResultsTopBtn)   copyResultsTopBtn.addEventListener('click', async ()=>{ try{ await copyResults(); }catch{} });

  wireSeqBuilderOnce();
}
