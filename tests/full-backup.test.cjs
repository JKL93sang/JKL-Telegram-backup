'use strict';
// Integration simulation of WebK history pagination + Tampermonkey file writing.
// Does not imply a browser end-to-end test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
let code = fs.readFileSync(__dirname + '/../JKL_Telegram_Backup.user.js', 'utf8');
assert.ok(code.trimEnd().endsWith('})();'));
const p = code.lastIndexOf('\n})();');
code = code.slice(0, p) +
  '\nwindow.__bulkTests = {backupAll, stopBackup, fetchMediaPage, mediaIdentity, getMediaInfo, getResult:()=>lastBulkResult, reportForOpenChat, statusForOpenChat, resetResult:()=>{lastBulkResult=null;}, indexLocalFolder, findExistingDiskFile, setFolder:f=>{localFolderIndex=f;}, clearFolder:()=>{localFolderIndex=null;} };' +
  code.slice(p);

const events = [];
const completed = [];
const items = new Map();
let title = 'Canal de test';
const photo = {mid: 30, date: 1791763200, peerId: '-10042', media: {
  photo: {_: 'photo', id:'p30', sizes:[{_: 'photoSize',type:'x',size:600}]}
}};
const video = {mid: 20, date: 1791763201, peerId: '-10042', media: {
  document: {_: 'document', id:'v20', size:600, mime_type:'video/mp4',
    attributes:[{_: 'documentAttributeFilename', file_name:'video-source.mp4'}]}
}};
const docImage = {mid: 10, date: 1791763202, peerId: '-10042', media: {
  document: {_: 'document', id:'d10', size:600, mime_type:'image/png',
    attributes:[{_: 'documentAttributeFilename', file_name:'image originale.png'}]}
}};
const pages = {
  inputMessagesFilterPhotoVideo: [[photo, video], [photo]],
  inputMessagesFilterDocument: [[docImage, video]]
};
const manager = {
  async getHistory(opts) {
    events.push({filter:opts.inputFilter?._, offset:opts.offsetId, limit:opts.limit});
    const list = pages[opts.inputFilter._];
    if (!list) throw Error('Unexpected filter');
    const batch = opts.offsetId ? list[1] : list[0];
    const messages = opts.inputFilter._ === 'inputMessagesFilterDocument'
      ? list[0] : batch;
    return {
      history:messages.map(m => m.mid),
      messages,
      count: opts.inputFilter._ === 'inputMessagesFilterPhotoVideo' ? 3 : 2,
      isEnd: {top: opts.inputFilter._ === 'inputMessagesFilterDocument' || !!opts.offsetId}
    };
  }
};
const chat = {peerId:'-10042', managers:{appMessagesManager:manager}};
const window = {
  appImManager: {chat},
  appDownloadManager: {downloadMedia: async (opts) => {
    assert.ok(opts.media && opts.media._);
    return {size:600, slice() {return this;}};
  }},
  innerWidth:1440, innerHeight:900, addEventListener() {}
};
class Node {
  constructor(tag='') {
    this.tag=tag; this.dataset={}; this.style={}; this.hidden=false;
  }
}
const document = {
  body: {appendChild(node) {items.set(node.id,node);}},
  documentElement:{dataset:{}},
  getElementById(id) {return id==='jkl-tg-dock' ? new Node('dock') : (items.get(id)||null);},
  createElement(tag) {return new Node(tag);},
  querySelector(selector) {
    return selector === '#column-center .chat-info .peer-title'
      ? {textContent:title} : null;
  },
  addEventListener() {},
  querySelectorAll() {return [];}
};
const storage = new Map();
const sandbox = {
  window, document, location:{hostname:'web.telegram.org', pathname:'/k/', href:'https://web.telegram.org/k/', hash:''},
  localStorage: {
    getItem(key){return storage.get(key)||null;},
    setItem(key,value){storage.set(key,value);}
  },
  GM_info:{downloadMode:'browser'},
  GM_download:args=>{completed.push(args); args.onload();},
  MutationObserver:class{observe(){}},
  Element:Node,
  Date,Promise,console,
  setTimeout:(f,ms)=>setTimeout(f, Math.min(5,ms)),
  clearTimeout
};
vm.runInNewContext(code,sandbox,{filename:'JKL_Telegram_Backup.user.js'});
const {backupAll,getResult,mediaIdentity,getMediaInfo,reportForOpenChat,statusForOpenChat,resetResult,indexLocalFolder,findExistingDiskFile,setFolder,clearFolder}=window.__bulkTests;
(async()=>{
  assert.equal(getMediaInfo(docImage).type,'PHOTO');
  assert.equal(mediaIdentity(video,getMediaInfo(video),{peerId:'-10042'}),'-10042:20:v20');
  await backupAll();
  const first=getResult();
  assert.equal(first.finished,2);
  assert.equal(first.complete,true);
  assert.equal(first.found,3);
  assert.equal(first.done,3);
  assert.equal(first.skipped,0);
  assert.equal(first.errors,0);
  assert.equal(statusForOpenChat().kind,'complete');
  assert.equal(statusForOpenChat().label,'Terminé · 3 médias');
  assert.match(storage.get('JKL_TG_STATE_V1:-10042:0'), /"kind":"complete"/);
  resetResult(); // new browser session reading saved state
  assert.equal(statusForOpenChat().label,'Terminé · 3 médias');
  assert.equal(completed.length,3);
  assert.match(completed[0].name,/Canal de test\/Canal de test - .+ - photo_30\.jpg$/);
  assert.match(completed[1].name,/Canal de test\/Canal de test - .+ - video-source\.mp4$/);
  assert.match(completed[2].name,/Canal de test\/Canal de test - .+ - image originale\.png$/);
  assert.equal(events[0].offset,0);
  assert.equal(events[1].offset,20);
  assert.equal(events[2].filter,'inputMessagesFilterDocument');
  const keys=[...storage.keys()].filter(s=>s.startsWith('JKL_TG_OK_V1:'));
  assert.equal(keys.length,1);
  assert.equal(JSON.parse(storage.get(keys[0])).length,3);
  await backupAll();
  const second=getResult();
  assert.equal(second.complete,true);
  assert.equal(second.skipped,3);
  assert.equal(second.done,0);
  assert.equal(completed.length,3,'rerun must not redownload stored successes');
  // A single failed download must be visible in the report with MID, type,
  // media size and exact reason. Only successful items enter the ledger.
  const normalDownload=sandbox.GM_download;
  storage.clear();
  sandbox.GM_download=args=>{
    if (args.name.includes('video-source.mp4')) args.onerror({error:'save_failed_test'});
    else normalDownload(args);
  };
  await backupAll();
  const withErrors=getResult();
  assert.equal(withErrors.errors,1);
  assert.equal(withErrors.complete,false);
  assert.equal(statusForOpenChat().kind,'warning');
  assert.equal(statusForOpenChat().label,'À compléter · 1 erreur');
  assert.equal(withErrors.failures.length,1);
  assert.equal(withErrors.failures[0].mid,'20');
  assert.equal(withErrors.failures[0].type,'VIDEO');
  assert.match(withErrors.failures[0].size,/Mio$/);
  assert.match(withErrors.failures[0].reason,/save_failed_test/);
  const persistedReport=storage.get('JKL_TG_REPORT_V1:-10042:0');
  assert.match(persistedReport,/save_failed_test/);
  assert.match(reportForOpenChat(),/#20.*VIDEO.*save_failed_test/);
  assert.equal(JSON.parse(storage.get('JKL_TG_OK_V1:-10042:0')).length,2);
  sandbox.GM_download=normalDownload;
  await backupAll();
  assert.equal(getResult().done,1);
  assert.equal(getResult().skipped,2);
  assert.equal(getResult().errors,0);
  assert.equal(getResult().complete,true);
  // Refuse to mark a scan complete if the cursor never progresses.
  const original=manager.getHistory;
  manager.getHistory=async()=>({
    history:[20],messages:[video],isEnd:{top:false},count:999
  });
  await backupAll();
  const stalled=getResult();
  assert.equal(stalled.complete,false);
  assert.match(stalled.detail,/Pagination bloquée/);
  manager.getHistory=original;
  // Switching chat during download fails closed, instead of saving into a wrong folder.
  sandbox.GM_download=args=> {
    completed.push(args);
    chat.peerId='-10099';
    args.onload();
  };
  storage.clear();
  chat.peerId='-10042';
  await backupAll();
  assert.equal(getResult().complete,false);
  assert.match(getResult().detail,/Conversation changée/);
  assert.equal(statusForOpenChat().kind,'ready',
    'switching away from failed chat must not display its status');
  chat.peerId='-10042';
  assert.equal(statusForOpenChat().kind,'incomplete');

  // End-to-end simulated full backup on an emoji-only chat title.
  // The parser must NOT reject the title or mix it with another profile.
  chat.peerId='-10042';
  sandbox.GM_download=normalDownload;
  storage.clear();
  title='🔥😈';
  const previousCount=completed.length;
  await backupAll();
  assert.equal(getResult().complete,true);
  assert.equal(getResult().done,3);
  assert.equal(getResult().ctx.profile,'Profil_-10042');
  assert.equal(completed.length,previousCount+3);
  for (const saved of completed.slice(previousCount)) {
    assert.match(saved.name,/^Profil_-10042\/Profil_-10042 - /);
  }
  // A custom-emoji title can produce an entirely empty DOM text node.
  title='';
  storage.clear();
  await backupAll();
  assert.equal(getResult().complete,true);
  assert.equal(getResult().ctx.profile,'Profil_-10042');

  // Full backup on a new peer: username must win over a readable channel title.
  // The choice is then pinned, even when the public @username changes.
  chat.peerId='-10042';
  title='Canal de test';
  let currentUsername='official_channel';
  chat.managers.appPeersManager={
    getPeerUsername(peer) {
      assert.equal(String(peer), '-10042');
      return currentUsername;
    }
  };
  storage.clear();
  const beforeUsername=completed.length;
  await backupAll();
  assert.equal(getResult().complete,true);
  assert.equal(getResult().ctx.profile,'official_channel');
  assert.equal(getResult().done,3);
  assert.ok(completed.slice(beforeUsername).every(x=>
    x.name.startsWith('official_channel/official_channel - ')));
  assert.equal(storage.get('JKL_TG_FOLDER_V1:-10042'),'official_channel');
  currentUsername='renamed_channel';
  title='Nouveau titre';
  await backupAll();
  assert.equal(getResult().complete,true);
  assert.equal(getResult().done,0);
  assert.equal(getResult().skipped,3);
  assert.equal(getResult().ctx.profile,'official_channel');


  // A user-selected local folder (Firefox webkitdirectory) is authoritative.
  // It can rescue files already on disk despite an erased browser manifest.
  storage.clear();
  currentUsername='official_channel';
  title='Canal de test';
  const savedSet=completed.slice(beforeUsername,beforeUsername+3);
  const files=savedSet.map(entry => ({
    name:entry.name.split('/').at(-1),
    webkitRelativePath:'official_channel/' + entry.name.split('/').at(-1),
    size:600
  }));
  const folder=indexLocalFolder(files,{peerId:'-10042',profile:'official_channel'});
  assert.equal(folder.relevant,3);
  setFolder(folder);
  const preexisting=completed.length;
  await backupAll();
  let diskResult=getResult();
  assert.equal(diskResult.done,0);
  assert.equal(diskResult.skipped,3);
  assert.equal(diskResult.diskFound,3);
  assert.equal(diskResult.missingFromDisk,0);
  assert.equal(diskResult.complete,true);
  assert.equal(completed.length,preexisting);
  assert.equal(JSON.parse(storage.get('JKL_TG_OK_V1:-10042:0')).length,3,
    'folder scan must rebuild lost success ledger');

  // The selected folder is authoritative if browser ledger falsely says
  // a previously downloaded video is still present after manual deletion.
  const videoName=savedSet.find(x=>x.name.endsWith('video-source.mp4')).name.split('/').at(-1);
  const missingVideoFiles=files.filter(x=>x.name!==videoName);
  const reduced=indexLocalFolder(missingVideoFiles,{peerId:'-10042',profile:'official_channel'});
  setFolder(reduced);
  const preRecovery=completed.length;
  await backupAll();
  diskResult=getResult();
  assert.equal(diskResult.complete,true);
  assert.equal(diskResult.done,1);
  assert.equal(diskResult.skipped,2);
  assert.equal(diskResult.diskFound,2);
  assert.equal(diskResult.missingFromDisk,1);
  assert.equal(completed.length,preRecovery+1);
  assert.match(completed.at(-1).name,/video-source\.mp4$/);
  await backupAll();
  assert.equal(getResult().done,0,
    'do not redownload a GM_download-confirmed success twice in same session');
  assert.equal(getResult().skipped,3);

  // Root Downloads folder containing other profiles should match ONLY
  // the current profile subdirectory (and only exact filenames).
  const parentFiles=files.map(x=>({
    ...x,webkitRelativePath:'Downloads/' + x.webkitRelativePath
  }));
  parentFiles.push({name:videoName,
    webkitRelativePath:'Downloads/AutreProfil/' + videoName,size:600});
  const parent=indexLocalFolder(parentFiles,{peerId:'-10042',profile:'official_channel'});
  assert.equal(parent.relevant,3);
  assert.equal(parent.totalFiles,4);
  assert.equal(findExistingDiskFile(parent, {peerId:'-10042',profile:'official_channel'},
    videoName,getMediaInfo(video)),true);
  assert.equal(findExistingDiskFile(parent,{peerId:'-10099',profile:'official_channel'},
    videoName,getMediaInfo(video)),false);
  assert.throws(()=>indexLocalFolder(
    [{name:'different.mp4',size:600,webkitRelativePath:'Other/wrong/different.mp4'}],
    {peerId:'-10042',profile:'official_channel'}),/Aucun fichier de ce profil reconnu/);
  assert.throws(()=>indexLocalFolder([],{peerId:'-10042',profile:'official_channel'}),
    /aucun fichier/);

  // A matching document with a truncated/different byte length must
  // NOT count as already downloaded. Avoid blindly trusting filenames.
  const incorrect=files.map(x=>({
    ...x,size:x.name.endsWith('image originale.png') ? 1 : x.size
  }));
  setFolder(indexLocalFolder(incorrect,{peerId:'-10042',profile:'official_channel'}));
  const beforeMismatch=completed.length;
  await backupAll();
  assert.equal(getResult().done,1);
  assert.equal(getResult().diskFound,2);
  assert.equal(getResult().missingFromDisk,1);
  assert.equal(completed.length,beforeMismatch+1);
  // Two Telegram messages can have the SAME expected filename (same
  // original name and timestamp), yet only one physical file exists.
  // Do not count the lone file twice.
  storage.clear();
  currentUsername='official_channel';
  title='Canal de test';
  pages.inputMessagesFilterPhotoVideo[0]=[video,{...video,mid:21}];
  pages.inputMessagesFilterPhotoVideo[1]=[photo];
  setFolder(indexLocalFolder(files,{peerId:'-10042',profile:'official_channel'}));
  const beforeCollision=completed.length;
  await backupAll();
  assert.equal(getResult().found,4);
  assert.equal(getResult().diskFound,3);
  assert.equal(getResult().done,1);
  assert.equal(getResult().skipped,3);
  assert.equal(completed.length,beforeCollision+1);
  clearFolder();

  // An accessible 1.5 GiB video must be attempted, correctly named,
  // excluded from the success ledger on an error, then resumed later.
  const BIG_SIZE = 1536 * 1024 * 1024;
  const bigVideo = {mid:5,date:1791763203,peerId:'-10042',media:{
    document:{_:'document',id:'large-video-5',size:BIG_SIZE,
      mime_type:'video/mp4',file_name:'video_1_5_GiB.mp4',
      attributes:[{_:'documentAttributeFilename',file_name:'video_1_5_GiB.mp4'}]}
  }};
  pages.inputMessagesFilterPhotoVideo[0]=[video,bigVideo];
  pages.inputMessagesFilterPhotoVideo[1]=[photo];
  storage.clear();
  const originalMediaDownload=window.appDownloadManager.downloadMedia;
  window.appDownloadManager.downloadMedia=async opts => {
    if (opts.media.id === 'large-video-5') {
      return {size:BIG_SIZE,slice(){return this;}};
    }
    return originalMediaDownload(opts);
  };
  sandbox.GM_download=args=>{
    if(args.name.endsWith('video_1_5_GiB.mp4')) {
      args.onerror({error:'disk_write_failed_test'});
    } else {
      normalDownload(args);
    }
  };
  const bigStart=completed.length;
  await backupAll();
  assert.equal(getResult().found,4);
  assert.equal(getResult().errors,1);
  assert.equal(getResult().complete,false);
  assert.equal(getResult().failures[0].mid,'5');
  assert.match(getResult().failures[0].reason,/disk_write_failed_test/);
  assert.equal(JSON.parse(storage.get('JKL_TG_OK_V1:-10042:0')).length,3,
    'failed huge video must not enter success ledger');
  assert.equal(completed.length,bigStart+3);

  sandbox.GM_download=normalDownload;
  await backupAll();
  assert.equal(getResult().complete,true);
  assert.equal(getResult().done,1);
  assert.equal(getResult().skipped,3);
  assert.equal(completed.at(-1).url.size,BIG_SIZE);
  assert.match(completed.at(-1).name,
    /^official_channel\/official_channel - .+ - video_1_5_GiB\.mp4$/);
  await backupAll();
  assert.equal(getResult().done,0);
  assert.equal(getResult().skipped,4);
  window.appDownloadManager.downloadMedia=originalMediaDownload;

  // Real-world case: the user restored a folder made under an old display
  // name. It contains the SAME media, but the profile prefix has changed.
  storage.clear();
  pages.inputMessagesFilterPhotoVideo[0]=[photo,video];
  pages.inputMessagesFilterPhotoVideo[1]=[photo];
  currentUsername='official_channel';
  title='Canal de test';
  const legacyFiles=files.map(x=>{
    const newName=x.name.replace(/^official_channel - /,'ancien_nom - ');
    return {name:newName, size:x.size,
      webkitRelativePath:'ancien_nom/'+newName};
  });
  const legacyFolder=indexLocalFolder(legacyFiles,{
    peerId:'-10042',profile:'official_channel'
  });
  assert.equal(legacyFolder.legacyDirect,true);
  setFolder(legacyFolder);
  const beforeLegacy=completed.length;
  await backupAll();
  assert.equal(getResult().complete,true);
  assert.equal(getResult().diskFound,3);
  assert.equal(getResult().diskPreflightMatched,3);
  assert.equal(getResult().done,0,'legacy folder names must not trigger duplicate downloads');
  assert.equal(completed.length,beforeLegacy);
  assert.equal(JSON.parse(storage.get('JKL_TG_OK_V1:-10042:0')).length,3);

  // Firefox's uniquify naming commonly appends " (1)" before extension.
  storage.clear();
  const uniquified=files.map(x=>{
    const renamed=x.name.replace(/(\.[^.]+)$/, ' (1)$1');
    return {name:renamed,size:x.size,
      webkitRelativePath:'official_channel/'+renamed};
  });
  setFolder(indexLocalFolder(uniquified,{
    peerId:'-10042',profile:'official_channel'
  }));
  const beforeUniquified=completed.length;
  await backupAll();
  assert.equal(getResult().complete,true);
  assert.equal(getResult().diskFound,3);
  assert.equal(getResult().diskPreflightMatched,3);
  assert.equal(getResult().done,0,'Firefox suffixed copies are existing media');
  assert.equal(completed.length,beforeUniquified);


  // Regression: real-world-shaped folder of 1,481 filenames, but only
  // 464 distinct logical media. ALL labels and IDs below are synthetic.
  // Never publish the user's actual directory listing in this public repo.
  const pad = x => String(x).padStart(2, '0');
  const shifted = (filename, seconds) => filename.replace(
    / - (\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2}) - /,
    (_, y, mo, d, h, mi, sec) => {
      const dt = new Date(Date.UTC(+y, +mo-1, +d, +h, +mi, +sec + seconds));
      return ' - ' + dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth()+1) +
        '-' + pad(dt.getUTCDate()) + '_' + pad(dt.getUTCHours()) +
        '-' + pad(dt.getUTCMinutes()) + '-' + pad(dt.getUTCSeconds()) + ' - ';
    }
  );
  const synthetic=[], syntheticExpected=[];
  const baseDate='2026-04-12_11-15-00';
  for(let n=0;n<464;n++) {
    const isPhoto=n<432;
    const original=isPhoto ? 'photo_' + (9000000+n) + '.jpg'
      : 'clip_fictif_' + (n-432) + '.mp4';
    const size=isPhoto ? 100000+n : 200000+n;
    const baseName='Canal_Test - ' + baseDate + ' - ' + original;
    const make = (offset, suffix) => {
      const name=shifted(baseName,offset).replace(/(\.[^.]+)$/,suffix+'$1');
      return {name,size,webkitRelativePath:'Canal_Test/' + name};
    };
    synthetic.push(make(0,''),make(1,n<105?'(1)':''),make(26,''));
    if(n<89) synthetic.push(make(4,'(2)'));
    syntheticExpected.push({
      name:shifted(baseName, isPhoto ? 123456 : 12),
      info:{media:isPhoto ? {_:'photo'} : {_:'document',size}}
    });
  }
  assert.equal(synthetic.length,1481);
  const local=indexLocalFolder(synthetic,{
    peerId:'-10042',profile:'Canal_Test'
  });
  assert.equal(local.relevant,1481);
  assert.equal(local.logicalMediaCount,464);
  assert.equal(local.duplicateCopies,1017);
  const usedLogical=new Set(), localContext={
    peerId:'-10042',profile:'Canal_Test'
  };
  let localHits=0;
  for(const entry of syntheticExpected) {
    if(findExistingDiskFile(local,localContext,entry.name,
        entry.info,usedLogical)) localHits++;
  }
  assert.equal(localHits,464,'shifted dates must not hide existing files');
  assert.equal(usedLogical.size,464,
    'each physical duplicate cluster proves only ONE Telegram media');
  for(const entry of syntheticExpected) {
    assert.equal(findExistingDiskFile(local,localContext,entry.name,
      entry.info,usedLogical),false,
      'existing copies must not be used to fake multiple Telegram identities');
  }
  for(let n=0;n<45;n++) {
    assert.equal(findExistingDiskFile(local,localContext,
      'Canal_Test - 2026-04-12_11-15-00 - photo_' + (9200000+n) + '.jpg',
      {media:{_:'photo'}},new Set()),false);
  }
  assert.equal(findExistingDiskFile(local,
    {peerId:'-10099',profile:'Canal_Test'},
    syntheticExpected[0].name,syntheticExpected[0].info,new Set()),false,
    'cannot reuse local files from a different conversation');
  const sizeMismatchDoc=syntheticExpected[432];
  assert.equal(findExistingDiskFile(local,localContext,sizeMismatchDoc.name,
    {media:{_:'document',size:1}},new Set()),false);
  const farDate=shifted(sizeMismatchDoc.name,3600);
  assert.equal(findExistingDiskFile(local,localContext,farDate,
    sizeMismatchDoc.info,new Set()),false,
    'document original name and size alone do NOT prove a distant message');

  // Integration: Telegram scan must skip existing files even when their
  // filenames have different dates and no-space Firefox suffixes.
  storage.clear();
  currentUsername='official_channel';
  title='Canal de test';
  pages.inputMessagesFilterPhotoVideo[0]=[photo,video];
  pages.inputMessagesFilterPhotoVideo[1]=[photo];
  const changedNames=files.flatMap(f => [1,26,4].map((delta,idx)=>{
    const original=shifted(f.name,delta);
    const name=idx===1 ? original.replace(/(\.[^.]+)$/,'(1)$1') : original;
    return {name,size:f.size,webkitRelativePath:'official_channel/'+name};
  }));
  const shiftedFolder=indexLocalFolder(changedNames,{
    peerId:'-10042',profile:'official_channel'
  });
  assert.equal(shiftedFolder.relevant,9);
  assert.equal(shiftedFolder.logicalMediaCount,3);
  setFolder(shiftedFolder);
  const beforeShifted=completed.length;
  await backupAll();
  assert.equal(getResult().complete,true);
  assert.equal(getResult().diskPreflightMatched,3);
  assert.equal(getResult().diskFound,3);
  assert.equal(getResult().done,0);
  assert.equal(completed.length,beforeShifted,
    'shifted local timestamps cannot trigger unnecessary downloads');
  clearFolder();

  // Prevent mass redownload of an unrelated folder containing plausible JKL
  // filenames: preflight must reject it before the FIRST GM_download call.
  storage.clear();
  const unrelated=Array.from({length:80},(_,i)=>{
    const name='ancien_nom - 2025-01-02_03-04-05 - video_'+i+'.mp4';
    return {name,size:600,webkitRelativePath:'ancien_nom/'+name};
  });
  setFolder(indexLocalFolder(unrelated,{
    peerId:'-10042',profile:'official_channel'
  }));
  const beforeUnrelated=completed.length;
  await backupAll();
  assert.equal(getResult().complete,false);
  assert.equal(getResult().done,0);
  assert.equal(getResult().diskPreflightMatched,0);
  assert.match(getResult().detail,/Téléchargements bloqués pour éviter les doublons/);
  assert.equal(completed.length,beforeUnrelated,
    'never download until local folder is validated');
  clearFolder();

  // A browser restart during an active download must NEVER claim completion.
  resetResult();
  storage.set('JKL_TG_STATE_V1:-10042:0',
    JSON.stringify({kind:'running',label:'En cours · 2/3'}));
  assert.equal(statusForOpenChat().kind,'incomplete');
  assert.equal(statusForOpenChat().label,'Interrompu · relancer');
  console.log('OK: full backup, persistent completion indicator, failure separation and resume.');
})().catch(err=>{console.error(err);process.exitCode=1;});
