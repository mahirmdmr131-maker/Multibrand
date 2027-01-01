const fs=require('fs'),path=require('path'),crypto=require('crypto'),readline=require('readline');
const envPath=path.join(process.cwd(),'.env');
const rl=readline.createInterface({input:process.stdin,output:process.stdout});
const ask=q=>new Promise(r=>rl.question(q,a=>r(a.trim())));
(async()=>{
  console.log('\nBillingAM LAN setup: 192.168.1.14 | API/PWA 3000 | PostgreSQL 5432');
  let existing={};
  if(fs.existsSync(envPath)){
    for(const line of fs.readFileSync(envPath,'utf8').split(/\r?\n/)){
      const m=line.match(/^([A-Z0-9_]+)=(.*)$/); if(m) existing[m[1]]=m[2];
    }
  }
  const pw=await ask(`PostgreSQL password for postgres${existing.SQL_PASSWORD&&existing.SQL_PASSWORD!=='CHANGE_ME'?' (Enter to keep existing)':''}: `);
  const sqlPassword=pw || existing.SQL_PASSWORD || 'CHANGE_ME';
  if(sqlPassword==='CHANGE_ME') console.log('WARNING: SQL_PASSWORD is still CHANGE_ME. Set the real PostgreSQL password before starting.');
  const jwt=existing.JWT_SECRET && existing.JWT_SECRET!=='CHANGE_ME_TO_A_LONG_RANDOM_VALUE' ? existing.JWT_SECRET : crypto.randomBytes(64).toString('base64url');
  const printAgentKey=existing.PRINT_AGENT_KEY && existing.PRINT_AGENT_KEY!=='CHANGE_ME' ? existing.PRINT_AGENT_KEY : crypto.randomBytes(32).toString('base64url');
  const tg=await ask(`Telegram bot token${existing.TELEGRAM_BOT_TOKEN?' (Enter to keep existing)':''}: `);
  const chat=await ask(`Telegram chat ID${existing.TELEGRAM_CHAT_ID?' (Enter to keep existing)':''}: `);
  fs.writeFileSync(envPath,`NODE_ENV=production\nHOST=0.0.0.0\nPORT=3000\nSQL_HOST=192.168.1.14\nSQL_PORT=5432\nSQL_DB_NAME=am_manager\nSQL_USER=postgres\nSQL_PASSWORD=${sqlPassword}\nJWT_SECRET=${jwt}\nPRINT_AGENT_KEY=${printAgentKey}\nTELEGRAM_BOT_TOKEN=${tg||existing.TELEGRAM_BOT_TOKEN||''}\nTELEGRAM_CHAT_ID=${chat||existing.TELEGRAM_CHAT_ID||''}\n`);
  console.log('\n.env created/updated. A strong JWT secret is configured automatically and preserved on reruns.');
  console.log('Run: npm run build && npm start');
  rl.close();
})().catch(e=>{console.error(e.message);rl.close();process.exit(1)});
