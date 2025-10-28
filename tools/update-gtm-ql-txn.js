const fs = require('fs');
const path = require('path');

if (process.argv.length < 3) {
  console.error('Usage: node tools/update-gtm-ql-txn.js <path-to-gtm-export.json> [out-file]');
  process.exit(1);
}

const inPath = process.argv[2];
const outPath = process.argv[3] || path.join(process.cwd(), 'gtm-updated.json');

const root = JSON.parse(fs.readFileSync(inPath, 'utf8'));
const json = root.containerVersion ? root.containerVersion : root;

json.tag = json.tag || [];
json.variable = json.variable || [];

// Detect existing items
const buyerTag = json.tag.find(t => t.name === 'Google Ads Buyer List Signup PPC Landing Page');
if (!buyerTag) {
  console.error('Buyer conversion tag not found by name. Aborting.');
  process.exit(2);
}

// Add Cookie – ql_txn_id variable if missing
const cookieVarName = 'Cookie – ql_txn_id';
let cookieVar = json.variable.find(v => v.name === cookieVarName);
if (!cookieVar) {
  const nextVarId = String(Math.max(...json.variable.map(v => parseInt(v.variableId, 10) || 0), 90) + 1);
  cookieVar = {
    accountId: buyerTag.accountId,
    containerId: buyerTag.containerId,
    variableId: nextVarId,
    name: cookieVarName,
    type: 'k',
    parameter: [
      { type: 'BOOLEAN', key: 'decodeCookie', value: 'true' },
      { type: 'TEMPLATE', key: 'name', value: 'ql_txn_id' },
    ],
    fingerprint: String(Date.now()),
    formatValue: {},
  };
  json.variable.push(cookieVar);
}

// Add HTML setup tag to set ql_txn_id
const setupTagName = 'HTML – QL Set Transaction ID';
let setupTag = json.tag.find(t => t.name === setupTagName);
if (!setupTag) {
  const nextTagId = String(Math.max(...json.tag.map(t => parseInt(t.tagId, 10) || 0), 90) + 1);
  const html = `\n<script>\n(function(){\n  var COOKIE='ql_txn_id';\n  function getCookie(n){\n    var parts=document.cookie?document.cookie.split('; '):[];\n    for(var i=0;i<parts.length;i++){\n      if(parts[i].indexOf(n+'=')===0){\n        return parts[i].split('=')[1];\n      }\n    }\n    return null;\n  }\n  function setCookie(n,v,days){\n    var d=new Date();\n    d.setTime(d.getTime()+days*864e5);\n    document.cookie=n+'='+v+'; path=/; expires='+d.toUTCString()+'; SameSite=Lax';\n  }\n  function uuid(){\n    if(window.crypto && window.crypto.getRandomValues){\n      var buf=new Uint16Array(8);\n      window.crypto.getRandomValues(buf);\n      var s4=function(num){return ('000'+num.toString(16)).slice(-4);};\n      return s4(buf[0])+s4(buf[1])+'-'+s4(buf[2])+'-'+s4((buf[3]&0x0fff)|0x4000)+'-'+s4((buf[4]&0x3fff)|0x8000)+'-'+s4(buf[5])+s4(buf[6])+s4(buf[7]);\n    }\n    var d=Date.now();\n    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){\n      var r=(d+Math.random()*16)%16|0; d=Math.floor(d/16);\n      return (c==='x'?r:(r&0x3|0x8)).toString(16);\n    });\n  }\n  var id=getCookie(COOKIE) || (function(){try{return localStorage.getItem(COOKIE);}catch(e){return null;}})() || uuid();\n  setCookie(COOKIE,id,365); try{localStorage.setItem(COOKIE,id);}catch(e){}\n  window.ql_txn_id=id; window.dataLayer=window.dataLayer||[]; window.dataLayer.push({event:'ql_txn_ready', ql_txn_id:id});\n  function fill(){\n    var el=document.querySelector('input[name=\\"ads_txn_id\\"],textarea[name=\\"ads_txn_id\\"]');\n    if(el && !el.value){ el.value=id; }\n  }\n  fill();\n  document.addEventListener('submit', function(){ fill(); }, true);\n})();\n</script>`;
  setupTag = {
    accountId: buyerTag.accountId,
    containerId: buyerTag.containerId,
    tagId: nextTagId,
    name: setupTagName,
    type: 'html',
    parameter: [
      { type: 'TEMPLATE', key: 'html', value: html },
      { type: 'BOOLEAN', key: 'supportDocumentWrite', value: 'false' },
    ],
    tagFiringOption: 'ONCE_PER_EVENT',
    monitoringMetadata: { type: 'MAP' },
    consentSettings: { consentStatus: 'NOT_SET' },
  };
  json.tag.push(setupTag);
}

// Ensure buyer tag has transactionId param and setupTag
buyerTag.parameter = buyerTag.parameter || [];
const hasTxn = buyerTag.parameter.some(p => p.key === 'transactionId');
if (!hasTxn) {
  buyerTag.parameter.push({ type: 'TEMPLATE', key: 'transactionId', value: `{{${cookieVarName}}}` });
}
buyerTag.setupTag = buyerTag.setupTag || [];
if (!buyerTag.setupTag.some(s => s.tagName === setupTagName)) {
  buyerTag.setupTag.push({ tagName: setupTagName });
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
if (root.containerVersion) root.containerVersion = json;
fs.writeFileSync(outPath, JSON.stringify(root, null, 2));
console.log('Updated GTM container written to', outPath);
