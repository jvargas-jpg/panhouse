import {sql} from 'drizzle-orm';
import {db} from '../db/client.js';
import type {Tx} from './tx.js';
export function validatorFeedbackSlackMessage(version:number){
 return `V${version} subida por el Validador. Esperando a que apliques los comentarios.\nDescarga el archivo comentado, aplica los ajustes y entrega V${version+1} Tripa.`;
}
export async function queueDesignSlack(tx:Tx,handoffId:string,key:string,message:string){
 await tx.execute(sql`INSERT INTO design_slack_outbox(handoff_id,event_key,message) VALUES(${handoffId},${key},${message}) ON CONFLICT(event_key) DO NOTHING`);
}
export async function designSlackStatus(id:string,destination:string|null){
 const result=await db.execute(sql`SELECT count(*)::int AS pending FROM design_slack_outbox WHERE handoff_id=${id} AND sent_at IS NULL`);
 const invite=await db.execute(sql`SELECT sent_at FROM design_slack_outbox WHERE handoff_id=${id} AND event_key LIKE 'design-invite:%' ORDER BY created_at DESC LIMIT 1`),row=invite.rows[0];
 return {configured:!!process.env.SLACK_BOT_TOKEN&&!!destination,destination,pending:Number(result.rows[0]?.pending??0),inviteStatus:row?row.sent_at?'sent' as const:'pending' as const:'not_sent' as const,inviteSentAt:row?.sent_at?new Date(String(row.sent_at)).toISOString():null};
}
// The application bot owns delivery; a ChatGPT Slack session is not required.
export async function sendDesignSlackMessage(destination:string,text:string){
 let channel=destination;
 if(destination.startsWith('U')){const opened=await fetch('https://slack.com/api/conversations.open',{method:'POST',headers:{Authorization:'Bearer '+process.env.SLACK_BOT_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({users:destination}),signal:AbortSignal.timeout(15000)});const result=await opened.json() as {ok?:boolean;channel?:{id:string}};if(!opened.ok||!result.ok||!result.channel?.id)throw new Error('Slack conversation pending');channel=result.channel.id;}
 const response=await fetch('https://slack.com/api/chat.postMessage',{method:'POST',headers:{Authorization:'Bearer '+process.env.SLACK_BOT_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({channel,text,unfurl_links:false,unfurl_media:false}),signal:AbortSignal.timeout(15000)});
 const result=await response.json() as {ok?:boolean};if(!response.ok||!result.ok)throw new Error('Slack delivery pending');
}
export async function deliverDesignSlack(send=sendDesignSlackMessage,onlyHandoffId?:string){
 if(!process.env.SLACK_BOT_TOKEN)return;
 for(let n=0;n<20;n++){
  const found=await db.transaction(async tx=>{
   const result=await tx.execute(sql`SELECT o.id,o.handoff_id,o.event_key,o.message,h.slack_destination,coalesce(p.titulo_definitivo,p.titulo,p.codigo) AS title FROM design_slack_outbox o JOIN design_handoffs h ON h.id=o.handoff_id JOIN proyectos p ON p.id=h.project_id WHERE o.sent_at IS NULL AND o.next_attempt_at<=now() AND h.slack_destination IS NOT NULL AND (${onlyHandoffId??null}::uuid IS NULL OR o.handoff_id=${onlyHandoffId??null}::uuid AND o.event_key LIKE 'design-invite:%') ORDER BY o.created_at LIMIT 1 FOR UPDATE OF o SKIP LOCKED`);
   const row=result.rows[0] as {id:string;handoff_id:string;event_key:string;message:string;slack_destination:string;title:string}|undefined;if(!row)return false;
   try{
    const {designSlackLink}=await import('./designHandoff.js'),link=await designSlackLink(row.handoff_id,tx,row.event_key.startsWith('manuscript-invite:')||row.event_key.startsWith('author-approved:')||row.event_key.startsWith('validator-assigned:')||row.event_key.startsWith('validator-feedback:')||row.event_key.startsWith('validator-approved:')||row.event_key.startsWith('author-feedback:')||row.event_key.startsWith('final-review-approved:')||row.event_key.startsWith('final-package:'));
    const title=row.title.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    if(!link)throw new Error('Design link pending');await send(row.slack_destination,`Proyecto: ${title}\n${row.message}\n${link}`);
    await tx.execute(sql`UPDATE design_slack_outbox SET sent_at=now(),attempts=attempts+1 WHERE id=${row.id}`);
   }catch{await tx.execute(sql`UPDATE design_slack_outbox SET next_attempt_at=now()+interval '15 minutes',attempts=attempts+1 WHERE id=${row.id}`);}
   return true;
  });if(!found)break;
 }
}
